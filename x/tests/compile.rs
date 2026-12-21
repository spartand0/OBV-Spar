use serde_json::{json, Value};
use std::{
    fs,
    path::PathBuf,
    process::Command,
    sync::atomic::{AtomicUsize, Ordering},
};
static RUN: AtomicUsize = AtomicUsize::new(0);
struct Temp(PathBuf);
impl Drop for Temp {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}
impl Temp {
    fn new() -> Self {
        let t = std::env::temp_dir().join(format!(
            "obv-x-{}-{}",
            std::process::id(),
            RUN.fetch_add(1, Ordering::SeqCst)
        ));
        fs::create_dir(&t).unwrap();
        fs::create_dir(t.join("input")).unwrap();
        Self(t)
    }
    fn put(&self, file: &str, code: &str) {
        fs::write(self.0.join("input").join(file), code).unwrap()
    }
    fn build(&self, policy: Value, label: &str, success: bool) -> Value {
        let report = format!("{label}.json");
        fs::write(self.0.join("policy.json"), policy.to_string()).unwrap();
        let r = Command::new(env!("CARGO_BIN_EXE_obv-spar-x"))
            .current_dir(&self.0)
            .args(["build", "policy.json", "input", label, &report])
            .output()
            .unwrap();
        assert_eq!(
            r.status.success(),
            success,
            "{}",
            String::from_utf8_lossy(&r.stderr)
        );
        assert_eq!(self.0.join(label).exists(), success);
        if !success {
            return Value::Null;
        }
        serde_json::from_slice(&fs::read(self.0.join(&report)).unwrap()).unwrap()
    }
    fn node(&self, code: &str) {
        assert!(Command::new("node")
            .current_dir(&self.0)
            .args(["-e", code])
            .status()
            .unwrap()
            .success())
    }
}
#[test]
fn all_five_passes() {
    let t = Temp::new();
    t.put(
        "api.js",
        r#"
   const calc = require('./math.ts')
   const minutes = 15 * 60 * 1000
   const plan = process.env.PREMIUM === 'on' ? require('./plus') : require('./basic')
   function state({done=0, pending=0}={}){
      if(done===0 && pending>0) return "hold";
      if(done>0) return "ok";
      return "idle"
   }
   module.exports = {plan,minutes,state,calc}
 "#,
    );
    t.put(
        "math.ts",
        r#"export function split(ttc:number,rate:number){
    const net = Math.floor(ttc/(1+rate/100))
    const vat = ttc-net
    return {net,vat}
 }"#,
    );
    t.put("plus.js", "module.exports='other-customer'");
    t.put("basic.js", "module.exports='base'");
    let p = json!({"customer":"local","entries":["api.js"],"prune":true,"native":{"math.js":["split"]},"constants":{"PREMIUM":"off"},"outcomes":{"api.js":["state"]}});
    let result = t.build(p.clone(), "out", true);
    assert_eq!(result["pruned"], json!(["plus.js"]));
    assert_eq!(result["constant_folds"]["api.js"], 1);
    assert_eq!(result["outcomes"]["api.js#state"], 4);
    assert_eq!(result["native"][0], "math.js#split");
    t.node(
        r#"
 const a=require('node:assert/strict'), api=require('./out/api')
 a.equal(api.minutes,900000)
 a.equal(api.plan,"base")
 a.equal(api.state(),"idle")
 for (let i=0;i<200;i++){
   const n=Math.floor(i/(1+19/100))
   a.deepEqual(api.calc.split(i,19),{net:n,vat:i-n})
   for(const pending of [0,1,10]) a.equal(api.state({pending,done:i}),i?'ok':pending?'hold':'idle')
 }
 a.throws(()=>api.calc.split({},1),TypeError)
 "#,
    );
    t.put(
        "plus.js",
        "module.exports='changed-without-reaching-other-users'",
    );
    t.build(p.clone(), "again", true);
    for f in ["api.js", "math.js", "basic.js"] {
        assert_eq!(
            fs::read(t.0.join("out").join(f)).unwrap(),
            fs::read(t.0.join("again").join(f)).unwrap()
        );
    }
    let mut premium = p;
    premium["constants"]["PREMIUM"] = json!("on");
    let selected = t.build(premium, "premium", true);
    assert_eq!(selected["pruned"], json!(["basic.js"]));
    t.node("require('node:assert/strict').equal(require('./premium/api').plan,'changed-without-reaching-other-users')");
}
#[test]
fn dynamic_and_unmatched_are_not_silently_pruned() {
    let t = Temp::new();
    t.put("main.js", "module.exports=n=>require(n)");
    let p = json!({"customer":"a","entries":["main.js"],"prune":true});
    t.build(p, "out", false);
    t.build(
        json!({"customer":"a","entries":["main.js"],"native":{"main.js":["missing"]}}),
        "out",
        false,
    );
    t.put("main.js", "module.exports=require('./gone')");
    t.build(
        json!({"customer":"a","entries":["main.js"],"prune":true}),
        "out",
        false,
    );
}
#[test]
fn rejection_does_not_emit_source() {
    let t = Temp::new();
    t.put(
        "main.js",
        "function calc(x){return console.log(x)} module.exports=calc",
    );
    t.build(
        json!({"customer":"a","entries":["main.js"],"native":{"main.js":["calc"]}}),
        "out",
        false,
    );
    t.put("main.js", "function f({n=0}={}){if(n>4)return 5;return 1}");
    t.build(
        json!({"customer":"a","entries":["main.js"],"outcomes":{"main.js":["f"]}}),
        "out",
        false,
    );
    t.put("main.js", "module.exports=1");
    t.put(".env", "FAKE=1");
    t.build(
        json!({"customer":"a","entries":["main.js"],"assets":[".env"]}),
        "out",
        false,
    );
}
#[test]
fn esm_and_ts_rewrite() {
    let t = Temp::new();
    t.put("math.ts", "export const inc=(x:number)=>x+1");
    t.put(
        "use.mjs",
        "import {inc} from './math.ts'; export const result=inc(5)",
    );
    t.build(
        json!({"customer":"test","entries":["use.js"],"prune":true}),
        "out",
        true,
    );
    t.node("require('node:assert/strict').equal(require('./out/use').result,6)");
}

#[test]
fn adaptive_profiles_staged_functions_and_validates_inputs() {
    let t = Temp::new();
    t.put("api.ts", "export function cost(x:number){ return x * 10 }");
    let policy =
        json!({"customer":"development","entries":["api.js"],"native":{"api.js":["cost"]}});
    fs::write(t.0.join("policy.json"), policy.to_string()).unwrap();
    let execute = |probes: Value| {
        fs::write(t.0.join("probes.json"), probes.to_string()).unwrap();
        Command::new(env!("CARGO_BIN_EXE_obv-spar-x"))
            .current_dir(&t.0)
            .args([
                "adapt",
                "policy.json",
                "input",
                "adaptive",
                "report.json",
                "probes.json",
            ])
            .output()
            .unwrap()
    };
    assert!(!execute(json!([])).status.success());
    assert!(
        !execute(json!([{"module":"api.js","export":"cost","inputs":[]}]))
            .status
            .success()
    );
    let output = execute(json!([{"module":"api.js","export":"cost","inputs":[[3],[0],[-1]]}]));
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let data: Value = serde_json::from_slice(&fs::read(t.0.join("report.json")).unwrap()).unwrap();
    assert_eq!(data["adaptive"]["rounds"][0][0]["matches"], 3);
    assert_eq!(
        t.0.join("adaptive/api.js.cost.node").exists(),
        !data["native"].as_array().unwrap().is_empty()
    );
    assert!(!t.0.join("adaptive/samples.json").exists());
    t.node("if(require('./adaptive/api').cost(6)!==60)throw Error('unexpected output')");
}

#[test]
fn adaptive_refuses_a_behavior_change() {
    let t = Temp::new();
    t.put("api.js","function decision({n=0}={}) { if(n===0)return 'no'; return 'yes' } module.exports={decision}");
    let policy = json!({"customer":"test","entries":["api.js"],"outcomes":{"api.js":["decision"]}});
    fs::write(t.0.join("policy.json"), policy.to_string()).unwrap();
    // Negative input is deliberately outside the outcome lowering contract.
    fs::write(
        t.0.join("probes.json"),
        json!([{"module":"api.js","export":"decision","inputs":[[{"n":-1}]]}]).to_string(),
    )
    .unwrap();
    let output = Command::new(env!("CARGO_BIN_EXE_obv-spar-x"))
        .current_dir(&t.0)
        .args([
            "adapt",
            "policy.json",
            "input",
            "adaptive",
            "report.json",
            "probes.json",
        ])
        .output()
        .unwrap();
    assert!(!output.status.success());
    assert!(!t.0.join("adaptive").exists());
    assert!(String::from_utf8_lossy(&output.stderr).contains("Output mismatch"));
}
