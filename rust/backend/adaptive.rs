use super::*;

// All executable probes are opt-in. The plain build command never loads user modules.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Probe {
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

// Validate coverage before the host runs any probe. Return only the modules
// that lose this round so the host can measure their combined fallback.
pub(super) fn select((policy, cases, samples): (Policy, Vec<Probe>, Option<Vec<V>>)) -> Result<V> {
    let modules = targets(&policy);
    let covered: Files = cases.iter().map(|p| p.module.clone()).collect();
    if covered.is_empty()
        || covered != modules
        || cases
            .iter()
            .any(|p| p.inputs.is_empty() || p.export.is_empty())
    {
        return Err("provide nonempty probes covering exactly the optimized modules".into());
    }

    let Some(mut samples) = samples else {
        return Ok(json!({"targets":modules}));
    };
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
        let win = choose(row)?;
        row["won"] = json!(win);
        if !win {
            losers.insert(p.module.clone());
        }
    }
    Ok(json!({"losers":losers,"samples":samples}))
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
