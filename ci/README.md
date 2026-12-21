# CI delivery

Run this workflow on a trusted release runner. It produces a Node bytecode archive. The vendor retains Obv-Spar, the policy, source, key material, build logs, tests and compiler dependencies. The client needs a compatible Node runtime, the archive and a trusted way to check its digest.

## Runner setup

1. Pick the deployment target using `node -p "[process.platform,process.arch,process.versions.node].join('-')"` in the target runtime image. Pin that value in CI. Build on the same platform and CPU architecture with the same Node version, compatible CPU features and V8 settings. A Linux runner cannot manufacture a macOS cache by changing the target string. Use a job per target. CI needs a POSIX shell and GNU tar or bsdtar with hard-link support on the output filesystem.
2. Generate an Ed25519 key pair once in a secure vendor environment with `node src/cli.cjs keygen /secure/path/new-keys`. Store the signing key in the CI secret store as a protected file and pin the expected verification key independently. Never commit either a production signing key or its contents. Use trusted branches. Vendor modules and optional benchmarks execute local code with builder privileges. Run dependency installation and untrusted PR tests separately from protected release jobs.
3. Install dependencies from the locked project on the build side. To run the included demo, [prepare the compiler](../docs/backend.md#build-the-compiler-from-source) and use the following job step. The target below is illustrative. Configure OBV_SIGNING_FILE and OBV_VERIFY_FILE in your CI environment.

```sh
set -eu
export OBV_ENTRY=examples/device/client.ts
export OBV_POLICY=examples/device/policy.json
export OBV_CUSTOMER=demo
export OBV_TARGET=linux-x64-24.13.0
export OBV_OUT=artifacts/demo-linux-x64.tgz
sh ci/release.sh > delivery-receipt.json
```

When installed from the vendor tarball, invoke `sh node_modules/obv-spar/ci/release.sh` from the consuming project. Use a new archive destination for each run. Only collect the exact OBV_OUT path on success. The job uses a private temporary directory, passes the mounted key through stdin, verifies the expected public key, customer and signed manifest digest, creates an archive from an explicit file list, then extracts and verifies it again. A required legal notice is included if emitted by the bundler. The archive omits the policy and private signing key. It has no automatic fallback to portable source.

The default is a [guarded V8 backend](../docs/guard.md). The loader includes the public key and monitors its release directory while the process runs. A mismatch exits the entire process with status 78. Set `OBV_GUARD=0` only for startup checks without monitoring. Add `--guard` to your independent verification command to reject packages built without this option.

To use a Rust edition, set OBV_EDITION to A, B, C or D and set OBV_POLICY to the project's JSON policy. Provision rustc and a target linker in the job before building. For B or D, select public ESM exports in the policy customers map or set OBV_WORKFLOW to a public batch function. The shell script discards the private build report. Use the programmatic onAssessment callback if findings should block delivery. For the device example use OBV_ENTRY=examples/device/workflow.ts and OBV_WORKFLOW=measure. The CLI accepts several --expose arguments. No native addons are required. Only the signed runtime inventory belongs on that server.

When OBV_EDITION is unset, OBV_POLICY is optional. Omit it for ordinary JS/TS bundling and V8 caching. No vendor code is replaced without a policy. For a performance gate set OBV_BASELINE, OBV_FIXTURES, OBV_EXPORT and optionally OBV_MAX_OVERHEAD. The reference and fixture files remain on the build side. The script rejects an incomplete gate configuration.

## Receiving the release

Retain delivery-receipt.json in the trusted release system. Communicate the expected archive SHA-256 through an authenticated channel separate from the untrusted archive. Verify before extracting into an empty directory. On a Linux host with sha256sum, for example, set EXPECTED_SHA256 to the digest from that trusted channel and use the following.

```sh
set -eu
printf '%s  %s\n' "$EXPECTED_SHA256" demo-linux-x64.tgz | sha256sum -c -
mkdir client
tar -xzf demo-linux-x64.tgz -C client
node --no-lazy --no-flush-bytecode -e 'const api=require("./client");console.log(api.adjust(128,"compact"))'
```

The demo prints 80. An application with a CLI entry can instead run `node --no-lazy --no-flush-bytecode client/index.cjs`. The loader checks V8 compatibility and a cache checksum. External signature and pin checks happen in the trusted deployment workflow. To recheck an unpacked release from an independent copy of the compiler, use `obv-spar verify DIR --public-key verify.pem --customer demo --pin EXPECTED_MANIFEST_DIGEST`. The pin is the SHA-256 of manifest.json and differs from the archive digest. A new release normally changes it.

## Limits

This workflow protects the handoff against accidental wrong-client builds, unsigned edits and substitution when the trusted digest is enforced. Root can replace the executable, verifier or runtime after handoff. The runtime needs no signing key or online activation. A client can read delivered constants, copy the package and reproduce observable behavior. Run smoke tests in a representative deployment before publishing. Never ship a secret whose confidentiality depends on the client leaving the runtime unchanged.
