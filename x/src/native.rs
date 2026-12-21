use super::*;
use std::process::Command;

// Only accept straight-line, side-effect-free f64 expressions. Bindings are
// numbered so no JS identifier can change Rust syntax or capture a helper.
fn expr(n: &V, scope: &BTreeMap<String, String>) -> Result<String> {
    let out = match kind(n) {
        "Identifier" => scope.get(id(n)?).ok_or("unknown native binding")?.clone(),
        "Literal" => number(n["value"].as_f64().ok_or("numeric literal required")?)?,
        "BinaryExpression" => {
            let op = n["operator"].as_str().ok_or("missing operator")?;
            if !matches!(op, "+" | "-" | "*" | "/" | "%") {
                return Err("unsupported numeric operator".into());
            }
            format!(
                "({} {} {})",
                expr(&n["left"], scope)?,
                op,
                expr(&n["right"], scope)?
            )
        }
        "CallExpression" => {
            let c = &n["callee"];
            if c["computed"] != false
                || id(&c["object"])? != "Math"
                || list(&n["arguments"])?.len() != 1
            {
                return Err("only unary Math operations supported".into());
            }
            let op = id(&c["property"])?;
            if !matches!(op, "ceil" | "floor" | "abs" | "trunc") {
                return Err("unsupported Math operation".into());
            }
            format!("({}).{}()", expr(&n["arguments"][0], scope)?, op)
        }
        _ => return Err("unsupported native expression".into()),
    };
    Ok(out)
}
fn lower(f: &V) -> Result<(Vec<String>, String)> {
    let args = list(&f["params"])?
        .iter()
        .map(|p| id(p).map(String::from))
        .collect::<Result<Vec<_>>>()?;
    if args.is_empty() || args.len() > 32 {
        return Err("expected 1 to 32 numbers".into());
    }
    let mut scope = BTreeMap::new();
    for (i, a) in args.iter().enumerate() {
        if a == "Math" || scope.insert(a.clone(), format!("a[{i}]")).is_some() {
            return Err("bad parameter".into());
        }
    }
    let mut body = String::new();
    let (last, stmts) = list(&f["body"]["body"])?
        .split_last()
        .ok_or("empty function")?;
    for s in stmts {
        if s["kind"] != "const" {
            return Err("only const bindings allowed before return".into());
        }
        for d in list(&s["declarations"])? {
            let name = id(&d["id"])?;
            let rhs = expr(&d["init"], &scope)?;
            let v = format!("v{}", scope.len());
            if name == "Math" || scope.insert(name.into(), v.clone()).is_some() {
                return Err("shadowing unsupported".into());
            }
            body += &format!("let {v}:f64={rhs};\n");
        }
    }
    if kind(last) != "ReturnStatement" {
        return Err("missing final return".into());
    }
    let ret = &last["argument"];
    if kind(ret) == "ObjectExpression" {
        body += "check!(napi_create_object(env,&mut out));\n";
        for prop in list(&ret["properties"])? {
            if prop["computed"] != false || prop["kind"] != "init" {
                return Err("simple data fields required".into());
            }
            let k = id(&prop["key"])?;
            if k == "__proto__" {
                return Err("unsafe field".into());
            }
            let v = expr(&prop["value"], &scope)?;
            body+=&format!("let mut field=null_mut();check!(napi_create_double(env,{v},&mut field));check!(napi_set_named_property(env,out,c\"{k}\".as_ptr(),field));\n");
        }
    } else {
        body += &format!(
            "check!(napi_create_double(env,{},&mut out));",
            expr(ret, &scope)?
        );
    }
    Ok((args, body))
}
pub fn emit(f: &V, name: &str, file: &str, staging: &Path) -> Result<String> {
    let (args, body) = lower(f)?;
    let src = include_str!("addon.rs.in")
        .replace("ARG_READ", include_str!("number.rs.in"))
        .replace("ARG_COUNT", &args.len().to_string())
        .replace("GENERATED_BODY", &body);
    let loader = compile(&src, name, file, staging)?;
    let args = args.join(",");
    Ok(format!("const __obv_{name}=require({loader}); function {name}({args}){{return __obv_{name}({args})}}"))
}
// Explicit, source-pinned intrinsic. The release author opts into this
// contract, independently of the straight-line numeric lowering above.
pub fn dice(f: &V, name: &str, file: &str, dest: &Path, expected: &str) -> Result<String> {
    if f["digest"] != expected || list(&f["params"])?.len() != 2 {
        return Err("Dice contract changed, review source".into());
    }
    let src = include_str!("addon.rs.in")
        .replace("ARG_READ", "")
        .replace("ARG_COUNT", "2")
        .replace("GENERATED_BODY", include_str!("dice.rs.in"));
    let loader = compile(&src, name, file, dest)?;
    Ok(format!(
        r#"const __obv_{name}=require({loader});
    function {name}(a,b){{
        if(!a||!b)return 0;
        const x=a.toLowerCase().replace(/\s+/g," ").trim(),y=b.toLowerCase().replace(/\s+/g," ").trim();
        if(x===y)return 1;
        if(x.length<2||y.length<2)return 0;
        return __obv_{name}(x,y)
    }}"#
    ))
}
fn compile(src: &str, name: &str, file: &str, staging: &Path) -> Result<String> {
    let module = format!(
        "{}.{}.node",
        Path::new(file).file_name().unwrap().to_str().unwrap(),
        name
    );
    let dir = staging.join(file).parent().unwrap().to_owned();
    fs::create_dir_all(&dir)?;
    let mut cmd = Command::new("rustc");
    cmd.args([
        "-",
        "--edition=2021",
        "--crate-name=obv_compute",
        "--crate-type=cdylib",
        "-O",
        "-Cpanic=abort",
        "-Aunused_parens",
        "-Adead_code",
    ]);
    if cfg!(target_os = "macos") {
        cmd.args(["-Clink-arg=-Wl,-undefined,dynamic_lookup"]);
    }
    // An absolute output name becomes part of LC_ID_DYLIB on macOS.
    // Keep the build machine's paths out of the delivered module.
    let mut proc = cmd
        .current_dir(&dir)
        .arg("-o")
        .arg(&module)
        .stdin(Stdio::piped())
        .spawn()?;
    proc.stdin.take().unwrap().write_all(src.as_bytes())?;
    if !proc.wait()?.success() {
        return Err("native compilation failed".into());
    }
    let loaded = Command::new("node")
        .args([
            "-e",
            "if(typeof require(process.argv[1])!=='function')process.exit(1)",
        ])
        .arg(dir.join(&module))
        .status()?;
    if !loaded.success() {
        return Err("target Node rejected the compiled addon".into());
    }
    Ok(serde_json::to_string(&format!("./{module}"))?)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_calls() {
        let n = json!({"type":"CallExpression","callee":{"type":"Identifier","name":"eval"}});
        assert!(expr(&n, &BTreeMap::new()).is_err());
    }
}
