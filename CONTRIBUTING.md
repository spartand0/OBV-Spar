# Contributing to Obv-Spar

Fork the repository and create a branch in your fork. Open a pull request against `spartand0/OBV-Spar:main` and fill in the [pull request template](.github/pull_request_template.md). Only @spartand0 can push directly, merge changes or publish tags in the upstream repository.

Start by running `npm ci` and `npm run demo` with Node 22 or 24. The [integration guide](docs/guide.md#testing) covers the Rust toolchain and full test suite.

## A useful first contribution

Pick a small, deterministic rule from a project you know. Replace private data with invented values. Put the rule, policy and a public entry in a self-contained folder under `examples/`. Include at least one boundary and one rejected input, and show how a caller should handle them. Tests live in `test/*.test.cjs`.

## Pull requests

Complete both sections of the template and tick each box. The contribution check reads the description again when you edit it. The compiler tests run on Node 22 and 24. Resolve review comments so @spartand0 can review the results and merge your changes. New commits dismiss previous approvals.

- Explain the user-visible change and how to reproduce the previous behavior.
- Add a test for a regression or a new public option. Update CLI help and declarations when the API changes.
- For speed claims, show the source baseline, target, input set and timing method. For source protection claims, say exactly what the recipient gets and what they can infer.
- Keep keys, customer code, proprietary data, signed customer packages and build reports out of the repository.

Please submit only work you have the right to contribute under the project's [license](LICENSE) and [application permission](ADDITIONAL-PERMISSION.md).
