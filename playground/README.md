# Obv-Spar browser playground

[Try the pricing rule](https://spartand0.github.io/OBV-Spar/) · [Advanced editor](https://spartand0.github.io/OBV-Spar/editor.html) · [Try a Node module](https://spartand0.github.io/OBV-Spar/editor.html#node)

A customer needs offline prices for teams of 1 to 20 people. The example charges $12 per seat and gives every fifth seat away free. Tap **8** on the calculator for an $84 quote. The orange key replays the receipt. The slider controls the same seat count. Move from four to five seats and the total stays at $48. Edit the rate to rebuild automatically. **View JS** opens the actual module and lets you download it. The client can read every price.

Pause the animation with the round button next to the calculator. The page honors reduced motion. You can also tab to the keypad, move between keys with the arrow keys and select one with Enter.

The simple playground expects a synchronous function named `quote` that takes one integer from 1 through 20 and returns a number. Each edit replaces the previous result once the compiler verifies the new module. Use the advanced editor for other contracts.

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

With Google Chrome available, `npm --prefix playground test` starts a temporary web server and checks the browser, including offline reload and a ZIP verified with the CLI. Set `PLAY_URL` to test a deployed site. The Pages workflow publishes only `playground/dist` from main after passing browser tests.

## In the advanced editor

- Edit one named export in JavaScript or TypeScript. Upload sibling modules together and select an entry. Only the explicitly selected local files are available. Package imports stay external.
- Use the base evaluator or choose a Rust edition. Compile deterministic functions over a finite domain or try an event machine. Replays cover the declared domain. The program can still be copied and its behavior observed.
- Try **Sensor readings** for projection and labeled disclosure checks, or **Customer discount** for a statically selected feature. The web policy is scoped to one export. The CLI supports complete multi-module policies and customer maps.
- Compare warmed function calls using QuickJS. Recheck performance on your production runtime. Startup, build and signing costs are excluded.
- Download a portable module or signed client ZIP. When Web Crypto supports Ed25519, a temporary key pair lives in memory for that tab. The private key cannot be exported. The demo public key is included for convenience. Use a separately trusted verification key and the CLI for real releases.
- **Outcomes only** is the default for finite functions. In Policy, approve any text outputs under Public strings. Build failures leave downloads disabled. Selecting Byte map lets you inspect the source and client module.
- Node dependencies stop a finite build. Choose Node bundle explicitly to produce a visible, build-only module. This mode preserves external imports and implementation logic. Test the output on Node with all required files and dependencies. Process creation, native bytecode generation, production signing and directory sealing remain CLI tasks.

For the demo ZIP, extract into an empty folder and use `obv-spar verify client --public-key verify.pem`. The [compiler license](../LICENSE) and [application permission](../ADDITIONAL-PERMISSION.md) apply. Third-party notices ship as `licenses.txt`.
