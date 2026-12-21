'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { spawn, spawnSync } = require('node:child_process')
const { once } = require('node:events')
const { keygen, build, verify, flags } = require('..')

function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'obv-live-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  keygen(path.join(root, 'keys'))
  const pub = fs.readFileSync(path.join(root, 'keys/verify.pem'))
  const options = {
    entry: path.join(root, 'server.ts'),
    privateKey: fs.readFileSync(path.join(root, 'keys/signing.pem')),
    out: path.join(root, 'release'),
  }
  fs.writeFileSync(
    options.entry,
    `
    export function twice(x:number){return x*2}
    if(require.main===module){
      console.log('ready')
      setInterval(()=>{},1000)
    }
  `,
  )
  return { options, pub, root }
}
test('guarded bytecode verifies on direct import and does not hold open a short command', async (t) => {
  const { options, pub, root } = setup(t)
  const baseline = path.join(root, 'baseline.cjs'),
    fixtures = path.join(root, 'fixtures.json')
  fs.writeFileSync(baseline, 'exports.twice=n=>2*n')
  fs.writeFileSync(fixtures, '[[2],[3]]')
  const meta = await build({
    ...options,
    gate: { baseline, fixtures, exportName: 'twice', maxOverhead: 10000 },
  })
  assert.equal(meta.measurement.fixtures, 2)
  assert.equal(meta.integrity, 'continuous')
  assert.deepEqual(verify(options.out, pub, { guard: true }), meta)
  const run = () =>
    spawnSync(process.execPath, [...flags, '-p', 'require("./").twice(21)'], {
      cwd: options.out,
      encoding: 'utf8',
      timeout: 5000,
    })
  const ok = run()
  assert.equal(ok.status, 0, ok.stderr)
  assert.equal(ok.stdout.trim(), '42')
  for (const file of [
    'manifest.json',
    'module.v8',
    'package.json',
    'signature.bin',
    'index.cjs',
  ]) {
    const p = path.join(options.out, file)
    const bytes = fs.readFileSync(p)
    fs.appendFileSync(p, ' ')
    const failed = run()
    assert.equal(failed.status, 78, file + ' ' + failed.stderr)
    assert.equal(failed.stdout, '')
    fs.writeFileSync(p, bytes)
  }
})

test('live guard defaults to bytecode and can be explicitly disabled', async (t) => {
  const { options, pub } = setup(t)
  await assert.rejects(
    build({ ...options, mode: 'portable', guard: true }),
    /bytecode/,
  )
  await assert.rejects(build({ ...options, guard: 'false' }), /boolean/)
  await build({ ...options, guard: false })
  assert.throws(() => verify(options.out, pub, { guard: true }), /continuous/)
})

test(
  'live bytecode guard stops on any release change, including a missed event',
  { timeout: 30000 },
  async (t) => {
    const { options, root } = setup(t)
    await build(options)
    for (const file of [
      'module.v8',
      'index.cjs',
      'manifest.json',
      'signature.bin',
      'package.json',
      'extra',
      'missed',
    ]) {
      const dir = path.join(root, 'copy-' + file)
      fs.cpSync(options.out, dir, { recursive: true })
      const args =
        file === 'missed'
          ? [
              '-e',
              `require('node:fs').watch=()=>new (require('node:events').EventEmitter)()
        require('./')
        console.log('ready')
        setInterval(()=>{},1000)`,
            ]
          : ['index.cjs']
      const child = spawn(process.execPath, [...flags, ...args], {
        cwd: dir,
        timeout: 6000,
      })
      const closed = once(child, 'close')
      try {
        const [ready] = await Promise.race([
          once(child.stdout, 'data'),
          closed.then(() => {
            throw Error('startup failed')
          }),
        ])
        assert.equal(ready.toString().trim(), 'ready')
        if (file === 'module.v8' || file === 'missed') {
          const p = path.join(dir, 'module.v8')
          const bytes = fs.readFileSync(p)
          bytes[bytes.length - 1] ^= 1
          fs.writeFileSync(p, bytes)
        } else if (file === 'package.json') fs.unlinkSync(path.join(dir, file))
        else fs.appendFileSync(path.join(dir, file), ' ')
        assert.equal((await closed)[0], 78, file)
      } finally {
        child.kill()
        await closed
      }
    }
  },
)

test('a delayed directory rename checks the inventory before stopping the process', async (t) => {
  const { options } = setup(t)
  await build(options)
  const code = `
 const fs=require('node:fs')
 let change
 fs.watch=(root,opts,fn)=>{change=fn;return new (require('node:events').EventEmitter)()}
 require('./')
 change('rename','release')
 console.log('unchanged')
 fs.writeFileSync('unexpected','x')
 change('rename','release')
 `
  const result = spawnSync(process.execPath, [...flags, '-e', code], {
    cwd: options.out,
    encoding: 'utf8',
    timeout: 5000,
  })
  assert.equal(result.stdout.trim(), 'unchanged')
  assert.equal(result.status, 78)
})
