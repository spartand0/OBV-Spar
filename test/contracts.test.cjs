'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { build, keygen, verify } = require('..')
const { analyze, validate } = require('../src/disclosure.cjs')

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'obv-contract-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const file = (n) => path.join(root, n)
  keygen(file('keys'))
  fs.mkdirSync(file('vendor'))
  fs.writeFileSync(
    file('vendor/v.js'),
    `
 export const raw=x=>['alpha','beta','gamma'][x]
 export const project=v=>v==='gamma'?'stop':'go'
 export const action=x=>project(raw(x))
 export const wrong=()=>false`,
  )
  fs.writeFileSync(
    file('index.js'),
    `
 import {action} from './vendor/v'
 export function check(x){return {value:action(x),premium:OBV_FEATURES.EXTRA}}
 export function details(){return "additional-feature"}`,
  )
  const plan = {
    private: ['vendor'],
    forbid: ['alpha', 'beta', 'gamma'],
    modules: [
      {
        file: 'vendor/v.js',
        functions: { action: [{ min: 0, max: 2 }] },
        projections: { action: { from: 'raw', map: 'project' } },
      },
    ],
    customers: {
      demo: { expose: ['check'], features: { EXTRA: false } },
      pro: { expose: ['check', 'details'], features: { EXTRA: true } },
    },
    disclosure: [
      {
        export: 'check',
        cases: ['alpha', 'beta', 'gamma'].map((secret, i) => ({
          args: [i],
          secret,
        })),
      },
    ],
  }
  function options(extra = {}) {
    fs.writeFileSync(file('policy.json'), JSON.stringify(plan))
    return {
      entry: file('index.js'),
      out: file('client'),
      privateKey: fs.readFileSync(file('keys/signing.pem')),
      customer: 'demo',
      edition: 'D',
      policy: file('policy.json'),
      mode: 'portable',
      ...extra,
    }
  }
  return { plan, options, file }
}
test('customer contract, projection, and vendor-only assessment', async (t) => {
  const { options, file } = fixture(t)
  let report
  const meta = await build(
    options({
      onAssessment: (r) => {
        report = r
      },
    }),
  )
  assert.deepEqual(
    verify(file('client'), fs.readFileSync(file('keys/verify.pem'))),
    meta,
  )
  assert.doesNotMatch(
    JSON.stringify(meta),
    /projection|alpha|probes|disclosures|originalClasses/,
  )
  assert.doesNotMatch(
    fs.readFileSync(file('client/index.cjs'), 'utf8'),
    /additional-feature|alpha|beta|gamma/,
  )
  assert.deepEqual(report.modules[0][0].projection, {
    reduction: 0,
    originalClasses: 3,
    emittedClasses: 2,
    originalBoundaries: 2,
    emittedBoundaries: 1,
  })
  assert.equal(report.disclosures[0].findings[0].signal, 'partial')
  const demo = require(file('client'))
  assert.deepEqual(Object.keys(demo), ['check'])
  assert.deepEqual(demo.check(1), { value: 'go', premium: false })
  await build(options({ out: file('pro'), customer: 'pro' }))
  const pro = require(file('pro'))
  assert.equal(pro.details(), 'additional-feature')
  assert.deepEqual(pro.check(2), { value: 'stop', premium: true })
})
test('reject unauthorized overrides, unavailable capabilities and invalid mappings', async (t) => {
  const { options, plan, file } = fixture(t)
  for (const [extra, pattern] of [
    [{ customer: 'missing' }, /Unknown customer/],
    [{ features: { EXTRA: true } }, /Unauthorized feature/],
    [{ expose: ['details'] }, /Unauthorized export/],
    [{ edition: 'A' }, /capabilities/],
    [{ platform: 'browser' }, /Disclosure probes require Node/],
  ])
    await assert.rejects(build(options(extra)), pattern)
  plan.modules[0].projections.action.map = 'wrong'
  await assert.rejects(build(options()), /Projection changes public behavior/)
  assert.ok(!fs.existsSync(file('client')))
})
test('vendor callback can prevent publication', async (t) => {
  const { options, file } = fixture(t)
  await assert.rejects(
    build(
      options({
        onAssessment: (r) => {
          if (r.disclosures[0].findings.length) throw Error('Review required')
        },
      }),
    ),
    /Review required/,
  )
  assert.ok(!fs.existsSync(file('client')))
})
test('disclosure includes field presence and escapes JSON pointers', () => {
  const suite = {
    export: 'read',
    cases: [1, 2, 3].map((secret) => ({ secret, args: [secret] })),
  }
  const { findings } = analyze(
    {
      read: (n) => ({
        'a/b~': n,
        times: [n * 2],
        ...(n === 3 ? { flag: null } : {}),
      }),
    },
    suite,
  )
  assert.deepEqual(
    findings.map((f) => [f.path, f.signal]),
    [
      ['/a~1b~0', 'direct'],
      ['/times/0', 'separates-samples'],
      ['/flag', 'partial'],
    ],
  )
  assert.throws(
    () => analyze({ read: async (n) => n }, suite),
    /synchronous JSON/,
  )
  assert.throws(() => validate([{ cases: suite.cases }]), /labeled/)
  assert.throws(
    () => validate([{ ...suite, cases: suite.cases.slice(0, 1) }]),
    /labeled/,
  )
})
test('review callback cannot publish changed bytes', async (t) => {
  const { options, file } = fixture(t)
  await assert.rejects(
    build(
      options({
        onAssessment() {
          const stage = fs
            .readdirSync(file('.'))
            .find((n) => n.startsWith('client.build-'))
          fs.appendFileSync(
            file(stage + '/index.cjs'),
            '// changed during review',
          )
        },
      }),
    ),
    /Hash mismatch/,
  )
  assert.equal(fs.existsSync(file('client')), false)
})
test('review callback cannot overwrite a new output directory', async (t) => {
  const { options, file } = fixture(t)
  await assert.rejects(
    build(
      options({
        onAssessment() {
          fs.mkdirSync(file('client'))
        },
      }),
    ),
    /Destination already exists/,
  )
  assert.deepEqual(fs.readdirSync(file('client')), [])
})
