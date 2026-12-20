# Keeping selected implementations on the build machine

A normal build bundles all reachable application logic. An optional JSON policy changes how the bundler handles designated private directories. Use this when the implementation has commercial value but the outputs for a bounded customer contract can be shared in full.

[Example entry](examples/device/client.ts) · [Private TypeScript](examples/device/vendor/tuning.ts) · [Policy](examples/device/policy.json)

```json
{
  "private": ["./vendor"],
  "forbid": ["factoryDiagnostics", "vendor_cutoff"],
  "modules": [{
    "file": "./vendor/tuning.ts",
    "functions": {
      "adjust": [{"min": 0, "max": 1023}, ["compact", "wide"]]
    },
    "machines": {
      "monitor": ["tick", "overload", "reset"]
    }
  }]
}
```

All paths are relative to the policy. Keep configuration and private files outside the delivered directory. Apply it with `--policy examples/device/policy.json`, the programmatic `policy` file path or OBV_POLICY in CI. The policy is trusted build input. Never enable a policy from an unreviewed submission on a runner with signing credentials.

## Outcomes only

With `--outcomes-only` or `build({ outcomesOnly: true, ... })`, point the entry at the one declared private module. Obv-Spar evaluates its named functions in a separate process and replays every tuple in reverse order. The emitter receives only arrays of scalar results from the process. Optional assessment counts stay on the build machine. The emitter validates these against the declared domains, renders fresh lookup functions, and replays the final module before signing. The public bundler never receives the private entry or an application wrapper. The CLI runs trusted build code and is not a sandbox.

```json
{
  "private": ["vendor"],
  "modules": [{
    "file": "vendor/decision.ts",
    "functions": { "decision": [{ "min": 0, "max": 100 }] },
    "publicStrings": ["allow", "review"]
  }]
}
```

- Use deterministic synchronous functions with finite inputs. Numbers, booleans and null are accepted by default. Approve each possible text result with the module's `publicStrings` list. The list is checked on the build host. All returned values, including any secrets encoded in numbers or approved strings, are public.
- By default all declared functions ship in sorted order. Use `--expose` or the customer export list to narrow them. A through D operate on the results. Optional projection helpers are checked privately. The public output omits the private classifications.
- This mode produces portable CJS or ESM. Use the standard build for public wrapper logic, machines, Node bytecode or performance gates. Strict builds reject those options and ordinary bundling settings. Use a trusted deployment key and `obv-spar verify client --public-key keys/verify.pem --outcomes-only` to reject a signed ordinary bundle. The verifier checks the signed declaration and inventory. It cannot establish what an untrusted signer compiled.
- Compare releases with the same public names, ordered domains, outcomes, compiler and build settings, customer and signing key. Equivalent implementations can produce identical files. The facts that a customer sees, such as the allowed inputs, API names and all delivered prices, can support accurate guesses or complete behavioral clones.

## Counterfactuals

Use `--outcomes-only` with [this policy](examples/counterfactual/policy.json) and [these three alternatives](examples/counterfactual/vendor/calibration.ts). From the repository root, after installing dependencies and creating a signing key, run

```sh
node src/cli.cjs build examples/counterfactual/vendor/calibration.ts --policy examples/counterfactual/policy.json --outcomes-only --key keys/signing.pem --out band-client
node src/cli.cjs verify band-client --public-key keys/verify.pem --outcomes-only
node -p 'require("./band-client").band(6)'
```

The example returns `normal`. Each key in `functions` needs a corresponding rule in `counterfactuals`. Each rule lists 2 to 1,024 distinct private function exports in `variants`. They must accept the same arguments. The sum of input counts multiplied by variant counts across the selected functions must fit the module budget of 262,144 cells. The compiler also replays each variant. Machines and explicit projections cannot be combined with this option.

- **`exact`** preserves the scalar output. A disagreement stops the build and identifies the first differing public input. For example, use `{"mode":"exact","variants":["first","second"]}`.
- **`classes`** creates a new public function with a different name from the private variants. Its result is a group ID starting at zero, numbered by the first input in each group. Set `minClasses` to reject a result with too few groups. The default and minimum are both 2. For text results, supply one `{"at":[6],"value":"normal"}` anchor per group, with distinct values approved in `publicStrings`. The build rejects conflicting anchors.

### How grouping works

Suppose two variants return scores 10 and 11 at the first input, 11 and 12 at the second, and 30 and 31 at the third. A single mapping from score to public answer must give 10 and 11 the same answer. The shared 11 forces 12 into that group too. The compiler keeps 30 and 31 in a second group. The resulting public answers are `[0, 0, 1]`.

Every merge follows from one of these equality requirements. Keeping the remaining groups separate gives the finest possible grouping for a single deterministic mapping of the raw score. The compiler checks the mapping against every observed result. The client runs a lookup without loading the alternatives. The CLI prints counts in `assessment.counterfactuals` and the JS API exposes them to `onAssessment`. Keep this report private.

The guarantee covers only those alternatives and inputs. Changing the list of models or the input order can change the groups or their IDs. Review the resulting behavior before shipping it. The partition itself is public and can disclose patterns in the underlying rules. Identical files require identical public behavior and matching build settings as described above.

## Functions

For each declared named export, the builder calls the function for every argument tuple in the listed domain. Each axis is an inclusive safe-integer range or an enumeration of distinct finite numbers, booleans or strings. Outputs must be finite numbers, strings, booleans or null. Use deterministic synchronous functions with no side effects. A lookup is generated from those outputs alone, then all arguments are replayed in reverse order against the function and the generated module. Negative zero is unsupported. Inputs must have the exact declared arity. Invalid arguments throw RangeError in the release. The private source must be self-contained and bundleable to Node CommonJS. Use an explicit value domain that matches the published API.

The example generates 2,048 calibration outputs. The lab variant and factory diagnostic export are outside the contract. Their implementations are never passed to the public bundler. Public values must be safe to reveal in bulk. For example, a derived lookup that returned a private signing key would still disclose it. Tables can make wholesale copying of the allowed outputs easier.

## Stateful sessions

Import `machine` from `obv-spar/model` in the private module. It returns a factory. Each call creates an independent event handler. The step receives a string or safe-integer state and one permitted event, and returns a pair containing the next state and a scalar output. No clocks, randomness, ambient data, mutable closures or external I/O can participate in the rules.

```js
import { machine } from 'obv-spar/model'
export const create = machine('off', (state, event) => {
  const next = event === 'toggle' ? (state === 'on' ? 'off' : 'on') : state
  return [next, next === 'on']
})
```

Declare the export in machines with the event domain, for example `{"create":["toggle","read"]}`. CI explores reachable states from the initial state, replaces state names with indices and emits transition and output arrays. It rechecks each step and the generated handler's immediate output after a shortest path to each state. The deployment can process sessions of arbitrary length. The transition graph and outputs are observable. The device example has three states and nine transitions. An out-of-domain event throws before changing the session.

## Safeguards and coverage

- Imports under private paths must resolve to explicitly declared modules. The public graph receives generated replacements. Undeclared private imports, aliases detected through real paths or hard links, missing declared modules and unexpected configuration fields abort the build. A private module may call other vendor modules during evaluation. Duplicated source, build plugins or dependencies outside the protected paths require separate review.
- Use a private directory with no modules to forbid its imports entirely. Supply optional forbidden strings for known markers. The builder checks decoded JS string literals and emitted bytes, including the manifest. These are literal checks, not a general secret detector. Do not put actual production secrets in the configuration.
- A module has a 262,144-cell budget, counting all function tuples and reachable transitions. Limits include 12 axes per function, 1,024 items per enumeration, 4,096 states per machine, 10 million replay steps per machine, 64 KiB per encoded output and 8 MiB of generated code per module. The evaluation worker has a 30-second timeout. An over-budget build stops. No automatic source fallback is allowed.
- Replay catches many accidental stateful or inconsistent calculations. It is not a proof of mathematical equivalence or a sandbox. The worker executes trusted vendor code locally. Test the final integrated release, including business-level validation and any optional stripping flags.
- The signed manifest contains counts of generated rows and transitions. It does not list the private files. A function's result table, accepted arguments, reachable behavior and any remaining ordinary JS are client-visible. Use this feature only where disclosure of those facts is acceptable.

## Optional build checks

### Approved results in A and D

The [sensor example](examples/sensor/D.json) declares a public operation named `action` and the private projection `{"action":{"from":"severity","map":"toAction"}}`. For every allowed tuple, the evaluator checks that `action(...args)` equals `toAction(severity(...args))`. It repeats the checks in reverse order. Rust rejects a private class associated with multiple public outputs. Only public outputs enter the lookup for this operation. A separate declaration of the raw operation would expose those values again. Keep that operation private.

The vendor report counts distinct values and transitions between adjacent values along the final numeric axis, holding all other inputs fixed. Boundary counts are zero without a final range. These counts measure what the selected lookup retains. They do not establish confidentiality or resistance to copying. The application developer chooses the mapping and the public entry point.

### Customer builds in B and D

Use a top-level `customers` object such as `{"demo":{"expose":["quote"],"features":{"EXTRA":false}}}`. An unlisted customer, a request for additional exports or a different feature value fails the build. A requested subset can further narrow the exposed API. The compiler uses the policy values for all features. Exclusion happens at build time and does not prevent an administrator from modifying a delivered package. Without this object, specify the workflow exports explicitly.

### Disclosure checks in C and D

The [freight example](examples/freight/D.json) supplies a top-level `disclosure` array. Each suite selects a public Node export and 2–4096 cases with JSON arguments and at least two distinct string, finite number or boolean labels under `secret`. Use synthetic labels and trusted code. The build runs the staged API in a subprocess. Synchronous plain JSON results are checked one scalar field at a time, including array elements, nulls and missing fields. Paths are JSON Pointers, with `(return)` for scalar results.

* `direct` means the field equals the label on every case.
* `separates-samples` means each sampled field value corresponds to one label. Unique unrelated values can trigger this signal.
* `partial` means the field varies but some values occur with multiple labels. This alone does not establish correlation.

Constant fields are omitted. The check cannot rule out leaks through combinations of fields, timing or untested inputs. The CLI includes findings in the private receipt. To enforce a policy, use the programmatic callback, for example

```js
await build({
  ...options,
  onAssessment({ disclosures }) {
    if (disclosures.some(s => s.findings.some(f => f.signal === 'direct')))
      throw new Error('Review public fields before release')
  },
})
```

## Rust compilation

The evaluator records scalar output IDs in row-major order. Each record passed to Rust contains an event alphabet width (zero for functions), cell count, the last numeric range length (zero for other inputs), output IDs and optional successor or private classification IDs. Only numbers enter this interface. The compiler and evaluator run on the vendor host. The CLI signs the release after scans and optional benchmarking. The standard CLI archive inventory contains no Rust binary.

### Decisions

* A searches tiles of 4 through 256 consecutive results. Each tile can be constant, a single threshold between two results, or a reference to a dense exception region. The compiler minimizes slot count among these models. If tiling is not beneficial it uses the exact shared-block representation. A categorical final axis uses blocks directly.
* B shares identical contiguous blocks, selecting the least expensive power-of-two block size and accounting for index and padding. Dense tables remain possible. It also compiles the workflow and reachable event machines as described below.
* C partitions each numeric final axis at changes of output. The generated JS binary-searches those intervals. A boundary between consecutive integers k−1 and k can be placed at k−0.75 or k−0.25. Both positions agree at the integers and disagree at k−0.5. The build derives a selector from the customer identifier and the boundary index. Rust generates and checks both alternatives. The selector provides no secret or customer enforcement. Constant decisions and discrete enumerations need no threshold.
* D combines A's tile selection with C's two alternative boundary choices for single-change tiles that change within a numeric axis. Dense exceptions, changes at tile edges and changes across categorical records receive no ambiguity credit. The state and workflow treatment follows B.

The assessment counts differing cuts as witnesses. Each witness demonstrates two possible extensions at a midpoint. The API still rejects fractional inputs. These alternatives say nothing about whether a reviewer could infer a likely original formula, whether the derived rule is itself valuable or whether a customer can copy the outputs. This preview addresses finite input domains, including multidimensional discrete grids. It cannot compile a general continuous solver or guarantee confidentiality.

### Workflow and state

B and D require an ESM entry and at least one explicit public export. The build rejects selecting a declared helper by its own name. Esbuild constructs the selected facade and removes unused exports. A helper may remain reachable through an alias, a return value or other application code. The vendor is responsible for the workflow design and exposed fields. Native side effects and external assets are outside the finite policy model.

Machine classes are refined by output and successor class for every event until stable. The initial class stays zero. Every original transition mapped into a shared class must agree. A and C keep the reachable states distinct. All four editions pack a successor in twelve bits and use the upper bits for output ID. The generated module replays every tuple and the shortest witness for every reachable transition before bundling.

### Private release assessment

Each per-module report has one entry per operation with its representation, original cells, emitted slots and witness count. Functions additionally include three recovery estimates. For each of 64, 256 and 1,024 observations, cap the budget at the domain size and split the flattened domain into equal-width buckets up to rounding. Use one middle observation per bucket and compare this prediction with every cell. This simple deterministic probe covers the internal mapping even if it is hidden behind a workflow. It is separate from independent blind trials. Slot counts are representation entries, not file sizes.

The CLI prints the assessment in the build receipt only. Do not deliver it. With the programmatic API, pass an optional async `onAssessment` callback to reject publication when the measurements exceed a project-specific limit. The existing performance gate independently compares representative workload timings against a supplied reference. Both are vendor-side operations. Verify the delivered signature separately.

```sh
cargo test --offline --locked --manifest-path rust/Cargo.toml
npm test
sh test/pack.sh
```
