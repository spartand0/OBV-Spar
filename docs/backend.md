# Compile a Node backend

Obv-Spar 0.9.0 runs X inside `obv-spar build`. The npm package includes the Rust optimizer compiled to WebAssembly. Ordinary builds work offline with Node 22 or 24. Native add-on generation additionally needs rustc and a linker on the build host.

## One command for files and directories

Pass a file for a signed V8 package. Pass a staged directory for a signed CommonJS tree with optional assets, native add-ons and external dependencies. Both have continuous checks by default.

```sh
mkdir source
echo 'export const seconds = 15 * 60' > source/time.ts
echo 'console.log(require("./time.ts").seconds)' > source/server.ts
npx obv-spar keygen keys
npx obv-spar build source --out release --key keys/signing.pem > report.json
npx obv-spar verify release --public-key keys/verify.pem --guard
npx obv-spar run release --public-key keys/verify.pem
```

Expect 900. On the client run `node release/guard.cjs server.js`. Keep keys, settings and the private report in CI. The JS API uses `build({entry, out, privateKey, entries, config, probes, dependencies, onReport})`. The CLI prints the private analysis under `report`.

The compiler infers a single source file or a unique top-level index, server or main module. Otherwise repeat `--entry` for each executable. Paths are relative to the input directory. The first is the default. Select another with `run --entry worker.js`. A top-level CommonJS package.json ships automatically unless you supply an explicit asset list. Stage only files intended for clients. Pass `--dependencies` to include a production node_modules directory in integrity checks.

## Select functions for optimization

In another fresh directory with your keys available, try the following. This example uses a native add-on.

```sh
mkdir source
cat > source/api.ts <<'TS'
export function split(gross: number, rate: number) {
  const net = Math.floor(gross / (1 + rate / 100))
  const tax = gross - net
  return { net, tax }
}
export function status({ done = 0, left = 0 } = {}) {
  if (left > 0 && done === 0) return 'new'
  if (left > 0) return 'active'
  return 'finished'
}
export const seconds = 15 * 60
TS
cat > settings.json <<'JSON'
{
  "customer": "example",
  "entries": ["api.js"],
  "native": {"api.js": ["split"]},
  "outcomes": {"api.js": ["status"]}
}
JSON
npx obv-spar build source --config settings.json --out delivery --key keys/signing.pem > private-report.json
node -p "require('./delivery/app/api').split(119,19)"
```

Benchmark native candidates before selecting them. Marshaling arguments and creating objects across Node-API can cost much more than a short arithmetic function.

## Declaring the delivery

- **Inventory.** Stage only the files you intend to deliver. Use `entries` for the server, workers and other independent roots. Policy paths use the emitted names. The compiler normalizes supported `.ts` and `.mjs` files to `.js` and keeps `.cjs` names. Use CommonJS package metadata. Only list approved non-code files under `assets`. Dependencies remain external. Use a separate directory for output and an unused report path.
- **Whole-program analysis.** The report includes local import edges, external dependencies, nonliteral calls, unresolved paths and reachability. By default every staged module ships. Enable `prune` only for a closed graph with all entry points known. The compiler rejects pruning if it encounters recognized dynamic imports or missing relative targets. Reflection, custom loaders, aliases of `require`, file-based routing and framework discovery can escape static analysis.
- **Partial evaluation.** The Rust pass folds finite literal arithmetic. esbuild then simplifies expressions and dead branches. Framework-specific code that scans source files at runtime may need a build adapter to materialize metadata.
- **Customer specialization.** Set `constants` to public string feature flags such as `{"PREMIUM":"off"}`. X evaluates direct strict comparisons such as `process.env.PREMIUM === 'on'`. It tracks conditional import edges under simple if/else and conditional expressions. Use the same fixed settings in the reference build. Unmatched requested flags fail the build. The customer label by itself changes no behavior.
- **Native compilation.** Select top-level numeric function declarations in `native`. The current subset accepts double arguments, straight-line const bindings, arithmetic, selected unary Math functions and a final number or flat object. It assumes standard built-ins, plain numeric inputs and no use before binding initialization. The separate `dice` option explicitly substitutes a UTF-16 bigram similarity implementation for a developer-reviewed function pinned by its source digest. Review its semantics before opting in. It cannot translate arbitrary strings or async code.
- **Outcome compilation.** The current subset takes one plain record of nonnegative counts with zero defaults. It supports early returns comparing fields to zero and literal or frozen dictionary results. X enumerates the zero and positive cases for each field and emits a table for up to twelve fields. Keep validation outside the function. The outcomes remain public.
- **Names.** Only opt into `allow_name_changes` for measured modules that tolerate local function name changes. This skips per-call function name restoration. Compare observable behavior including exported names and framework metadata.
- **Compatibility.** Keep startup checks, database tests and application-specific parity checks in CI. A successful build does not establish semantic equivalence. The source parser cannot model all JS scope, mutation, initialization and coercion semantics. The native and table passes are opt-in. Unsupported selected functions fail the build. Other code remains inspectable JavaScript. A server owner can copy outputs and alter execution.

## Compare performance

Run `npx obv-spar compare samples.json --budget 2`. Supply `samples.original` and `samples.compiled` arrays with equal numbers of observations, at least three per build. Each observation needs positive `rps`, `p50` and `p95` values from the same workload. The CLI reports the change in medians and exits with status 2 if throughput falls or p95 rises beyond the requested percentage. Status 1 indicates an input or build error. Check round variability before inferring steady-state performance.

The [compiler license](../LICENSE) and [additional permission for applications](../ADDITIONAL-PERMISSION.md) apply.

## Adaptive builds

The `--probes` option benchmarks eligible modules during CI. Run it with trusted application code in a disposable build environment with synthetic inputs and no production credentials. Profiling executes top-level initialization and the named exports. Use only synchronous, deterministic, side-effect-free functions with JSON inputs. The profiler rejects async results and observable input mutations.

For the small application above, save the following as `probes.json`.

```json
[
  {"module":"api.js","export":"split","inputs":[[0,19],[119,19],[1200,7]]},
  {"module":"api.js","export":"status","inputs":[[],[{}],[{"left":1}],[{"done":1,"left":1}],[{"done":1}]]}
]
```

```sh
npx obv-spar build source --config settings.json --probes probes.json --out tuned --key keys/signing.pem > tuning-report.json
```

Supply at least one probe for every module in `native`, `outcomes`, `dice` and `allow_name_changes`. Exercise every relevant function and boundary. The JavaScript reference uses the same compiler front end, flags and graph settings with those optional transformations disabled. The compiler checks each case against this reference and refuses mismatches. This does not replace testing against the original application.

The profiler warms each implementation and alternates their order across 15 measured rounds. Rust compares paired timing ratios. A module keeps its candidate only if each probe's median ratio is at most one. A losing candidate falls back to compiled JS, then the combination is measured again. All optional changes in one module are selected together. The final build is generated afresh so rejected binaries and profiling data stay out of the client directory. Measurements in the report include raw nanoseconds per call. Timings can vary by machine, load and fixture selection.

Run end-to-end comparisons with the [guarded delivery](../docs/guard.md) on a representative host. Use `npx obv-spar compare http.json --budget 0` for a zero-regression budget on median throughput and p95 latency. Measure cold start separately. The adaptive pass can improve a function while the complete server slows down.

## Build the compiler from source

Prepare Rust, Cargo and the locked dependencies on the build machine once. This project was tested with Rust 1.89.

```sh
npm ci
rustup target add wasm32-unknown-unknown
cargo fetch --locked --manifest-path rust/Cargo.toml
npm run build:compiler
```

The build uses the Cargo cache offline. Rebuild after modifying Rust sources. `npm pack` rebuilds and includes the WebAssembly optimizer. The client release contains no compiler.
