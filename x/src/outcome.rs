use super::*;
// Contract: plain records of nonnegative numeric counts, each defaulting to 0.
// Enumerate equivalence classes, not sampled traces. Reject any expression
// that could distinguish two positive counts. A branch result must be a
// literal or a member of a frozen, flat literal dictionary.
fn pred(n: &V, keys: &[String], bits: usize) -> Result<bool> {
    if kind(n) == "LogicalExpression" {
        let a = pred(&n["left"], keys, bits)?;
        let b = pred(&n["right"], keys, bits)?;
        return match n["operator"].as_str() {
            Some("&&") => Ok(a && b),
            Some("||") => Ok(a || b),
            _ => Err("unsupported logic".into()),
        };
    }
    if kind(n) != "BinaryExpression" || n["right"]["value"] != 0 {
        return Err("outcomes need a zero comparison".into());
    }
    let key = id(&n["left"])?;
    let i = keys
        .iter()
        .position(|k| k == key)
        .ok_or("unknown outcome input")?;
    let positive = bits & (1 << i) != 0;
    match n["operator"].as_str() {
        Some(">" | "!==") => Ok(positive),
        Some("===" | "<=") => Ok(!positive),
        _ => Err("unsupported outcome comparison".into()),
    }
}
fn value(n: &V, dictionaries: &V) -> Result<V> {
    let val = match kind(n) {
        "Literal" => &n["value"],
        "MemberExpression" if n["computed"] == false => {
            &dictionaries[id(&n["object"])?][id(&n["property"])?]
        }
        _ => return Err("outcome requires a static value".into()),
    };
    if val.is_string() || val.is_number() || val.is_boolean() {
        Ok(val.clone())
    } else {
        Err("unknown outcome value".into())
    }
}
pub fn emit(f: &V, name: &str, dict: &V) -> Result<(String, usize)> {
    let p = &f["params"][0];
    if list(&f["params"])?.len() != 1
        || kind(&p["left"]) != "ObjectPattern"
        || kind(&p["right"]) != "ObjectExpression"
        || !list(&p["right"]["properties"])?.is_empty()
    {
        return Err("expected one count record with {} default".into());
    }
    let mut keys = vec![];
    for k in list(&p["left"]["properties"])? {
        let key = id(&k["key"])?;
        if k["computed"] != false
            || id(&k["value"]["left"])? != key
            || k["value"]["right"]["value"] != 0
        {
            return Err("count fields must default to 0".into());
        }
        keys.push(key.to_owned());
    }
    if keys.is_empty() || keys.len() > 12 {
        return Err("expected 1..12 count fields".into());
    }
    let (last, branches) = list(&f["body"]["body"])?
        .split_last()
        .ok_or("missing outcome")?;
    if kind(last) != "ReturnStatement" {
        return Err("expected final return".into());
    }
    let mut rows = vec![value(&last["argument"], dict)?; 1 << keys.len()];
    for branch in branches.iter().rev() {
        if kind(branch) != "IfStatement"
            || !branch["alternate"].is_null()
            || kind(&branch["consequent"]) != "ReturnStatement"
        {
            return Err("only early return branches supported".into());
        }
        let v = value(&branch["consequent"]["argument"], dict)?;
        for (i, row) in rows.iter_mut().enumerate() {
            if pred(&branch["test"], &keys, i)? {
                *row = v.clone();
            }
        }
    }
    let params = keys
        .iter()
        .map(|k| format!("{k}=0"))
        .collect::<Vec<_>>()
        .join(",");
    let index = keys
        .iter()
        .enumerate()
        .map(|(i, k)| format!("(({k}>0)<<{i})"))
        .collect::<Vec<_>>()
        .join("|");
    let table = serde_json::to_string(&rows)?;
    Ok((format!("const __obv_{name}={table};function {name}({{{params}}}={{}}){{return __obv_{name}[{index}]}}"),rows.len()))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reject_nonzero_threshold() {
        let t = json!({"type":"BinaryExpression","operator":">","left":{"type":"Identifier","name":"n"},"right":{"type":"Literal","value":2}});
        assert!(pred(&t, &["n".into()], 1).is_err());
    }
}
