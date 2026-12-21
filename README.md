<p align="center">
  <a href="https://github.com/spartand0/OBV-Spar/actions/workflows/ci.yml"><img alt="Compiler tests" src="https://github.com/spartand0/OBV-Spar/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/spartand0/OBV-Spar/releases/tag/v0.9.0"><img alt="Release v0.9.0" src="https://img.shields.io/badge/release-v0.9.0-62e7c5"></a>
  <a href="#quickstart"><img alt="Node 22 and 24" src="https://img.shields.io/badge/node-22%20%7C%2024-afa2ff"></a>
  <a href="#license"><img alt="License AGPL v3" src="https://img.shields.io/badge/compiler-AGPL--3.0-62e7c5"></a>
</p>

<p align="center">
  <a href="https://spartand0.github.io/OBV-Spar/"><b>Open playground ↗</b></a> ·
  <a href="https://spartand0.github.io/OBV-Spar/editor.html">Advanced editor</a> ·
  <a href="#quickstart">Quickstart</a> ·
  <a href="POLICY.md">Write a policy</a> ·
  <a href="docs/guide.md">Integration guide</a> ·
  <a href="ci/README.md">Ship from CI</a> ·
  <a href="https://github.com/spartand0/OBV-Spar/releases/latest">Download</a>
</p>

# Obv-Spar

**Compile JavaScript and TypeScript for offline delivery.** Ship a signed Node package with continuous file checks, or turn a finite rule into a portable library of verified answers.

[![TypeScript checkout API alongside its signed V8 package](.github/playground.png)](https://spartand0.github.io/OBV-Spar/#project)

## When the customer runs the server

The [checkout demo](https://spartand0.github.io/OBV-Spar/#project) bundles two TypeScript files into `module.v8`. The customer gets a binary cache, a Node loader, package metadata and a signed inventory. The loader checks the release before the first request. It also watches files and runs background checks by default. A mismatch stops the Node process with status 78.

Use the [guarded build](docs/guard.md) when you can pin the runtime and deploy to an immutable directory. Rebuild for each target. The cache remains inspectable and an administrator who controls the host can replace the local checks. Keep secrets outside the package.

## Quickstart

**X is the default compiler in 0.9.0.** Use one package and one command for a file or a [staged backend](docs/backend.md). The Rust optimizer ships as WebAssembly. Standard builds need only Node.js 22 or 24 on the build host.

```sh
npm install -D https://github.com/spartand0/OBV-Spar/releases/download/v0.9.0/obv-spar-0.9.0.tgz
npx obv-spar keygen keys
npx obv-spar build src/server.ts --key keys/signing.pem --out release
npx obv-spar verify release --public-key keys/verify.pem --guard
npx obv-spar run release --public-key keys/verify.pem
```

To preserve separate modules, pass the staged directory instead of a file, for example `npx obv-spar build src --entry server.ts --out backend --key keys/signing.pem`. Use `--config` for project settings and `--probes` to benchmark trusted code. Keep logs and writable data outside the release. See [building from source](docs/backend.md#build-the-compiler-from-source) for contributor setup.

### Try it in your browser

[Inspect the release](https://spartand0.github.io/OBV-Spar/#project), compare the files and flip one bit in a temporary copy. The [editor](https://spartand0.github.io/OBV-Spar/editor.html) has runnable examples, policies, benchmarks and signed portable downloads. The browser runs the shared compiler via WebAssembly and checks the generated module in QuickJS. Pasted code stays on your device.

You can also [build a Node module](https://spartand0.github.io/OBV-Spar/editor.html#node). Native dependencies run on the target host. Bundle mode keeps implementation logic visible. See the [playground guide](https://github.com/spartand0/OBV-Spar/tree/main/playground) for supported workflows.

### Run the release demo with no install

The small portable demo uses a fee schedule with 16 inputs.

[Download the demo](https://github.com/spartand0/OBV-Spar/releases/download/v0.9.0/quote-demo.zip), unzip it and open the `quote-demo` folder. All you need is **Node.js 22 or 24**.

```sh
node -p "require('./client').quote(6)"
```

The answer is `{ cents: 150 }`. Open `client/index.cjs` to inspect the delivered module. [Release checksums](https://github.com/spartand0/OBV-Spar/releases/download/v0.9.0/SHA256SUMS)

### Compare a formula and a table

Run the experiment locally. It needs no Rust toolchain, account, API key or activation server.

```sh
git clone https://github.com/spartand0/OBV-Spar.git
cd OBV-Spar
npm ci
npm run demo
```

### Use it in your project

Install the [GitHub release](https://github.com/spartand0/OBV-Spar/releases/tag/v0.9.0) as a development dependency. Run the following from an npm project in a fresh working directory.

```sh
npm install -D https://github.com/spartand0/OBV-Spar/releases/download/v0.9.0/obv-spar-0.9.0.tgz
npx obv-spar doctor
npx obv-spar init fees
cd fees
npx obv-spar keygen keys
npx obv-spar build index.ts --policy policy.json --mode portable \
  --key keys/signing.pem --out client > receipt.json
npx obv-spar verify client --public-key keys/verify.pem
node -p 'require("./client").quote(6)'
```

You should see `{ cents: 150 }`. Try `quote(16)` to see the contract reject an out-of-range input. Build again into a new output directory.

| Stays on the build machine | Goes to the customer |
| --- | --- |
| `vendor/fees.ts`, `index.ts`, `policy.json` | `client/index.cjs` and `client/package.json` |
| Signing key, build report and tests | `client/manifest.json` and `client/signature.bin` |

Ship only `client/`. Give the verifier a trusted copy of `keys/verify.pem` separately. Never distribute `signing.pem`. The installed compiler and its dependencies are build tools. The starter delivery runs offline with Node alone.

## Ship the answers. Keep the implementation.

**Outcomes only** is available on `main` and in the [playground](https://spartand0.github.io/OBV-Spar/editor.html). It builds a portable library from a finite input contract and verified public results. A build stops if it would require a public wrapper or an unapproved text result. You can require this mode again when verifying the signed release.

[See the test](test/outcomes.test.cjs) that compiles three different implementations of the same rule in five configurations. Within each configuration, the module, package metadata, manifest and signature must all match byte for byte.

From a checkout of this repository, using Node 22 or 24, run

```sh
npm ci
node src/cli.cjs keygen keys
node src/cli.cjs build examples/starter/vendor/fees.ts --outcomes-only --policy examples/starter/policy.json --key keys/signing.pem --out fee-client
node src/cli.cjs verify fee-client --outcomes-only --public-key keys/verify.pem
node -p 'require("./fee-client").fee(6)'
```

This returns `150`. Only the declared `fee` function ships. Keep the key directory and policy on the build machine. Read the [limits and policy options](POLICY.md#outcomes-only) before choosing a delivery mode.

## What if two sources already agree?

Imagine a pricing function with 16 allowed inputs. One developer wrote a formula. Another wrote a table.

```ts
// Implementation A
const fee = (n: number) => 125 + 25 * Math.floor(n / 4)

// Implementation B
const fee = (n: number) => [125,125,125,125,150,150,150,150,175,175,175,175,200,200,200,200][n]
```

**They produce byte-for-byte identical deliveries.** The demo builds both versions with the same fresh signing key, checks every valid input, tests invalid inputs and compares every file.

```text
$ npm run demo

Two different TypeScript implementations
16 / 16 inputs matched in both releases
4 identical files, including the signature
quote(6) → {"cents":150}
```

> [!IMPORTANT]
> **What can AI recover?** From identical bytes alone, neither a human nor an AI can determine which of those two sources was used. Both can recover the prices, infer a formula and write a working clone. The demo proves ambiguity for these two originals. It says nothing about secrets left in ordinary bundled code.

[Inspect the experiment](src/start.cjs) · [Read the private function](examples/starter/vendor/fees.ts) · [See its policy](examples/starter/policy.json)

## What if the private implementations disagree?

In the [counterfactual compilation demo](examples/counterfactual/demo.cjs), 256 calibration functions disagree on **every single input**. You want to publish a temperature band while keeping the individual scores on your build machine.

Obv-Spar finds the most detailed grouping of scores that gives the same answer for every listed model at each input. You choose names for the groups and how many groups the API needs. If the compiler cannot meet that requirement, the build stops.

```sh
npm ci
npm run demo:counterfactuals
```

| What the demo checks | Result |
| --- | --- |
| Private models × inputs | 256 × 1,024 = 262,144 evaluations before replay |
| First disagreement with exact answers required | Input 0, build stopped |
| Public API with grouping enabled | 1,024 scores → idle, normal, warm, hot |
| Compared with a two-model build and a handwritten reference | All four files identical, including the signature |

Grouping changes the API. Use `exact` when you need the original answers. Both options require a finite domain. Anyone can still copy the public behavior. [Read the rules](POLICY.md#counterfactuals) or try the [small TypeScript example](examples/counterfactual/policy.json).

## How it works

1. **Define the public contract.** List the private modules in a [policy](POLICY.md). Give each function a finite set of valid inputs or declare the events of a finite-state machine.
2. **Compute the answers in CI.** Obv-Spar runs your trusted code over the domain, generates lookups or transitions, then checks the generated behavior against the original.
3. **Build the customer package.** The bundler substitutes the generated modules and checks for undeclared private imports and forbidden markers. You can restrict exports and features per customer.
4. **Sign and verify.** Ed25519 signs the file inventory. Verify it in a trusted deployment step before running the result. Guarded loaders also verify the release on import.

**Where it fits** · Rate cards, device calibration, bounded decision rules and event-driven workflows. Choose this approach when customers may learn *every answer* but should never receive the original implementation.

**Where it stops** · Large or unbounded inputs, arbitrary async code, external calls and secrets needed at runtime. Without `--policy`, reachable application logic stays in the bundle. A host owner can inspect, copy or modify anything delivered to them.

## Pick a delivery format

| Deployment | Command or option | What ships |
| --- | --- | --- |
| Verified finite function | `build --policy policy.json --outcomes-only` | Lookup built from public results |
| Node library | `build --mode portable` | Minified CommonJS |
| Node ES module | `build --mode portable --format esm` | Minified ESM |
| Browser library | `build --mode portable --platform browser` | ES2022 module |
| Pinned Node backend with live checks | `build FILE` (default) | V8 cache and a loader that monitors the release |
| Staged backend | `build DIR` | Signed CommonJS modules and a live guard |
| Startup checksum only | `build FILE --no-guard` | V8 cache and a loader |
| Existing framework build | `seal` | Original files and signed inventory |

Prefer portable output when you cannot pin the target. V8 caches are inspectable and sensitive to Node, CPU and runtime flags. `seal` preserves the contents of a framework build. [See the integration guide](docs/guide.md) for deployment flags, limitations and the TypeScript API.

## Go further with Rust

Four optional editions add controls for specific deployment needs. Rust runs on the build host. The customer needs no Rust installation or special hardware.

| Edition | Use it when you want to… | Example |
| --- | --- | --- |
| **A** | Turn internal classifications into fewer approved public results | [Sensor policy](examples/sensor/A.json) |
| **B** | Select customer-specific exports and feature flags | [Freight policy](examples/freight/B.json) |
| **C** | Check whether public response fields reveal labeled cases | [Freight policy](examples/freight/C.json) |
| **D** | Combine all three checks | [Sensor policy](examples/sensor/D.json) |

[Explore the policy format and limits](POLICY.md) · [Build a customer archive in CI](ci/README.md)

## Adaptive builds and live integrity checks

The [integrated optimizer](docs/backend.md) can compare selected JavaScript and native implementations on your own inputs during CI. The [offline guard](docs/guard.md) signs a CommonJS release, instruments each application module and monitors packaged files while the backend runs. A mismatch stops guarded processes. An unmodified copy still runs, and an administrator who controls execution can remove local checks.

## Measure it yourself

Run `npm run bench:bytecode` in a source checkout to compare startup, throughput and latency across three builds of the same checkout API. The [raw measurements](playground/example/benchmark.json) include every round.

With Rust, a linker and tar installed, run `npm run quick` from the checkout. It builds eight signed packages and compares each one with a reference across **122,880 TypeScript sensor inputs** or **147,456 JavaScript freight inputs**. It reports warmed call times, package sizes and build durations. Your workload determines the speed.

Run `npm test`, `npm run test:rust` and `npm run test:package` for regression, compiler and clean-install checks. [See the test setup](docs/guide.md#testing).

## Contribute

[Read the contribution guide](https://github.com/spartand0/OBV-Spar/blob/main/CONTRIBUTING.md) for a first project and test instructions.

Have a rule that is tricky to express as a finite contract? [Open an issue](https://github.com/spartand0/OBV-Spar/issues/new/choose) with a small synthetic example and the result you expect. Please keep customer code, signing keys and private reports out of public issues.

## License

The compiler uses [AGPL-3.0-only](LICENSE). The [additional permission](ADDITIONAL-PERMISSION.md) lets you keep applications closed source when using the covered generated runtime, model helper and starter templates. Third-party dependencies retain their own licenses.
