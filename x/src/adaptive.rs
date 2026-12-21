use super::*;

// All executable probes are opt-in. The plain build command never loads user modules.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Probe {
    module: String,
    export: String,
    inputs: Vec<Vec<serde::de::IgnoredAny>>,
}
fn targets(p: &Policy) -> Files {
    p.native
        .keys()
        .chain(p.dice.keys())
        .chain(p.outcomes.keys())
        .chain(&p.allow_name_changes)
        .cloned()
        .collect()
}
fn fallback(p: &mut Policy, file: &str) {
    p.native.remove(file);
    p.dice.remove(file);
    p.outcomes.remove(file);
    p.allow_name_changes.remove(file);
}

fn choose(row: &V) -> Result<bool> {
    let mut ratios = Vec::new();
    let baseline = list(&row["baselineNs"])?;
    let optimized = list(&row["candidateNs"])?;
    if baseline.len() != optimized.len() || baseline.len() < 9 {
        return Err("insufficient paired timings".into());
    }
    for (a, b) in baseline.iter().zip(optimized) {
        let a = a.as_f64().ok_or("bad timing")?;
        let b = b.as_f64().ok_or("bad timing")?;
        if a <= 0. || b <= 0. || !(b / a).is_finite() {
            return Err("invalid timing".into());
        }
        ratios.push(b / a);
    }
    ratios.sort_by(f64::total_cmp);
    // A candidate must win on both typical cost and a majority of paired rounds.
    Ok(ratios[ratios.len() / 2] <= 1.)
}

pub(super) fn run_adaptive(policy: &Policy, src: &Path, tmp: &Path, probes: &Path) -> Result<V> {
    let probes = probes.canonicalize()?;
    let cases: Vec<Probe> = serde_json::from_slice(&fs::read(&probes)?)?;
    let modules = targets(policy);
    let covered: Files = cases.iter().map(|p| p.module.clone()).collect();
    if covered.is_empty()
        || covered != modules
        || cases
            .iter()
            .any(|p| p.inputs.is_empty() || p.export.is_empty())
    {
        return Err("provide nonempty probes covering exactly the optimized modules".into());
    }
    let reference = tmp.join("reference");
    fs::create_dir(&reference)?;
    let mut js = policy.clone();
    for name in &modules {
        fallback(&mut js, name)
    }
    run(&js, src, &reference)?;
    let mut chosen = policy.clone();
    let mut rounds = vec![];
    let mut rejected = Files::new();
    let candidate = tmp.join("candidate");
    loop {
        fs::create_dir(&candidate)?;
        run(&chosen, src, &candidate)?;
        let status = Command::new("node")
            .arg(concat!(env!("CARGO_MANIFEST_DIR"), "/profile.cjs"))
            .arg(&reference)
            .arg(&candidate)
            .arg(&probes)
            .arg(tmp.join("samples.json"))
            .status()?;
        if !status.success() {
            return Err("adaptive equivalence check or profiling failed".into());
        }
        let mut samples: Vec<V> = serde_json::from_slice(&fs::read(tmp.join("samples.json"))?)?;
        if samples.len() != cases.len() {
            return Err("missing adaptive measurements".into());
        }
        let mut losers = Files::new();
        for (p, row) in cases.iter().zip(&mut samples) {
            if row["module"] != p.module
                || row["export"] != p.export
                || row["matches"] != p.inputs.len()
            {
                return Err("incomplete equivalence evidence".into());
            }
            if !rejected.contains(&p.module) {
                let win = choose(row)?;
                row["won"] = json!(win);
                if !win {
                    losers.insert(p.module.clone());
                }
            }
        }
        rounds.push(samples);
        fs::remove_dir_all(&candidate)?;
        if losers.is_empty() {
            break;
        }
        for f in &losers {
            fallback(&mut chosen, f)
        }
        rejected.extend(losers);
        // Re-profile the combination after any changes, including dependent modules.
    }
    fs::remove_dir_all(reference)?;
    fs::remove_file(tmp.join("samples.json"))?;
    // Fresh compilation keeps probe output, caches and rejected addons out of the delivery.
    let mut report = run(&chosen, src, tmp)?;
    report["adaptive"] = json!({"selected":targets(&chosen),"fallback":rejected,"rounds":rounds});
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reject_regressions_and_missing_evidence() {
        let baseline = vec![10; 11];
        let mut row = json!({"baselineNs":baseline,"candidateNs":vec![9;11]});
        row["candidateNs"][0] = json!(1000);
        assert!(choose(&row).unwrap());
        row["candidateNs"] = json!(vec![11; 11]);
        assert!(!choose(&row).unwrap());
        row["candidateNs"] = json!([1, 2]);
        assert!(choose(&row).is_err());
    }
}
