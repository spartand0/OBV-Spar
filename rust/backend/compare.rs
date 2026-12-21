use super::*;

// Medians suppress individual scheduling outliers. This is a budget check,
// not a significance test or a substitute for workload design.
fn median(mut xs: Vec<f64>) -> Result<f64> {
    if xs.len() < 3 || xs.iter().any(|x| !x.is_finite() || *x <= 0.) {
        return Err("need at least three positive observations per build".into());
    }
    xs.sort_by(f64::total_cmp);
    Ok(xs[(xs.len() - 1) / 2] / 2. + xs[xs.len() / 2] / 2.)
}
fn values(data: &V, side: &str, key: &str) -> Result<Vec<f64>> {
    list(&data["samples"][side])?
        .iter()
        .map(|row| {
            row[key]
                .as_f64()
                .ok_or_else(|| format!("missing {key} for {side}").into())
        })
        .collect()
}
pub fn evaluate(data: &V, budget: f64) -> Result<V> {
    if !budget.is_finite() || !(0.0..100.0).contains(&budget) {
        return Err("budget must be in [0,100)".into());
    }
    let mut report = json!({"budget_percent":budget,"pass":true});
    for key in ["rps", "p50", "p95"] {
        let a = values(data, "original", key)?;
        let b = values(data, "compiled", key)?;
        if a.len() != b.len() {
            return Err("unpaired measurements".into());
        }
        let count = a.len();
        let a = median(a)?;
        let b = median(b)?;
        let change = 100. * (b - a) / a;
        let passes = if key == "rps" {
            change >= -budget
        } else {
            change <= budget
        };
        if key != "p50" && !passes {
            report["pass"] = json!(false);
        }
        report[key] = json!({"rounds":count,"original":a,"compiled":b,"change_percent":change});
    }
    Ok(report)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn assert_both_sides_of_budget() {
        let samples = vec![json!({"rps":100,"p50":50,"p95":100}); 4];
        let mut input = json!({"samples":{"original":samples,"compiled":samples}});
        assert_eq!(evaluate(&input, 0.).unwrap()["pass"], true);
        for row in input["samples"]["compiled"].as_array_mut().unwrap() {
            row["rps"] = json!(98);
            row["p95"] = json!(102)
        }
        assert_eq!(evaluate(&input, 2.).unwrap()["pass"], true);
        input["samples"]["compiled"][1]["p95"] = json!(104);
        input["samples"]["compiled"][2]["p95"] = json!(104);
        assert_eq!(evaluate(&input, 2.).unwrap()["pass"], false);
        assert!(evaluate(&input, -1.).is_err());
        assert!(evaluate(&json!({}), 2.).is_err());
    }
}
