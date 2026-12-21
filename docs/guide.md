# Integrate Obv-Spar

All shell examples use the repository root with dependencies installed and fresh output paths. Use Node 22 or 24. Install dependencies with `npm ci` or, with a populated cache, `npm ci --offline --no-audit --no-fund`. Run `npm run doctor` to check the build host. You can replace `node src/cli.cjs` with `npx obv-spar` in a project that has the compiler installed locally.

## Target a Node runtime

When working from source, [build the compiler](backend.md#build-the-compiler-from-source) first. The following example uses the default guarded bytecode mode. It bundles ordinary application code and signs it. To keep a selected implementation off the client machine, add a [policy](../POLICY.md).

```sh
node src/cli.cjs keygen keys
node src/cli.cjs build examples/signal.ts --expose energy --out dist/signal --key keys/signing.pem
node src/cli.cjs verify dist/signal --public-key keys/verify.pem
node --no-lazy --no-flush-bytecode -p 'require("./dist/signal").energy([3,4],2)'
```

The result should be 50. Never commit the private key. Keep the verification key in a trusted location independent of the package.

The cache depends on Node, V8, flags, OS, architecture and CPU features. Rebuild and test on each target after runtime changes. A cache rejection stops execution. Use `--mode portable` for a portable library, a custom loader, a test runner or a runtime you cannot pin. Both V8 caches and minified JS can be inspected. For a Node command-line program use `obv-spar run DIR --public-key FILE -- [arguments]`.

Node bytecode and [staged backend](backend.md) builds use continuous checks by default. Pass `--guard` to verification to require them. Bytecode builds can opt out with `--no-guard`. The loader starts a filesystem watch and a background inventory check. Detection terminates the hosting process with status 78. See [guarded deployments](guard.md).

## Build with a Rust edition

Start with the device example and the keys above. Editions A through D need rustc (tested with 1.89) and a system linker on PATH. The optional edition pass uses rustc directly. The application runs without a Rust toolchain.

```sh
node src/cli.cjs build examples/device/workflow.ts --mode portable --edition D --expose measure --policy examples/device/policy.json --customer demo --key keys/signing.pem --out dist/device > receipt.json
node src/cli.cjs verify dist/device --public-key keys/verify.pem --customer demo
node -p 'require("./dist/device").measure(128,"compact")'
```

The result should be 80. B and D need a named ESM export selected using `--expose` or the policy's customer map. Running disclosure checks requires a Node target. The build JSON can include a private assessment. Keep it under vendor control. To reject a release based on the assessment, provide an [onAssessment callback](../POLICY.md#disclosure-checks-in-c-and-d). To package a signed bytecode archive, see the [CI guide](../ci/README.md).

## Reduce what ships

- Use repeated `--expose name` options for an ESM entry to select public exports before bundling. CommonJS inputs can use a separate ESM facade. Unused exports can still have side effects.
- Define boolean build flags with `--features examples/standard.json` and read them as `OBV_FEATURES.PREMIUM`. The example is examples/quote.js.
- Repeat `--exclude path/to/private.ts` to reject a bundle when esbuild attributes emitted code to a forbidden file. Review side effects and licenses separately. This check cannot detect equivalent data copied into another module.
- Use `--keep-names` when code relies on class or function names. This exposes additional names. Test reflection, decorators and framework conventions in the application.
- Opt in to information elimination. `--strip` removes `debugger` statements. `--drop-console` removes `console.*` calls and the strings they carry. Avoid this option for code whose output is console logging. `--mangle-props REGEX` renames every property whose name matches the pattern. You can adopt a private naming convention such as a trailing underscore and pass `--mangle-props '_$'`. Names outside the convention, including your public API and serialized object keys, are preserved. `--strip-legal` drops extracted legal comments instead of writing NOTICE.txt, so review and satisfy license obligations separately. The applied settings are recorded in the signed manifest under `elimination`. None of these run unless requested, and each is application-specific, so test the release.
- The single-entry build supports JS, TS, JSX and TSX using esbuild. It transpiles types without type checking. Run your project's type checker separately. Runtime-resolved imports, native dependencies, emitted CSS, extra assets and arbitrary plugin pipelines are outside this bundler's supported subset. Use a framework's production build for those projects.

## Framework integration

For a site whose production build writes public files to build/, disable source maps in that build, then run the following.

```sh
node src/cli.cjs seal build --key keys/signing.pem --out dist/site
node src/cli.cjs verify dist/site --public-key keys/verify.pem
```

Serve only dist/site/app after verification. The inventory covers relative file names and bytes. Empty directories and permissions are outside the signature. Symlinks, special files, .git, common key files, .env files, .map files, common map references and PEM private key markers are rejected. Review the entire tree for secrets. The seal command leaves every chunk readable and does no compilation.

## Optional Node comparison gate

```sh
node src/cli.cjs build examples/signal.ts --key keys/signing.pem --out dist/checked \
  --baseline examples/reference.cjs --fixtures examples/cases.json --export energy --max-overhead 5
```

The fixture file is a nonempty JSON array of argument lists. Use a trusted runnable JS baseline. The gate executes both modules in a shared child process with normal local permissions and a 60-second timeout. Only opt in for trusted code. Use synchronous deterministic functions with plain values, no input mutation and no external side effects. The gate compares return values and thrown errors by name and message. It checks the supplied cases only. It has no coverage of asynchronous effects, browser performance or API equivalence outside the selected function.

The default limit when gating is 5 percent above baseline. After calibration and four warmups, the gate compares medians of 21 alternating batch samples per function, including call harness overhead. It rejects mismatches and excessive slowdown before final signing and publication. Without a baseline and fixtures there is no timing check. Choose realistic workloads and rerun on quiet hardware.

## Programmatic API

```js
const { build, verify } = require('obv-spar')
const fs = require('node:fs')
async function release() {
  await build({
    entry: './src/index.ts',
    out: './dist/library',
    mode: 'portable',
    format: 'esm',
    expose: ['render'],
    privateKey: fs.readFileSync('./keys/signing.pem')
  })
  return verify('./dist/library', fs.readFileSync('./keys/verify.pem'))
}
```

See the [TypeScript declarations](../src/index.d.cts) for all options.

## Security boundaries

Separate the build system from the recipient. Keep secrets, source maps, sensitive fixtures and private keys outside distributable content. The compiler can remove unused code, but retained strings, logic and API results can still disclose information. Anyone controlling the host can inspect execution, copy responses or change the verifier. Ed25519 signatures authenticate a snapshot to a verifier with a trusted public key. They cannot prevent changes after verification. Only guarded loaders verify signatures on direct import. Use a trusted deployment step and immutable deployment permissions wherever possible.

## Testing

Use the checkout for these commands. The full suite needs Node 22 or 24, Rust with Cargo and a linker, a POSIX shell and tar. Only run builds, benchmarks and policy modules you trust. The examples use synthetic data.

```sh
npm run demo
npm test
npm run test:rust
npm run test:package
npm run quick
```

The package test installs a freshly packed archive offline with cached dependencies. If a cache is unavailable, use `OBV_PACK_ONLINE=1 npm run test:package` to allow dependency downloads. It checks a starter, a browser build, a signed directory and extracted client archives in all four editions.

The quick benchmark reports the median of nine warmed batches of 16,384 calls. Input generation, module loading, compilation and signature verification are outside the call measurement. Run on quiet hardware. For more benchmarks use `npm run bench` and `npm run bench:policy`. Timing results do not establish how difficult an algorithm is to reconstruct.

The browser-target tests import ES modules with Node. Run your own browser, framework, DOM and deployment tests as well. Use the target Node process and flags for bytecode smoke tests.
