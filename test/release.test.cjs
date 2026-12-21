'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { build, verify, keygen, flags } = require('..')
const cli = path.resolve(__dirname, '../src/cli.cjs')
const example = path.resolve(__dirname, '../examples/quote.js')
function sample(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'obv-test-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const p = (name) => path.join(root, name)
  const put = (name, text) => {
    fs.writeFileSync(p(name), text)
    return p(name)
  }
  keygen(p('keys'))
  const secret = fs.readFileSync(p('keys/signing.pem'))
  const pub = fs.readFileSync(p('keys/verify.pem'))
  const compile = (opts = {}) =>
    build({
      entry: example,
      out: p('dist'),
      privateKey: secret,
      features: { PREMIUM: false },
      ...opts,
    })
  return { p, put, compile, pub }
}
function exec(args) {
  return spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 15000 })
}
for (const mode of ['portable', 'bytecode']) {
  test(
    mode +
      ' excludes a disabled customer feature and needs no runtime npm packages',
    async (t) => {
      const { p, pub, compile } = sample(t)
      const meta = await compile({ mode, customer: 'Example' })
      assert.deepEqual(verify(p('dist'), pub), meta)
      const blob = fs.readFileSync(
        p(mode === 'bytecode' ? 'dist/module.v8' : 'dist/index.cjs'),
      )
      assert(!blob.includes('Priority'))
      if (mode === 'bytecode') assert(!blob.includes('Math.floor'))
      const r = exec([
        cli,
        'run',
        p('dist'),
        '--public-key',
        p('keys/verify.pem'),
        '--',
        '10000',
      ])
      assert.equal(r.status, 0, r.stderr)
      assert.deepEqual(JSON.parse(r.stdout), { tariff: 'Standard', fee: 125 })
      await assert.rejects(compile({ mode }), /overwrite/)
      assert.throws(() => keygen(p('keys')), /EEXIST/)
    },
  )
  test(
    mode + ' bundles TypeScript, ESM, closures, async, built-ins and Unicode',
    async (t) => {
      const { p, put, compile } = sample(t)
      put(
        'helpers.ts',
        'export function factor(n:number){return (v:number)=>n*v}',
      )
      const entry = put(
        'input.ts',
        `
      import {factor} from './helpers'
      import {basename} from 'node:path'
      export async function quote(v?:number){
        const tx=await Promise.resolve({amount:v??0})
        try { if(tx.amount<0)throw Error("negative") }
        catch(e){return e.message}
        return [factor(3)(tx?.amount),basename("/test/ok"),'رسوم']
      }
    `,
      )
      await compile({ entry, mode })
      fs.unlinkSync(entry)
      fs.unlinkSync(p('helpers.ts'))
      const r = exec([
        ...(mode === 'bytecode' ? flags : []),
        '-e',
        'const {quote}=require(process.argv[1]);Promise.all([quote(5),quote(-1),quote()]).then(x=>console.log(JSON.stringify(x)))',
        p('dist'),
      ])
      assert.equal(r.status, 0, r.stderr)
      assert.deepEqual(JSON.parse(r.stdout), [
        [15, 'ok', 'رسوم'],
        'negative',
        [0, 'ok', 'رسوم'],
      ])
    },
  )
}
test('bytecode rejects a runtime mismatch and corrupted cache before running the application', async (t) => {
  const { p, compile } = sample(t)
  await compile({ guard: false })
  const bad = exec([p('dist')])
  assert.notEqual(bad.status, 0)
  assert.match(bad.stderr, /matching V8/)
  fs.appendFileSync(p('dist/module.v8'), '!')
  const r = exec([...flags, p('dist')])
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /checksum/)
})
test('verification rejects wrong signer, modified metadata, altered code and extra or missing files', async (t) => {
  const { p, pub, compile } = sample(t)
  await compile()
  keygen(p('other'))
  assert.throws(
    () => verify(p('dist'), fs.readFileSync(p('other/verify.pem'))),
    /signature/,
  )
  const manifest = fs.readFileSync(p('dist/manifest.json'))
  fs.appendFileSync(p('dist/manifest.json'), ' ')
  assert.throws(() => verify(p('dist'), pub), /signature/)
  fs.writeFileSync(p('dist/manifest.json'), manifest)
  fs.writeFileSync(p('dist/index.js'), 'throw 1')
  assert.throws(() => verify(p('dist'), pub), /unexpected/)
  fs.unlinkSync(p('dist/index.js'))
  fs.appendFileSync(p('dist/index.cjs'), '\n')
  assert.throws(() => verify(p('dist'), pub), /Hash mismatch/)
  fs.unlinkSync(p('dist/index.cjs'))
  assert.throws(() => verify(p('dist'), pub), /Missing/)
})
test('compile does not invoke user entry and never silently emits source on unsupported builds', async (t) => {
  const { p, put, compile } = sample(t)
  for (const source of [
    'module.exports = OBV_FEATURES.UNKNOWN',
    'module.exports=require(process.env.MODULE)',
    'const load=require; module.exports=load("abc")',
    'require.resolve("./other")',
    'module.exports=import(process.env.OTHER)',
  ]) {
    await assert.rejects(compile({ entry: put('test.js', source) }))
    assert(!fs.existsSync(p('dist')))
  }
  await compile({
    entry: put('throw.cjs', 'throw Error("not executed during compilation")'),
  })
})
test('different bytecode releases load together without sharing module state', async (t) => {
  const { p, compile } = sample(t)
  await compile()
  await compile({ features: { PREMIUM: true }, out: p('other') })
  const r = exec([
    ...flags,
    '-e',
    'console.log(process.argv.slice(1).map(x=>require(x).quote(10000).fee).join(","))',
    p('dist'),
    p('other'),
  ])
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout.trim(), '125,175')
})
test('customer exclusion check catches a paid module retained by a side effect', async (t) => {
  const { p, put, compile } = sample(t)
  const paid = put(
    'premium.js',
    'globalThis.premium="paid-tariff";module.exports=575',
  )
  const entry = put(
    'product.js',
    'require("./premium");module.exports=OBV_FEATURES.PREMIUM ? 575 : 80',
  )
  await assert.rejects(compile({ entry, exclude: [paid] }), /Excluded source/)
  assert(!fs.existsSync(p('dist')))
  put(
    'product.js',
    'module.exports=OBV_FEATURES.PREMIUM ? require("./premium") : 80',
  )
  await compile({ entry, exclude: [paid] })
  assert(!fs.readFileSync(p('dist/module.v8')).includes('paid-tariff'))
})
