# Obv-Spar browser playground

[Project demo](https://spartand0.github.io/OBV-Spar/) · [Advanced editor](https://spartand0.github.io/OBV-Spar/editor.html) · [Try a Node module](https://spartand0.github.io/OBV-Spar/editor.html#node)

## Compare a project with its release

The homepage pairs a [TypeScript checkout API](example/src) with its signed [guarded V8 package](../docs/guard.md). Download either ZIP and choose **Run locally** for the launch commands. The hex viewer reads the same `module.v8` bytes as the ZIP. Its `index.cjs` loader verifies the release on startup and monitors the directory while the API runs. A mismatch exits the Node process with status 78. The browser test only changes a temporary copy.

The download targets the build host's Node version, platform, CPU architecture and V8 settings. Rebuild for each deployment target. The editor produces portable JavaScript in the browser. See [delivery formats](../README.md#pick-a-delivery-format) for the differences.

The chart uses [measured results](example/benchmark.json) for the checkout API. Run `npm run bench:bytecode` from the repository root to repeat the comparison. It tests bundled JavaScript, plain bytecode and guarded bytecode in rotating order. The larger backend described below the chart used an earlier version of the adaptive backend optimizer.

## Browser editor

The editors run on CodeMirror. A dedicated worker runs esbuild and the same Rust layout compiler as the CLI via WebAssembly. Each source and client module has a separate QuickJS context with time and memory limits. Pasted programs have no host callbacks for DOM, networking, Node APIs or file access. The application uses local dependencies and makes no upload request for your code. Treat the playground as a demo and use synthetic inputs. Inspect any downloads before executing them outside the interpreter.

## Build locally

From the repository root, with Node 22 or 24, npm, Rust and Python 3 installed, run

```sh
rustup target add wasm32-unknown-unknown
npm ci
npm ci --prefix playground
npm --prefix playground run build
python3 -m http.server 4167 --bind 127.0.0.1 --directory playground/dist
```

Open [localhost](http://localhost:4167). The service worker caches public application assets on HTTPS. To exercise offline mode locally, open [the offline preview](http://localhost:4167/?offline). It never stores playground drafts. A plain local preview starts without registering a worker so development changes can appear on reload.

With Google Chrome available, `npm --prefix playground test` starts a temporary web server, compares the displayed bytes with the downloaded binary, verifies the signed package, runs both checkout APIs, changes a byte on disk while the guarded server is running and checks offline reload. Use the same Node runtime for the build and tests. Set `PLAY_URL` to test a deployed site without executing its checkout downloads. The Pages workflow publishes only `playground/dist` from main after passing browser tests.

Each site build [generates a V8 package](example/bytecode.mjs) for its own Node runtime using a temporary in-memory signing key. Only the public key goes into the download. For production, obtain verification material through a trusted channel.

## In the advanced editor

- Edit one named export in JavaScript or TypeScript. Upload sibling modules together and select an entry. Only the explicitly selected local files are available. Package imports stay external.
- Use the base evaluator or choose a Rust edition. Compile deterministic functions over a finite domain or try an event machine. Replays cover the declared domain. The program can still be copied and its behavior observed.
- Try **Sensor readings** for projection and labeled disclosure checks, or **Customer discount** for a statically selected feature. The web policy is scoped to one export. The CLI supports complete multi-module policies and customer maps.
- Compare warmed function calls using QuickJS. Recheck performance on your production runtime. Startup, build and signing costs are excluded.
- Download a portable module or signed client ZIP. When Web Crypto supports Ed25519, a temporary key pair lives in memory for that tab. The private key cannot be exported. The demo public key is included for convenience. Use a separately trusted verification key and the CLI for real releases.
- **Outcomes only** is the default for finite functions. In Policy, approve any text outputs under Public strings. Build failures leave downloads disabled. Selecting Byte map lets you inspect the source and client module.
- Node dependencies stop a finite build. Choose Node bundle explicitly to produce a visible, build-only module. This mode preserves external imports and implementation logic. Test the output on Node with all required files and dependencies. Process creation, native bytecode generation, production signing and directory sealing remain CLI tasks.

For the demo ZIP, extract into an empty folder and use `obv-spar verify client --public-key verify.pem`. The [compiler license](../LICENSE) and [application permission](../ADDITIONAL-PERMISSION.md) apply. Third-party notices ship as `licenses.txt`.
