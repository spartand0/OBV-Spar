'use strict'
// Permanent regression suite for the larger, stateful, multi-module example
// application in examples/app. It exercises, with no application-specific
// compiler configuration:
//   - application-independent compilation (one build path, many modules),
//   - cross-mode functional equivalence (portable and bytecode agree),
//   - stateful behaviour preserved across a replayed operation program,
//   - opt-in information elimination (mangle-props, drop-console),
//   - the comparison gate operating on the compiled multi-module release.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { build, verify, keygen, flags } = require('..')

const app = path.resolve(__dirname, '../examples/app/index.ts')
// A deterministic program that opens accounts and moves money. Each transfer
// posts twice, so the final entry count is 4 for the two posts and one transfer.
const PROGRAM = [
  ['open', 'alice'],
  ['open', 'bob'],
  ['post', 'alice', 100000],
  ['transfer', 'alice', 'bob', 40000],
  ['post', 'bob', 5000],
]
const EXPECTED = { balances: { alice: 60000, bob: 45000 }, entries: 4 }

function sample(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'obv-regress-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const p = (name) => path.join(root, name)
  const put = (name, text) => (fs.writeFileSync(p(name), text), p(name))
  keygen(p('keys'))
  const privateKey = fs.readFileSync(p('keys/signing.pem'))
  const pub = fs.readFileSync(p('keys/verify.pem'))
  return { p, put, privateKey, pub }
}

// Run a snippet of CJS driver code against a built release directory, under the
// bytecode runtime flags when required. The driver receives the dir as argv[1].
function driveRelease(dir, mode, driver) {
  const r = spawnSync(
    process.execPath,
    [...(mode === 'bytecode' ? flags : []), '-e', driver, dir],
    { encoding: 'utf8', timeout: 20000 },
  )
  assert.equal(r.status, 0, r.stderr)
  return r.stdout.trim()
}

test('multi-module app compiles application-independently and agrees across modes', async (t) => {
  const { p, privateKey, pub } = sample(t)
  const outputs = {}
  for (const mode of ['portable', 'bytecode']) {
    const out = p(mode)
    const meta = await build({ entry: app, out, privateKey, mode })
    assert.deepEqual(verify(out, pub), meta)
    const driver =
      'const {run}=require(process.argv[1]);' +
      'process.stdout.write(JSON.stringify(run(' +
      JSON.stringify(PROGRAM) +
      ')))'
    outputs[mode] = JSON.parse(driveRelease(out, mode, driver))
  }
  assert.deepEqual(outputs.portable, EXPECTED)
  assert.deepEqual(outputs.bytecode, EXPECTED)
  assert.deepEqual(outputs.portable, outputs.bytecode)
})

test('stateful ledger accumulates across calls within one loaded release', async (t) => {
  const { p, privateKey } = sample(t)
  const out = p('stateful')
  await build({ entry: app, out, privateKey, mode: 'bytecode' })
  // One ledger instance, several calls: state must persist between them.
  const driver = `
    const {createLedger}=require(process.argv[1])
    const l=createLedger()
    l.open('x'); l.post('x',700); l.post('x',-200)
    process.stdout.write(JSON.stringify([l.balance('x'), l.statement().entries]))`
  assert.deepEqual(JSON.parse(driveRelease(out, 'bytecode', driver)), [500, 2])
})

test('mangle-props eliminates internal names while preserving the public surface', async (t) => {
  const { p, privateKey } = sample(t)
  const plain = p('plain')
  const stripped = p('stripped')
  await build({ entry: app, out: plain, privateKey, mode: 'portable' })
  const meta = await build({
    entry: app,
    out: stripped,
    privateKey,
    mode: 'portable',
    strip: { mangleProps: '_$' },
  })
  assert.equal(meta.elimination.mangleProps, '_$')
  const before = fs.readFileSync(path.join(plain, 'index.cjs'), 'utf8')
  const after = fs.readFileSync(path.join(stripped, 'index.cjs'), 'utf8')
  // The internal convention names are present untouched, then eliminated.
  assert.match(before, /minBalance_/)
  assert.doesNotMatch(after, /minBalance_|max_/)
  // Public names that drive the JSON contract survive.
  assert.match(after, /balances/)
  assert.match(after, /entries/)
  // Behaviour is unchanged by the renaming.
  const driver =
    'const {run}=require(process.argv[1]);process.stdout.write(JSON.stringify(run(' +
    JSON.stringify(PROGRAM) +
    ')))'
  assert.deepEqual(JSON.parse(driveRelease(stripped, 'portable', driver)), EXPECTED)
})

test('mangle-props also removes internal names from the bytecode payload', async (t) => {
  const { p, privateKey } = sample(t)
  const out = p('bc-mangled')
  await build({
    entry: app,
    out,
    privateKey,
    mode: 'bytecode',
    strip: { mangleProps: '_$' },
  })
  const payload = fs.readFileSync(path.join(out, 'module.v8'))
  assert(!payload.includes('minBalance_'))
})

test('drop-console removes logging and its strings without changing results', async (t) => {
  const { p, put, privateKey } = sample(t)
  const entry = put(
    'logging.ts',
    'export function twice(x:number){if(x<0)console.log("DEBUG_MARKER_7718",x);return x*2}',
  )
  const kept = p('kept')
  const dropped = p('dropped')
  await build({ entry, out: kept, privateKey, mode: 'portable' })
  const meta = await build({
    entry,
    out: dropped,
    privateKey,
    mode: 'portable',
    strip: { console: true },
  })
  assert.equal(meta.elimination.dropConsole, true)
  assert.match(fs.readFileSync(path.join(kept, 'index.cjs'), 'utf8'), /DEBUG_MARKER_7718/)
  assert.doesNotMatch(
    fs.readFileSync(path.join(dropped, 'index.cjs'), 'utf8'),
    /DEBUG_MARKER_7718|console/,
  )
  const driver =
    'const {twice}=require(process.argv[1]);process.stdout.write(JSON.stringify([twice(3),twice(-1)]))'
  assert.deepEqual(JSON.parse(driveRelease(dropped, 'portable', driver)), [6, -2])
})

test('comparison gate runs on the compiled multi-module release', async (t) => {
  const { p, put, privateKey, pub } = sample(t)
  const baseline = put(
    'ref.cjs',
    'exports.netPosition=(d,r)=>{let a=0;for(let i=0;i<d.length;i++)a+=Math.round(d[i]*r);return Math.round((a/100)*100)}',
  )
  const fixtures = put('cases.json', JSON.stringify([[[100, 200, 300], 1.5], [[], 2], [[-50, 50], 0.25]]))
  const out = p('gated')
  const meta = await build({
    entry: app,
    out,
    privateKey,
    mode: 'portable',
    gate: { baseline, fixtures, exportName: 'netPosition', maxOverhead: 1e6 },
  })
  assert.equal(meta.measurement.fixtures, 3)
  assert.deepEqual(verify(out, pub), meta)
  // A baseline that disagrees is rejected before any release is written.
  await assert.rejects(
    build({
      entry: app,
      out: p('bad'),
      privateKey,
      mode: 'portable',
      gate: {
        baseline: put('wrong.cjs', 'exports.netPosition=()=>-1'),
        fixtures,
        exportName: 'netPosition',
        maxOverhead: 1e6,
      },
    }),
    /Behavior mismatch/,
  )
  assert(!fs.existsSync(p('bad')))
})
