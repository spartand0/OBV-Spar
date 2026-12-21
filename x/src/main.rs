use serde::Deserialize;
use serde_json::{json, Value as V};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    io::{BufRead, BufReader, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
};
mod adaptive;
mod compare;
mod native;
mod outcome;
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
type Map<T> = BTreeMap<String, T>;
type Files = BTreeSet<String>;
#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
struct Policy {
    customer: String,
    entries: Vec<String>,
    #[serde(default)]
    constants: Map<String>,
    #[serde(default)]
    native: Map<Vec<String>>,
    #[serde(default)]
    dice: Map<Map<String>>,
    #[serde(default)]
    outcomes: Map<Vec<String>>,
    #[serde(default)]
    assets: Files,
    #[serde(default)]
    allow_name_changes: Files,
    #[serde(default)]
    prune: bool,
}
#[derive(Deserialize)]
struct Import {
    spec: String,
    start: usize,
    end: usize,
    guards: Vec<(String, String, String, bool)>,
}
impl Import {
    fn selected(&self, flags: &Map<String>) -> bool {
        self.guards.iter().all(|(op, key, expected, positive)| {
            flags
                .get(key)
                .is_none_or(|v| ((v == expected) == (op == "===")) == *positive)
        })
    }
    fn target(&self) -> String {
        if self.spec.starts_with('.') {
            for ext in [".ts", ".mjs"] {
                if let Some(stem) = self.spec.strip_suffix(ext) {
                    return format!("{stem}.js");
                }
            }
        }
        self.spec.clone()
    }
}
#[derive(Deserialize)]
struct Module {
    file: String,
    code: String,
    imports: Vec<Import>,
    dynamic: usize,
    math: Vec<(usize, usize, String, f64, f64)>,
    env: Vec<(usize, usize, String, String, String)>,
    functions: Map<V>,
    dict: V,
}
fn kind(n: &V) -> &str {
    n["type"].as_str().unwrap_or_default()
}
fn id(n: &V) -> Result<&str> {
    let name = n["name"].as_str().ok_or("missing identifier")?;
    if kind(n) != "Identifier"
        || name.is_empty()
        || !name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'$')
    {
        return Err("expected simple identifier".into());
    }
    Ok(name)
}
fn list(n: &V) -> Result<&Vec<V>> {
    n.as_array().ok_or_else(|| "expected array".into())
}
fn number(v: f64) -> Result<String> {
    if v.is_finite() {
        Ok(format!("{v:?}"))
    } else {
        Err("non-finite literal".into())
    }
}
fn visit(root: &Path, sub: &Path, files: &mut Files) -> Result<()> {
    for ent in fs::read_dir(sub)? {
        let e = ent?;
        let p = e.path();
        let raw = p.strip_prefix(root)?.to_str().ok_or("non-UTF8 path")?;
        if raw.contains('\\') {
            return Err("backslashes in paths are unsupported".into());
        }
        let rel = raw.to_owned();
        let ty = e.file_type()?;
        if ty.is_symlink() {
            return Err(format!("symlink in input: {rel}").into());
        }
        if ty.is_dir() {
            if !matches!(e.file_name().to_str(), Some("node_modules" | ".git")) {
                visit(root, &p, files)?
            }
        } else if ty.is_file() {
            files.insert(rel);
        }
    }
    Ok(())
}
fn bridge(mode: &str, dir: &Path, input: &V) -> Result<Vec<Module>> {
    let mut child = Command::new("node")
        .arg(concat!(env!("CARGO_MANIFEST_DIR"), "/bridge.cjs"))
        .arg(mode)
        .arg(dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()?;
    serde_json::to_writer(child.stdin.take().unwrap(), input)?;
    let mut out = vec![];
    for line in BufReader::new(child.stdout.take().unwrap()).lines() {
        out.push(serde_json::from_str(&line?)?)
    }
    if !child.wait()?.success() {
        return Err(format!("{mode} failed").into());
    }
    Ok(out)
}
fn resolve(file: &str, spec: &str, files: &Files) -> Option<String> {
    let mut p = PathBuf::from(file);
    p.pop();
    for part in spec.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                if !p.pop() {
                    return None;
                }
            }
            name => p.push(name),
        }
    }
    let path = p.to_str()?.replace('\\', "/");
    ["", ".js", ".json", "/index.js", "/index.json"]
        .into_iter()
        .map(|x| format!("{path}{x}"))
        .find(|f| files.contains(f))
}
fn run(policy: &Policy, src: &Path, dest: &Path) -> Result<V> {
    let mut inventory = Files::new();
    visit(src, src, &mut inventory)?;
    for a in &policy.assets {
        if !inventory.contains(a)
            || a.split('/').any(|x| x.starts_with('.'))
            || [
                "js", "ts", "mjs", "cjs", "pem", "env", "key", "map", "pfx", "p12", "node",
            ]
            .contains(
                &a.rsplit('.')
                    .next()
                    .unwrap_or_default()
                    .to_ascii_lowercase()
                    .as_str(),
            )
        {
            return Err(format!("invalid asset: {a}").into());
        }
    }
    let code: Vec<_> = inventory
        .iter()
        .filter(|p| {
            !p.ends_with(".d.ts")
                && ["js", "cjs", "mjs", "ts"].contains(&p.rsplit('.').next().unwrap_or_default())
        })
        .collect();
    if inventory.len() != code.len() + policy.assets.len() {
        return Err(
            "use a clean staging directory with only source modules and explicitly listed assets"
                .into(),
        );
    }
    if policy.assets.contains("package.json") {
        let pkg: V = serde_json::from_slice(&fs::read(src.join("package.json"))?)?;
        if pkg["type"] == "module" {
            return Err("X emits CommonJS. Use a staged CommonJS package.json".into());
        }
    }
    let mut names = Map::<Vec<String>>::new();
    for (file, intrinsics) in &policy.dice {
        names.insert(file.clone(), intrinsics.keys().cloned().collect());
    }
    for (f, items) in policy.native.iter().chain(&policy.outcomes) {
        names.entry(f.clone()).or_default().extend(items.clone())
    }
    let modules = bridge("parse", src, &json!({"files":code,"names":names}))?;
    let mut all = policy.assets.clone();
    for m in &modules {
        if !all.insert(m.file.clone()) {
            return Err("duplicate output path".into());
        }
    }
    if policy
        .allow_name_changes
        .iter()
        .any(|p| !all.contains(p) || policy.assets.contains(p))
    {
        return Err("unknown module in allow_name_changes".into());
    }
    if modules.len() != code.len()
        || policy.entries.is_empty()
        || policy
            .entries
            .iter()
            .any(|p| !all.contains(p) || policy.assets.contains(p))
    {
        return Err("check entry points and source inventory".into());
    }
    let mut graph = Map::<Files>::new();
    let mut missing = Files::new();
    let mut external = Files::new();
    let mut dynamic = Map::new();
    let mut excluded = Files::new();
    for m in &modules {
        let edges = graph.entry(m.file.clone()).or_default();
        for import in &m.imports {
            let spec = import.target();
            if !import.selected(&policy.constants) {
                excluded.insert(format!("{} -> {}", m.file, spec));
                continue;
            }
            if spec.starts_with('.') {
                if let Some(target) = resolve(&m.file, &spec, &all) {
                    edges.insert(target);
                } else {
                    missing.insert(format!("{} -> {}", m.file, spec));
                }
            } else {
                external.insert(spec.clone());
            }
        }
        if m.dynamic > 0 {
            dynamic.insert(m.file.clone(), m.dynamic);
        }
    }
    let mut reached = Files::new();
    let mut work = policy.entries.clone();
    while let Some(name) = work.pop() {
        if reached.insert(name.clone()) {
            if let Some(next) = graph.get(&name) {
                work.extend(next.iter().cloned())
            }
        }
    }
    if policy.prune && (!dynamic.is_empty() || !missing.is_empty()) {
        return Err("cannot prune with unresolved or dynamic edges".into());
    }
    let mut emitted = vec![];
    let mut removed = vec![];
    let mut folds = Map::new();
    let mut selected = Map::<usize>::new();
    let mut native_functions = vec![];
    let mut tables = Map::new();
    for m in modules {
        if policy.prune && !reached.contains(&m.file) {
            removed.push(m.file);
            continue;
        }
        let mut edits: Vec<(usize, usize, String)> = vec![];
        for import in &m.imports {
            if import.target() != import.spec {
                edits.push((
                    import.start,
                    import.end,
                    serde_json::to_string(&import.target())?,
                ))
            }
        }
        for name in names.remove(&m.file).unwrap_or_default() {
            let f = m
                .functions
                .get(&name)
                .ok_or_else(|| format!("missing {} in {}", name, m.file))?;
            let tag = format!("{}#{}", m.file, name);
            if m.code.contains(&format!("__obv_{name}")) {
                return Err("reserved identifier collision".into());
            }
            let replacement =
                if let Some(digest) = policy.dice.get(&m.file).and_then(|v| v.get(&name)) {
                    let output = native::dice(f, &name, &m.file, dest, digest)?;
                    native_functions.push(tag);
                    output
                } else if policy
                    .native
                    .get(&m.file)
                    .is_some_and(|v| v.contains(&name))
                {
                    let output = native::emit(f, &name, &m.file, dest)?;
                    native_functions.push(tag);
                    output
                } else {
                    let (output, count) = outcome::emit(f, &name, &m.dict)?;
                    tables.insert(tag, count);
                    output
                };
            edits.push((
                f["start"].as_u64().unwrap() as usize,
                f["end"].as_u64().unwrap() as usize,
                replacement,
            ))
        }
        let boundary = edits.len();
        for (start, end, op, key, expected) in m.env {
            if let Some(value) = policy.constants.get(&key) {
                if !matches!(value.as_str(), "true" | "false" | "on" | "off" | "0" | "1") {
                    return Err("use public feature flags only".into());
                }
                *selected.entry(key).or_default() += 1;
                edits.push((
                    start,
                    end,
                    ((value == &expected) == (op == "===")).to_string(),
                ));
            }
        }
        for (start, end, op, a, b) in m.math {
            if edits[..boundary]
                .iter()
                .any(|(x, y, _)| *x <= start && *y >= end)
            {
                continue;
            }
            let v = match &*op {
                "+" => a + b,
                "-" => a - b,
                "*" => a * b,
                "/" => a / b,
                "%" => a % b,
                _ => continue,
            };
            if v.is_finite() {
                *folds.entry(m.file.clone()).or_insert(0usize) += 1;
                edits.push((start, end, format!("({})", number(v)?)));
            }
        }
        let keep_names = !policy.allow_name_changes.contains(&m.file);
        emitted.push(json!({"file":m.file,"code":m.code,"edits":edits,"keepNames":keep_names}));
    }
    if !names.is_empty() || selected.len() != policy.constants.len() {
        return Err(format!("unmatched function or customer flag. matched: {selected:?}, missing modules: {names:?}").into());
    }
    let count = emitted.len();
    bridge("emit", dest, &V::Array(emitted))?;
    for file in &policy.assets {
        let target = dest.join(file);
        fs::create_dir_all(target.parent().unwrap())?;
        fs::copy(src.join(file), target)?;
    }
    Ok(
        json!({"customer":policy.customer,"inputs":code.len(),"outputs":count,"assets":policy.assets.len(),
 "static_reachable_modules":graph.keys().filter(|n|reached.contains(*n)).count(),"edges":graph.values().map(|s|s.len()).sum::<usize>(),
 "dependencies":graph,"external":external,"dynamic":dynamic,"unresolved":missing,"pruned":removed,"excluded_edges":excluded,
 "constant_folds":folds,"specializations":selected,"native":native_functions,"outcomes":tables, "allow_name_changes":policy.allow_name_changes}),
    )
}
fn build() -> Result<()> {
    let args: Vec<_> = std::env::args().collect();
    if args.len() == 4 && args[1] == "compare" {
        let data: V = serde_json::from_slice(&fs::read(&args[2])?)?;
        let result = compare::evaluate(&data, args[3].parse()?)?;
        println!("{}", serde_json::to_string_pretty(&result)?);
        if result["pass"] == false {
            std::process::exit(2)
        }
        return Ok(());
    }
    let adapt = args.len() == 7 && args[1] == "adapt";
    if !adapt && (args.len() != 6 || args[1] != "build") {
        return Err(
            "usage: obv-spar-x build POLICY STAGED_SOURCE NEW_OUTPUT PRIVATE_REPORT | adapt POLICY STAGED_SOURCE NEW_OUTPUT PRIVATE_REPORT PROBES | compare SAMPLES BUDGET_PERCENT".into(),
        );
    }
    let policy: Policy = serde_json::from_slice(&fs::read(&args[2])?)?;
    let src = Path::new(&args[3]).canonicalize()?;
    let out = Path::new(&args[4]);
    let report = Path::new(&args[5]);
    let parent = out
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or(Path::new("."))
        .canonicalize()?;
    if out.exists() || report.exists() || parent.starts_with(&src) {
        return Err("use fresh output/report paths outside source".into());
    }
    let tmp = parent.join(format!(".obv-x-{}", std::process::id()));
    fs::create_dir(&tmp)?;
    let result = (|| -> Result<()> {
        let info = if adapt {
            adaptive::run_adaptive(&policy, &src, &tmp, Path::new(&args[6]))?
        } else {
            run(&policy, &src, &tmp)?
        };
        let file = fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(report)?;
        serde_json::to_writer_pretty(file, &info)?;
        fs::rename(&tmp, out)?;
        println!(
            "Built {} modules, native functions: {}, outcome tables: {}",
            info["outputs"],
            info["native"].as_array().unwrap().len(),
            info["outcomes"].as_object().unwrap().len()
        );
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_dir_all(tmp);
    }
    result
}
fn main() {
    if let Err(e) = build() {
        eprintln!("obv-spar-x: {e}");
        std::process::exit(1)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn graph_resolution() {
        let paths = Files::from(["src/index.js".into(), "util.js".into()]);
        assert_eq!(
            resolve("src/main.js", "../util", &paths),
            Some("util.js".into())
        );
        assert_eq!(
            resolve("main.js", "./src", &paths),
            Some("src/index.js".into())
        );
        assert_eq!(resolve("src/main.js", "../../util", &paths), None);
    }
}
