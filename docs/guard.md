# Guard a Node release offline

## Guard a V8 binary

From a source checkout, install dependencies with `npm ci` and use Node 22 or 24 on the target platform. The following builds the same API shown in the playground.

```sh
node src/cli.cjs keygen keys
node src/cli.cjs build playground/example/src/server.ts --out release --key keys/signing.pem
node src/cli.cjs verify release --guard --public-key keys/verify.pem
node --no-lazy --no-flush-bytecode release/index.cjs
```

Open the URL printed by the server. The expected result is `{"percent":20}`. Build separately for every target runtime. Keep the signing key and any verification material you trust outside the release.

The standard Node build emits `module.v8` and a CommonJS loader. The default build embeds the offline monitor and public key in `index.cjs`. The loader checks the signed inventory at startup, watches its directory and starts a worker that rechecks the entire package every second. It covers the cache, loader, package metadata, manifest, signature and optional third-party notice. A mismatch or monitor failure exits the process with status 78, including when another application imports the package. Keep writes and logs outside the release.

To opt out for a file build, use `--no-guard` or `guard: false`. This keeps only the startup checksum. The default signed manifest records `"integrity": "continuous"`. Pass `--guard` to the standard `verify` or `run` command to require this declaration. This option also accepts [guarded project builds](backend.md) and rejects startup-only bytecode, portable builds and outcomes-only libraries. A trusted external key and release pin still matter. Code running under an administrator's control can be replaced. A temporary change restored before observation may go undetected.

## Guard a CommonJS directory

Guard signs a CommonJS application and adds an integrity check to every application JS and CJS module. Use it on a clean build directory. Keep the signing key and build reports on the build machine.

```sh
node src/cli.cjs keygen keys
node src/cli.cjs guard build --out delivery --key keys/signing.pem \
  --entry app.js --entry workers/export.js --dependencies production/node_modules
node src/cli.cjs verify-guard delivery --public-key keys/verify.pem
node delivery/guard.cjs app.js
```

Use the actual paths to your entry points. Omit the worker if there is only one executable. Supply an isolated production dependency directory when the application needs external packages. Without `--dependencies`, packages outside the distribution are outside the checks. Guard copies dependency files verbatim and materializes internal file symlinks. Review their contents, licenses and configuration before packaging. Keep dependency installers and dev dependencies outside this tree. Empty directories in the input application are omitted.

The build returns a manifest pin and a SHA-256 digest of the launcher. Store those with an independently trusted copy of the verification key. To authorize one release in a deployment step, pass its expected digest to `verify-guard` with `--pin`. A key or pin copied from an untrusted installation cannot establish the identity of that installation.

### How the directory guard works

1. The launcher checks the Ed25519 signature and file inventory before invoking a listed entry point. This includes file contents, relative paths, directories, metadata files and the launcher. Ownership and permission bits are outside this check.
2. Any instrumented module imported directly checks its local verifier against the digest embedded at build time. The first one initializes verification for the entire tree. Each module checks itself and a peer, then subscribes to peer changes through one shared recursive filesystem monitor in that process.
3. The monitor also checks files whose modules have never loaded, data assets, native addons and packaged dependencies. A background worker repeats the full inventory after each 15-second interval, or one second for small packages. This catches persistent changes if the filesystem drops events. Detection can be delayed by a busy process or a slow filesystem. A transient write restored before observation can go unnoticed.
4. A mismatch or failure of the monitor terminates that process with status 78. Each separately launched guarded process checks the same release. External services and unrelated processes are untouched. The guard does not erase data, repair files or modify the host.

## Deploy safely

The directory guard needs recursive filesystem watches. The flat V8 release uses a single nonrecursive watch. Test on your deployment OS. Full hashing costs startup time, disk traffic and memory in each process. A large dependency tree can be expensive. The guard adds no application request middleware.

Treat each release directory as immutable. Write uploads, logs, caches and databases elsewhere. Switch complete versions by launching a separate process on a freshly verified directory. Avoid in-place updates. Configure your supervisor to alert on status 78 and avoid restart loops. Immediate shutdown can interrupt work, so provide transaction recovery and idempotent job handling before enabling this in a payment system.

## The one-module case

Suppose someone rebuilds 99 of 100 modules and changes the entry point. If that entry point imports the last intact module, its check still runs. The changed file set fails verification even in a fresh process on a different machine. If no intact checks execute, the remaining files have no way to stop that independent program. An unmodified copy also works offline. Anyone who controls the host can replace executable code or the runtime. Guard provides integrity checks for cooperative deployments. It cannot enforce copy protection or prevent independent implementations.

The [bytecode tests](../test/guard-bytecode.test.cjs) include a missed filesystem notification. The [directory tests](../test/guard.test.cjs) exercise live changes and a fresh 99-module replacement.
