'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const os = require('node:os')
const { build, keygen, verify } = require('../src/index.cjs')
const { emit } = require('../src/outcomes.cjs')
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'obv-outcomes-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const write = (name, text) => {
    const file = path.join(root, name)
    fs.writeFileSync(file, text)
    return file
  }
  fs.mkdirSync(path.join(root, 'private'))
  keygen(path.join(root, 'keys'))
  const privateKey = fs.readFileSync(path.join(root, 'keys/signing.pem'))
  const publicKey = fs.readFileSync(path.join(root, 'keys/verify.pem'))
  let i = 0
  const rule = (file, code, extra = {}) => {
    const entry = write('private/' + file, code)
    const policy = write(
      file + '.json',
      JSON.stringify({
        private: ['private'],
        modules: [
          {
            file: 'private/' + file,
            functions: { fee: [{ min: 0, max: 15 }] },
            ...extra,
          },
        ],
      }),
    )
    return { entry, privateKey, policy, outcomesOnly: true }
  }
  const dir = () => path.join(root, 'out-' + ++i)
  return { rule, dir, write, publicKey }
}

test(
  'three unrelated JS and TS programs produce identical signed files for every edition',
  { timeout: 120000 },
  async (t) => {
    const { rule, dir, publicKey } = fixture(t)
    const sources = [
      rule(
        'private-formula.ts',
        '/*! DO_NOT_SHIP_A */ export function fee(n:number){return 125+Math.floor(n/4)*25}',
      ),
      rule(
        'private-array.js',
        'const DO_NOT_SHIP_B=[125,150,175,200];export const fee=n=>DO_NOT_SHIP_B[n>>2]',
      ),
      rule(
        'private-if.cjs',
        'exports.fee=function DO_NOT_SHIP_C(x){if(x<4)return 125;if(x<8)return 150;if(x<12)return 175;return 200}',
      ),
    ]
    for (const edition of [undefined, 'A', 'B', 'C', 'D']) {
      let reference
      for (const input of sources) {
        const out = dir()
        await build({ ...input, out, edition, format: 'esm' })
        const manifest = verify(out, publicKey, { outcomesOnly: true })
        assert.equal(manifest.outcomesOnly, true)
        assert.equal(manifest.isolation.rows, 16)
        const files = fs.readdirSync(out).sort()
        assert.deepEqual(files, [
          'index.mjs',
          'manifest.json',
          'package.json',
          'signature.bin',
        ])
        const actual = files.map((name) =>
          fs.readFileSync(path.join(out, name)),
        )
        for (const file of actual)
          assert.doesNotMatch(
            file.toString(),
            /DO_NOT_SHIP|private-|Math.floor|sourceMappingURL/,
          )
        if (reference) assert.deepEqual(actual, reference)
        reference = actual
        const { fee } = await import(
          pathToFileURL(path.join(out, 'index.mjs')).href
        )
        for (let i = 0; i < 16; i++)
          assert.equal(fee(i), 125 + 25 * Math.floor(i / 4))
        for (const bad of [null, 1.5, -1, 16, '1'])
          assert.throws(() => fee(bad), RangeError)
      }
    }
  },
)

test('rejects wrappers, missing policies, unapproved strings and incompatible options before publishing', async (t) => {
  const { rule, dir, write } = fixture(t)
  const options = rule('p.js', 'export function fee(n){return fee.toString()}')
  for (const [overrides, expected] of [
    [{}, /unapproved text/],
    [{ policy: undefined }, /policy/],
    [{ mode: 'bytecode' }, /portable/],
    [{ keepNames: true }, /bundling/],
    [{ outcomesOnly: 'false' }, /boolean/],
    [
      { entry: write('wrapper.js', 'export const fee=()=>123') },
      /private module as entry/,
    ],
    [{ expose: ['debug'] }, /Unknown public/],
    [rule('clock.js', 'let n=0; export function fee(){return n++}'), /replay/],
    [
      rule('state.js', 'export const fee=()=>1', {
        machines: { session: ['go'] },
      }),
      /bounded functions/,
    ],
    [rule('bad.js', 'export const fee=()=>({})'), /scalar/],
  ]) {
    const out = dir()
    await assert.rejects(build({ ...options, ...overrides, out }), expected)
    assert.equal(fs.existsSync(out), false)
  }
})
test('supports approved strings and sorted public functions, rejecting undeclared rows', async (t) => {
  const { rule, dir } = fixture(t)
  const out = dir()
  const spec = rule(
    'multi.ts',
    'export const fee=(x,y)=>x*y;export const label=()=>"low";export const leak=()=>"PRIVATE"',
    {
      functions: { label: [], fee: [[1, 3], { min: -1, max: 2 }] },
      publicStrings: ['low'],
    },
  )
  await build({ ...spec, out })
  const api = require(out)
  assert.deepEqual(Object.keys(api).sort(), ['fee', 'label'])
  assert.equal(api.fee(3, -1), -3)
  assert.equal(api.label(), 'low')
  assert.throws(() => api.fee(null, 1), RangeError)
  assert.throws(() => emit({ functions: { fee: [] } }, [[{}]]), /scalar/)
  assert.throws(
    () => emit({ functions: { fee: [] } }, [[2, 3]]),
    /result count/,
  )
  assert.throws(
    () => emit({ functions: { fee: [] } }, [['leak']]),
    /unapproved text/,
  )
})

test('a valid signature on an ordinary bundle does not satisfy a strict release gate', async (t) => {
  const { rule, dir, publicKey } = fixture(t)
  const options = rule('demo.js', 'export const fee=()=>42')
  const out = dir()
  await build({
    ...options,
    out,
    outcomesOnly: false,
    policy: undefined,
    mode: 'portable',
  })
  assert.equal(verify(out, publicKey).mode, 'portable')
  assert.throws(
    () => verify(out, publicKey, { outcomesOnly: true }),
    /outcomes-only/,
  )
})
