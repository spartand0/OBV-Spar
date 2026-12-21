#!/bin/sh
# Run in a trusted build job. Only publish the single .tgz at OBV_OUT.
set -eu
umask 077
: "${OBV_ENTRY:?Set OBV_ENTRY to the Node application or library entry}"
: "${OBV_CUSTOMER:?Set OBV_CUSTOMER to the intended client ID}"
: "${OBV_TARGET:?Set OBV_TARGET to platform-arch-nodeVersion, e.g. linux-x64-24.13.0}"
: "${OBV_VERIFY_FILE:?Set OBV_VERIFY_FILE to a trusted Ed25519 public key file}"
: "${OBV_OUT:?Set OBV_OUT to a new archive path outside the source tree}"
: "${OBV_SIGNING_FILE:?Mount the signing key as a protected CI file}"
here=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cli=$here/src/cli.cjs
actual=$(node -p "[process.platform,process.arch,process.versions.node].join('-')")
if [ "$actual" != "$OBV_TARGET" ]; then
  echo "Wrong CI target. Expected $OBV_TARGET but found $actual" >&2
  exit 1
fi
work=$(mktemp -d)
trap 'node -e "require(\"node:fs\").rmSync(process.argv[1],{recursive:true,force:true})" "$work"' EXIT
set -- build "$OBV_ENTRY" --key - --mode bytecode --out "$work/release" --customer "$OBV_CUSTOMER"
case "${OBV_GUARD:-1}" in
  1) ;;
  0) set -- "$@" --no-guard ;;
  *) echo "OBV_GUARD must be 0 or 1" >&2; exit 1 ;;
esac
if [ -n "${OBV_EDITION:-}" ]; then set -- "$@" --edition "$OBV_EDITION"; fi
if [ -n "${OBV_WORKFLOW:-}" ]; then set -- "$@" --expose "$OBV_WORKFLOW"; fi
if [ -n "${OBV_POLICY:-}" ]; then set -- "$@" --policy "$OBV_POLICY"; fi
if [ -n "${OBV_BASELINE:-}${OBV_FIXTURES:-}${OBV_EXPORT:-}${OBV_MAX_OVERHEAD:-}" ]; then
  set -- "$@" --baseline "${OBV_BASELINE:?Missing reference}" --fixtures "${OBV_FIXTURES:?Missing fixtures}" --export "${OBV_EXPORT:-default}" --max-overhead "${OBV_MAX_OVERHEAD:-5}"
fi
# Do not pass the signing file path to workers in the environment or argv.
key=$OBV_SIGNING_FILE
unset OBV_SIGNING_FILE
node "$cli" "$@" < "$key" > "$work/build.json"
pin=$(node -p "require(process.argv[1]).pin" "$work/build.json")
node "$cli" archive "$work/release" --public-key "$OBV_VERIFY_FILE" --customer "$OBV_CUSTOMER" --target "$OBV_TARGET" --pin "$pin" --out "$OBV_OUT"
