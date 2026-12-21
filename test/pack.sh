#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
root=$PWD
sandbox=$(mktemp -d)
trap 'node -e "require(\"node:fs\").rmSync(process.argv[1],{recursive:true,force:true})" "$sandbox"' EXIT
archive=$(npm pack --silent --pack-destination "$sandbox")
cd "$sandbox"
tar -tzf "$archive" | grep -Ev '^package/(src/[^/]+|rust/[^/]+|rust/backend/[^/]+|examples/.+|ci/release.sh|ci/README.md|POLICY.md|README.md|package.json|ADDITIONAL-PERMISSION.md|docs/[^/]+|LICENSE)$' && exit 1
if [ "${OBV_PACK_ONLINE:-0}" = 1 ]; then
  npm install --no-audit --no-fund "./$archive"
else
  npm install --offline --no-audit --no-fund "./$archive"
fi
cli=./node_modules/.bin/obv-spar
"$cli" --version
"$cli" doctor
"$cli" demo
node node_modules/obv-spar/examples/counterfactual/demo.cjs
"$cli" init starter
"$cli" keygen keys
mkdir app
printf '%s\n' "console.log(require('./lib'))" >app/main.js
printf '%s\n' "module.exports = 'guarded'" >app/lib.js
"$cli" guard app --entry main.js --out guarded --key keys/signing.pem >guard.json
"$cli" verify-guard guarded --public-key keys/verify.pem --pin "$(node -p "require('./guard.json').pin")"
test "$(node guarded/guard.cjs main.js)" = guarded
printf '\n' >>guarded/app/lib.js
status=0
node guarded/app/main.js || status=$?
test "$status" = 78
test -s node_modules/obv-spar/rust/backend.wasm
test ! -d node_modules/obv-spar/x
"$cli" build app --entry main.js --out project --key keys/signing.pem > project.json
"$cli" verify project --guard --public-key keys/verify.pem
test "$("$cli" run project --public-key keys/verify.pem)" = guarded
node -e 'const a=require("node:assert/strict"), m=require("./project/manifest.json"); a.equal(m.version,require("./node_modules/obv-spar/package.json").version);a.equal(m.compiler,"X");a.equal(require("./project.json").report.edges,1)'
"$cli" build app/main.js --out monitored --key keys/signing.pem >/dev/null
"$cli" verify monitored --guard --public-key keys/verify.pem
test "$("$cli" run monitored --guard --public-key keys/verify.pem)" = guarded
"$cli" build app/main.js --no-guard --out startup --key keys/signing.pem >/dev/null
node -e 'require("node:assert/strict").equal(require("./startup/manifest.json").integrity,undefined)'
"$cli" build starter/index.ts --policy starter/policy.json --mode portable --key keys/signing.pem --out starter-client > starter.json
"$cli" verify starter-client --public-key keys/verify.pem
node -e 'require("node:assert/strict").deepEqual(require("./starter-client").quote(6),{cents:150})'
"$cli" build starter/vendor/fees.ts --policy starter/policy.json --outcomes-only --key keys/signing.pem --out outcomes-client > outcomes.json
"$cli" verify outcomes-client --outcomes-only --public-key keys/verify.pem
node -e 'const assert=require("node:assert/strict"); assert.equal(require("./outcomes-client").fee(6),150); assert.equal(require("./outcomes-client/manifest.json").outcomesOnly,true)'
test -f node_modules/obv-spar/ADDITIONAL-PERMISSION.md
test -f node_modules/obv-spar/LICENSE
"$cli" build "$root/examples/signal.ts" --out release --key keys/signing.pem --expose energy >/dev/null
"$cli" verify release --public-key keys/verify.pem
node --no-lazy --no-flush-bytecode -e 'require("node:assert/strict").equal(require("./release").energy([3,4],2),50)'
"$cli" build "$root/examples/signal.ts" --mode portable --platform browser --out site --key keys/signing.pem >/dev/null
"$cli" seal site --out signed-site --key keys/signing.pem
"$cli" verify signed-site --public-key keys/verify.pem
cp -R node_modules/obv-spar/examples/device .
OBV_TARGET=$(node -p "[process.platform,process.arch,process.versions.node].join('-')")
export OBV_TARGET OBV_POLICY=device/policy.json OBV_ENTRY=device/client.ts OBV_CUSTOMER=demo
export OBV_VERIFY_FILE=keys/verify.pem OBV_SIGNING_FILE=keys/signing.pem OBV_OUT=delivery.tgz
sh node_modules/obv-spar/ci/release.sh >receipt.json
mkdir client
tar -xzf delivery.tgz -C client
"$cli" verify client --public-key keys/verify.pem --pin "$(node -p "require('./receipt.json').pin")" --customer demo
cp -R node_modules/obv-spar/examples/counterfactual .
for edition in A B C D; do
  "$cli" build counterfactual/vendor/calibration.ts --policy counterfactual/policy.json --outcomes-only --edition "$edition" --key keys/signing.pem --out "bands-$edition" > "bands-$edition.json"
  "$cli" verify "bands-$edition" --outcomes-only --public-key keys/verify.pem
  node - "$edition" <<'NODE'
const assert = require('node:assert/strict')
const dir = './bands-' + process.argv[2]
const api = require(dir + "/index.cjs")
assert.deepEqual(Object.keys(api), ['band'])
assert.equal(require(dir + '.json').assessment.counterfactuals[0].publicValues, 4)
for (let i = 0; i < 16; i++) assert.equal(api.band(i), ['idle','normal','warm','hot'][i >> 2])
const fs = require('node:fs')
for (const name of fs.readdirSync(dir))
  assert.doesNotMatch(fs.readFileSync(dir + '/' + name, 'utf8'), /mirrored|shifted|calibration|counterfactuals/)
NODE
  OBV_ENTRY=device/workflow.ts OBV_EDITION="$edition" OBV_WORKFLOW=measure OBV_OUT="$edition.tgz" sh node_modules/obv-spar/ci/release.sh >"$edition.json"
  mkdir "$edition"
  tar -xzf "$edition.tgz" -C "$edition"
  "$cli" verify "$edition" --public-key keys/verify.pem --pin "$(node -p "require('./$edition.json').pin")" --customer demo
done
mv node_modules vendor-dependencies
mv device vendor-project
node --no-lazy --no-flush-bytecode --no-addons -e 'require("node:assert/strict").equal(require("./client").adjust(128,"compact"),80)'
node --no-lazy --no-flush-bytecode -e 'for (const edition of "ABCD") require("node:assert/strict").equal(require("./"+edition+"/index.cjs").measure(128,"compact"),80)'
echo 'Clean install, CI packaging and client-only launch passed'
