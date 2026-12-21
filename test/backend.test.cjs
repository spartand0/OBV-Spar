'use strict'
const assert = require('node:assert/strict')
const test = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const { tmpdir } = require('node:os')
const { execFileSync, spawnSync } = require('node:child_process')
const { build, verify, keygen, flags, compare } = require('..')
const version = require('../package.json').version

function sandbox(t) {
  const cwd = fs.mkdtempSync(path.join(tmpdir(), 'obv backend '))
  t.after(() => fs.rmSync(cwd, { force: true, recursive: true }))
  const file = (f) => path.join(cwd, f)
  keygen(file('keys'))
  const publicKey = fs.readFileSync(file('keys/verify.pem'))
  const privateKey = fs.readFileSync(file('keys/signing.pem'))
  fs.mkdirSync(file('src'))
  const put = (f, data) => fs.writeFileSync(file('src/' + f), data)
  const settings = (data, f = 'settings.json') => {
    fs.writeFileSync(file(f), JSON.stringify(data))
    return file(f)
  }
  const options = { entry: file('src'), out: file('release'), privateKey }
  const cli = (...args) =>
    execFileSync(
      process.execPath,
      [path.resolve(__dirname, '../src/cli.cjs'), ...args],
      { cwd, encoding: 'utf8' },
    )
  const run = (js, ...args) =>
    execFileSync(process.execPath, [...args, '-e', js], {
      cwd,
      encoding: 'utf8',
    })
  return { file, put, publicKey, settings, options, cli, run }
}
test('the default file build runs the X planner and signs guarded V8 output', async (t) => {
  const { file, put, options, publicKey, run } = sandbox(t)
  put('index.ts', 'export function remainder():number{return 33%2}')
  let report
  const meta = await build({
    ...options,
    entry: file('src/index.ts'),
    onReport: (r) => (report = r),
  })
  assert.equal(meta.compiler, 'X')
  assert.equal(meta.integrity, 'continuous')
  assert.equal(meta.version, version)
  assert.equal(meta.mode, 'bytecode')
  assert.equal(report.constant_folds['index.cjs'], 1)
  assert.deepEqual(verify(options.out, publicKey, { guard: true }), meta)
  assert.equal(
    run("console.log(require('./release').remainder())", ...flags),
    '1\n',
  )
})
test('build, verify and run use the same CLI for guarded backend directories', (t) => {
  const { cli, put, file, publicKey } = sandbox(t)
  put(
    'server.ts',
    "const helper=require('./helper.ts'); console.log(helper.value, process.argv[2])",
  )
  put('helper.ts', 'export const value:number=15*60')
  put('job.js', "console.log('job')")
  const receipt = JSON.parse(
    cli(
      'build',
      'src',
      '--entry',
      'server.ts',
      '--entry',
      'job.js',
      '--key',
      'keys/signing.pem',
      '--out',
      'delivery',
      '--customer',
      'demo',
    ),
  )
  assert.equal(receipt.compiler, 'X')
  assert.deepEqual(receipt.entries, ['server.js', 'job.js'])
  assert.equal(receipt.report.edges, 1)
  const expected = { customer: 'demo', pin: receipt.pin, guard: true }
  const meta = verify(file('delivery'), publicKey, expected)
  assert.equal(meta.version, version)
  assert.equal(meta.integrity, 'continuous')
  assert.equal(meta.report, undefined)
  assert.throws(
    () => verify(file('delivery'), publicKey, { customer: 'wrong' }),
    /Customer/,
  )
  assert.throws(
    () => verify(file('delivery'), publicKey, { pin: 'bad' }),
    /pin/,
  )
  assert.throws(
    () => verify(file('delivery'), publicKey, { outcomesOnly: true }),
    /outcomes-only/,
  )
  const args = ['delivery', '--public-key', 'keys/verify.pem', '--guard']
  assert.match(cli('verify', ...args), /Verified demo/)
  assert.equal(cli('run', ...args, '--', 'ok'), '900 ok\n')
  assert.equal(cli('run', ...args, '--entry', 'job.js'), 'job\n')
  fs.appendFileSync(file('delivery/app/job.js'), ' ')
  assert.throws(() => verify(file('delivery'), publicKey), /inventory/)
  assert.equal(
    spawnSync(process.execPath, [file('delivery/guard.cjs')]).status,
    78,
  )
})
test('directory builds infer one entry, handle TS imports and never run app startup', async (t) => {
  const { options, put, file, run } = sandbox(t)
  put('index.mjs', "import {inc} from './math.ts'; export const result=inc(5)")
  put('math.ts', 'export const inc=(x:number)=>x+1')
  put('never.js', 'throw Error("must not load on build")')
  const meta = await build(options)
  assert.deepEqual(meta.entries, ['index.js'])
  assert.equal(run("console.log(require('./release/app/index').result)"), '6\n')
  for (const f of ['index.js', 'math.js', 'never.js'])
    assert.ok(fs.existsSync(file('release/app/' + f)))
})
test('Rust backend specializes flags, prunes, folds literals and compiles native and bounded functions', async (t) => {
  const { options, put, settings, run, file } = sandbox(t)
  put(
    'api.js',
    String.raw`
 const calc=require('./math.ts')
 const minutes=15*60*1000
 const plan=process.env.PREMIUM==='on'?require('./plus'):require('./basic')
 function state({done=0,pending=0}={}){
   if(done===0&&pending>0)return "hold"
   if(done>0)return "ok"
   return "idle"
 }
 module.exports={plan,minutes,state,calc}`,
  )
  put(
    'math.ts',
    'export function split(ttc:number,rate:number){const net=Math.floor(ttc/(1+rate/100));const vat=ttc-net;return {net,vat}}',
  )
  put('plus.js', "module.exports='other-customer'")
  put('basic.js', "module.exports='base'")
  const config = {
    customer: 'local',
    entries: ['api.js'],
    prune: true,
    native: { 'math.js': ['split'] },
    constants: { PREMIUM: 'off' },
    outcomes: { 'api.js': ['state'] },
  }
  let report
  const make = (out) =>
    build({
      ...options,
      out: file(out),
      config: settings(config),
      onReport: (r) => (report = r),
    })
  await make('release')
  assert.deepEqual(report.pruned, ['plus.js'])
  assert.equal(report.constant_folds['api.js'], 1)
  assert.equal(report.outcomes['api.js#state'], 4)
  assert.deepEqual(report.native, ['math.js#split'])
  run(String.raw`
 const a=require('node:assert/strict'),api=require('./release/app/api')
 a.equal(api.minutes,900000)
 a.equal(api.plan,'base')
 a.equal(api.state(),'idle')
 for(let i=0;i<200;i++){
   const n=Math.floor(i/(1+19/100))
   a.deepEqual(api.calc.split(i,19),{net:n,vat:i-n})
   for(const pending of [0,1,10])a.equal(api.state({pending,done:i}),i?'ok':pending?'hold':'idle')
 }
 a.throws(()=>api.calc.split({},1),TypeError)
 `)
  put('plus.js', "module.exports='changed-without-reaching-other-users'")
  await make('again')
  for (const f of ['api.js', 'math.js', 'basic.js'])
    assert.deepEqual(
      fs.readFileSync(file('release/app/' + f)),
      fs.readFileSync(file('again/app/' + f)),
    )
  config.constants.PREMIUM = 'on'
  await make('premium')
  assert.deepEqual(report.pruned, ['basic.js'])
  assert.equal(
    run("console.log(require('./premium/app/api').plan)"),
    'changed-without-reaching-other-users\n',
  )
})
test('project builds reject unsafe inputs, unknown modules and ambiguous instructions', async (t) => {
  const { options, settings, file, put } = sandbox(t)
  const bad = async (config, re) => {
    await assert.rejects(build({ ...options, config: settings(config) }), re)
    assert(!fs.existsSync(options.out))
  }
  put('main.js', 'module.exports=n=>require(n)')
  await bad({ prune: true }, /cannot prune/)
  await bad({ native: { 'main.js': ['missing'] } }, /missing/)
  put('main.js', "module.exports=require('./gone')")
  await bad({ prune: true }, /cannot prune/)
  put('main.js', 'function calc(x){return console.log(x)} module.exports=calc')
  await bad(
    { native: { 'main.js': ['calc'] } },
    /only unary Math operations supported/,
  )
  put('main.js', 'function f({n=0}={}){if(n>4)return 5;return 1}')
  await bad({ outcomes: { 'main.js': ['f'] } }, /zero comparison/)
  await assert.rejects(
    build({ ...options, out: file('src/new/out') }),
    /outside inputs/,
  )
  assert(!fs.existsSync(file('src/new')))
  await assert.rejects(
    build({ ...options, policy: 'private.json' }),
    /Unsupported directory/,
  )
  await assert.rejects(
    build({ ...options, guard: false }),
    /Unsupported directory/,
  )
  put('.env', 'FAKE=1')
  await bad({ assets: ['.env'] }, /invalid asset/)
})
test('trusted probes select a native candidate or remove it from the final delivery', async (t) => {
  const { file, options, settings, put, run } = sandbox(t)
  put('api.ts', 'export function cost(x:number){return x * 10}')
  const config = settings({ native: { 'api.js': ['cost'] } })
  let report
  const make = (inputs) =>
    build({
      ...options,
      config,
      probes: settings(inputs, 'probes.json'),
      onReport: (r) => (report = r),
    })
  await assert.rejects(make([]), /probes/)
  await assert.rejects(
    make([{ module: 'api.js', export: 'cost', inputs: [] }]),
    /probes/,
  )
  const meta = await make([
    { module: 'api.js', export: 'cost', inputs: [[3], [0], [-1]] },
  ])
  assert.equal(report.adaptive.rounds[0][0].matches, 3)
  assert.equal(
    fs.existsSync(file('release/app/api.js.cost.node')),
    !!report.native.length,
  )
  assert(!JSON.stringify(meta).includes('samples.json'))
  assert.equal(run("console.log(require('./release/app/api').cost(6))"), '60\n')
})
test('a failed equivalence probe never publishes a partial release', async (t) => {
  const { options, settings, put } = sandbox(t)
  put(
    'api.js',
    "function decision({n=0}={}){if(n===0)return 'no';return 'yes'}module.exports={decision}",
  )
  const config = settings({ outcomes: { 'api.js': ['decision'] } })
  const probes = settings(
    [{ module: 'api.js', export: 'decision', inputs: [[{ n: -1 }]] }],
    'probes.json',
  )
  await assert.rejects(build({ ...options, config, probes }), /Output mismatch/)
  assert(!fs.existsSync(options.out))
})
test('comparison still enforces the paired latency and throughput budget', () => {
  const samples = {
    original: Array(3).fill({ rps: 100, p50: 50, p95: 100 }),
    compiled: Array(3).fill({ rps: 98, p50: 50, p95: 102 }),
  }
  assert.equal(compare({ samples }, 2).pass, true)
  assert.equal(compare({ samples }, 0).pass, false)
})
