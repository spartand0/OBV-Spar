'use strict'
const test = require('node:test'),
  assert = require('node:assert/strict')
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')
const { spawnSync } = require('node:child_process')
const { pathToFileURL } = require('node:url')
const { build, verify, keygen, flags, seal } = require('..')
const { digest } = require('../src/signatures.cjs')
const demo = path.resolve(__dirname, '../examples/device')
const cli = path.resolve(__dirname, '../src/cli.cjs')
function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'obv-boundary-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const p = (name) => path.join(root, name)
  const write = (file, data) => {
    fs.writeFileSync(p(file), data)
    return p(file)
  }
  fs.mkdirSync(p('vendor'))
  keygen(p('keys'))
  const pub = fs.readFileSync(p('keys/verify.pem'))
  const options = {
    entry: p('api.ts'),
    out: p('dist'),
    policy: p('policy.json'),
    privateKey: fs.readFileSync(p('keys/signing.pem')),
    customer: 'client-01',
  }
  const define = (extra = {}) =>
    write('policy.json', JSON.stringify({ private: ['vendor'], ...extra }))
  const single = (domains) =>
    define({
      modules: [
        { file: 'vendor/proprietary.ts', functions: { compute: domains } },
      ],
    })
  write('api.ts', 'export {compute} from "./vendor/proprietary"')
  write(
    'vendor/proprietary.ts',
    'export function compute(x:number){return 7*x}',
  )
  single([{ min: 0, max: 10 }])
  return { p, write, define, single, pub, options }
}
for (const [mode, platform, format] of [
  ['bytecode', 'node', 'cjs'],
  ['portable', 'node', 'cjs'],
  ['portable', 'node', 'esm'],
  ['portable', 'browser', 'esm'],
]) {
  test(
    [mode, platform, format].join(' ') +
      ' fully replays two sensor types and independent sessions',
    async (t) => {
      const { options, pub } = setup(t)
      const { out } = options
      const meta = await build({
        ...options,
        mode,
        platform,
        format,
        policy: path.join(demo, 'policy.json'),
        entry: path.join(demo, 'client.ts'),
      })
      assert.deepEqual(meta, verify(out, pub, { customer: 'client-01' }))
      assert.deepEqual(meta.isolation, {
        modules: 1,
        functions: 1,
        rows: 2048,
        machines: 1,
        states: 3,
        transitions: 9,
      })
      for (const f of fs.readdirSync(out)) {
        const data = fs.readFileSync(path.join(out, f))
        for (const s of [
          'vendor_idle',
          'vendor_first_strike',
          'vendor_cutoff',
          'INTERNAL_BENCH_V7',
          'factoryDiagnostics',
          'Math.sin',
          'Math.pow',
          'obv-spar.machine.v1',
          'tuning.ts',
          'factory-lab-only',
          demo,
        ]) {
          assert(!data.includes(s), 'Unexpected ' + s + ' in ' + f)
        }
      }
      const code = `
    import assert from 'node:assert/strict'
    const mod=await import(${JSON.stringify(pathToFileURL(path.join(out, 'index.' + (format === 'esm' ? 'mjs' : 'cjs'))).href)})
    const api=mod.default||mod
    assert.deepEqual(Object.keys(api).sort(),['adjust','monitor'])
    for(const sensor of ['compact','wide']){
     const [curve,gain,zero,trim]=sensor==='compact'?[0.011,0.87,-3.4,1.15]:[0.009,1.04,-6.1,1.28]
     for(let raw=0;raw<=1023;raw++){
      const x=raw/1023
      const expected=Math.round(Math.max(0,(Math.sin(x*Math.PI)*curve+Math.pow(x,trim))*gain*1000+zero))
      assert.equal(api.adjust(raw,sensor),expected)
     }
    }
    for(const args of [[0,'factory-lab-only'],[0,'toString'],[NaN,'wide'],[1024,'wide'],[0.1,'compact'],['1','wide'],[1n,'wide'],[0,'wide',null],[]])assert.throws(()=>api.adjust(...args),RangeError)
    const a=api.monitor(),b=api.monitor()
    assert.equal(a('overload'),'warn')
    assert.throws(()=>a('bogus'),RangeError)
    assert.equal(a('overload'),'stop')
    assert.equal(b('tick'),'ok')
    assert.equal(a('tick'),'stop')
    assert.equal(a('reset'),'clear')
    assert.equal(a('overload'),'warn')
    for(let k=0;k<3**7;k++){
     const step=api.monitor()
     let count=0
     for(let i=0;i<7;i++){
      const event=['tick','overload','reset'][Math.floor(k/(3**i))%3]
      if(event==='reset')count=0
      else if(count<2)count=event==='overload'?count+1:0
      assert.equal(step(event),event==='reset'?'clear':count===2?'stop':count===1?'warn':'ok')
     }
    }
  `
      const r = spawnSync(
        process.execPath,
        [
          ...(mode === 'bytecode' ? flags : []),
          '--input-type=module',
          '-e',
          code,
        ],
        { encoding: 'utf8', cwd: out },
      )
      assert.equal(r.status, 0, r.stderr)
    },
  )
}
test('different private algorithms with identical public results yield byte-identical portable releases', async (t) => {
  const { p, write, options } = setup(t)
  await build({ ...options, mode: 'portable' })
  write(
    'vendor/proprietary.ts',
    'export function compute(x:number){if(x>10)return 99999;let result=0;for(let i=0;i<7;i++)result+=x;return result}',
  )
  await build({ ...options, out: p('alternate'), mode: 'portable' })
  const files = (dir) =>
    fs
      .readdirSync(dir)
      .map((f) => [f, digest(fs.readFileSync(path.join(dir, f)))])
  assert.deepEqual(files(options.out), files(p('alternate')))
})
test('JS module handles typed enums, negative ranges, null results and numeric machine events', async (t) => {
  const { p, write, options, define } = setup(t)
  const model = JSON.stringify(require.resolve('../src/model.cjs'))
  write(
    'vendor/core.js',
    `const {machine}=require(${model})
 exports.compute=(x,y)=>y===true?null:typeof y+':'+x
 exports.create=machine(0,(s,e)=>[1-s,s+e])`,
  )
  write('api.ts', 'export {compute,create} from "./vendor/core"')
  define({
    modules: [
      {
        file: 'vendor/core.js',
        functions: {
          compute: [{ min: -2, max: 1 }, [true, false, '1', 1, '__proto__']],
        },
        machines: { create: { min: -1, max: 1 } },
      },
    ],
  })
  const m = await build({ ...options, mode: 'portable' })
  assert.equal(m.isolation.rows, 20)
  const api = require(p('dist'))
  assert.equal(api.compute(-2, '1'), 'string:-2')
  assert.equal(api.compute(-2, true), null)
  assert.equal(api.compute(0, 1), 'number:0')
  const run = api.create()
  assert.equal(run(-1), -1)
  assert.throws(() => run(2), RangeError)
  assert.equal(run(0), 1)
})
test('private transitive dependencies, symlinks and policy imports stop the release', async (t) => {
  const { p, write, options, define } = setup(t)
  define()
  write('bridge.ts', 'export * from "./vendor/proprietary"')
  fs.symlinkSync(p('vendor/proprietary.ts'), p('alias.ts'))
  fs.linkSync(p('vendor/proprietary.ts'), p('hard.ts'))
  for (const source of [
    'export * from "./hard"',
    'export * from "./bridge"',
    'export * from "./alias"',
    'import "./vendor/proprietary"',
    'import settings from "./policy.json"; export default settings',
  ]) {
    write('api.ts', source)
    await assert.rejects(build(options), /private import|Policy file/)
    assert.equal(fs.existsSync(options.out), false)
  }
})
test('fail closed for missing domains, misspelled policies, ambiguity, unbounded work and invalid outputs', async (t) => {
  const { p, write, define, single, options } = setup(t)
  define({ moduels: [] })
  await assert.rejects(build(options), /unknown policy/)
  for (const domains of [
    [[1, 1]],
    [{ min: 1, max: 0 }],
    [
      { min: 0, max: 1023 },
      { min: 0, max: 1023 },
    ],
    [{ max: 2 }],
  ]) {
    single(domains)
    await assert.rejects(build(options), /rejected/)
  }
  single([[1, 2, 3]])
  for (const fn of [
    'let c=0;export const compute=x=>c++',
    'export const compute=async x=>x',
    'export const compute=x=>NaN',
    'export const compute=x=>-0',
    'export const compute=x=>({x})',
    'export const compute=x=>{throw Error("vendor message")}',
  ]) {
    write('vendor/proprietary.ts', fn)
    await assert.rejects(
      build(options),
      (e) =>
        e.message.includes('rejected') && !e.message.includes('vendor message'),
    )
  }
  assert(!fs.existsSync(options.out))
  assert(!fs.readdirSync(p('.')).some((f) => f.includes('.build-')))
})
test('private literal, escaped marker, credential and client metadata checks fail before publication', async (t) => {
  const { options, define, write } = setup(t)
  define({ forbid: ['SAMPLE_PRIVATE', 'forbidden-client'] })
  for (const source of [
    'export default "SAMPLE_PRIVATE"',
    'export default "SAMPLE_\\x50RIVATE"',
    'export default "ghp_' + 'a'.repeat(36) + '"',
  ]) {
    write('api.ts', source)
    await assert.rejects(build(options), /Forbidden literal|credential/)
  }
  write('api.ts', 'export default 1')
  await assert.rejects(
    build({ ...options, customer: 'forbidden-client' }),
    /Forbidden literal/,
  )
  assert(!fs.existsSync(options.out))
})
test('trust pin rejects a correctly signed replacement, customer mismatch, and tampering before execution', async (t) => {
  const { p, pub, options, write } = setup(t)
  await build(options)
  const pin = digest(fs.readFileSync(p('dist/manifest.json')))
  verify(options.out, pub, { customer: options.customer, pin })
  assert.throws(
    () => verify(options.out, pub, { customer: 'other' }),
    /Customer mismatch/,
  )
  write('vendor/proprietary.ts', 'export const compute=x=>x*9')
  await build({ ...options, out: p('replacement') })
  assert.throws(() => verify(p('replacement'), pub, { pin }), /pin mismatch/)
  const bad = spawnSync(
    process.execPath,
    [
      cli,
      'run',
      p('replacement'),
      '--public-key',
      p('keys/verify.pem'),
      '--pin',
      pin,
    ],
    { encoding: 'utf8' },
  )
  assert.equal(bad.status, 1)
  assert.match(bad.stderr, /pin mismatch/)
  fs.appendFileSync(p('dist/module.v8'), 'x')
  assert.throws(() => verify(options.out, pub, { pin }), /Hash mismatch/)
})
test('framework deliverables reject extra credential files and map sidecars', (t) => {
  const { p, options, write } = setup(t)
  fs.mkdirSync(p('assets'))
  for (const name of [
    '.npmrc',
    'id_ed25519',
    'entry.js.map.gz',
    'client.jks',
  ]) {
    const f = write('assets/' + name, 'dummy')
    assert.throws(() => seal({ ...options, entry: p('assets') }), /Disallowed/)
    fs.unlinkSync(f)
  }
})
test('machine rejects unbounded states, malformed steps and nondeterministic transitions', async (t) => {
  const { p, write, options, define } = setup(t)
  const model = JSON.stringify(require.resolve('../src/model.cjs'))
  define({
    modules: [{ file: 'vendor/core.js', machines: { create: ['go'] } }],
  })
  write('api.ts', 'export {create} from "./vendor/core"')
  for (const body of ['s=>[s+1,true]', 's=>true', 's=>[s,++counter]']) {
    write(
      'vendor/core.js',
      `const {machine}=require(${model});let counter=0;exports.create=machine(0,${body})`,
    )
    await assert.rejects(
      build(options),
      /reachable states|Step must|replay mismatch/,
    )
    assert(!fs.existsSync(p('dist')))
  }
})
test('large enums have no implicit extra keys', async (t) => {
  const { p, single, options, write } = setup(t)
  single([['__proto__', 'a', 'b', 'c', 'd', 'e', 'f', 'g']])
  write('vendor/proprietary.ts', 'export const compute=(s:string)=>s.length')
  await build({ ...options, mode: 'portable' })
  assert.equal(require(p('dist')).compute('__proto__'), 9)
  assert.throws(() => require(p('dist')).compute('constructor'), RangeError)
})
