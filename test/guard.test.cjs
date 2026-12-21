'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const cp = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { once } = require('node:events')
const { guard, keygen, verifyGuarded } = require('..')

function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const file = (f) => path.join(root, f)
  fs.mkdirSync(file('input/lib'), { recursive: true })
  fs.mkdirSync(file('deps'))
  fs.writeFileSync(file('deps/helper.js'), 'module.exports=2')
  fs.writeFileSync(file('input/lib/cold.js'), 'module.exports=7')
  fs.writeFileSync(file('input/data.json'), '{}')
  fs.writeFileSync(
    file('input/main.cjs'),
    `#!/usr/bin/env node
"use strict"
if((function(){return this})()!==undefined)throw Error('lost strict mode')
if(require.main!==module)throw Error('lost main module')
if(process.argv[2]==='once') console.log("ok")
else {console.log("ready");setInterval(()=>{},1000)}
`,
  )
  keygen(file('keys'))
  const options = {
    entry: file('input'),
    entries: ['main.cjs'],
    out: file('release'),
    dependencies: file('deps'),
    privateKey: fs.readFileSync(file('keys/signing.pem')),
  }
  const receipt = guard(options)
  return {
    file,
    options,
    receipt,
    pub: fs.readFileSync(file('keys/verify.pem')),
  }
}
test('guard accepts an intact tree, including CLI arguments and direct startup', (t) => {
  const { file, options, receipt, pub } = setup(t)
  assert.equal(receipt.modules, 2)
  assert.equal(verifyGuarded(options.out, pub, { pin: receipt.pin }).modules, 2)
  assert.throws(() => verifyGuarded(options.out, pub, { pin: 'wrong' }))
  for (const args of [
    ['guard.cjs', 'main.cjs', 'once'],
    ['app/main.cjs', 'once'],
  ]) {
    const p = cp.spawnSync(process.execPath, args, {
      cwd: options.out,
      timeout: 8000,
      encoding: 'utf8',
    })
    assert.equal(p.status, 0, p.stderr)
    assert.equal(p.stdout.trim(), 'ok')
  }
  for (const target of [
    'app/data.json',
    'signature.bin',
    'manifest.json',
    'app/main.cjs',
    'node_modules/helper.js',
  ]) {
    const name = file('release/' + target),
      bytes = fs.readFileSync(name)
    fs.appendFileSync(name, ' ')
    assert.throws(() => verifyGuarded(options.out, pub))
    const p = cp.spawnSync(
      process.execPath,
      ['guard.cjs', 'main.cjs', 'once'],
      { cwd: options.out, timeout: 5000 },
    )
    assert.equal(p.status, 78)
    assert.equal(p.stdout.length, 0)
    fs.writeFileSync(name, bytes)
  }
})
for (const [label, change] of Object.entries({
  peer: (f) => fs.appendFileSync(f('app/lib/cold.js'), ' '),
  asset: (f) => fs.rmSync(f('app/data.json')),
  extra: (f) => fs.writeFileSync(f('app/new.js'), ''),
  replace: (f) => fs.renameSync(f('app/data.json'), f('app/lib/cold.js')),
  dependency: (f) => fs.appendFileSync(f('node_modules/helper.js'), ' '),
  signature: (f) => fs.appendFileSync(f('signature.bin'), ' '),
  launcher: (f) => fs.appendFileSync(f('guard.cjs'), ' '),
  link: (f) => fs.symlinkSync('data.json', f('app/link')),
})) {
  test('live shutdown on ' + label, { timeout: 14000 }, async (t) => {
    const { options } = setup(t)
    const child = cp.spawn(process.execPath, ['app/main.cjs'], {
      cwd: options.out,
      timeout: 11000,
    })
    t.after(() => child.kill())
    const closed = once(child, 'close')
    const [ready] = await once(child.stdout, 'data')
    assert.equal(ready.toString().trim(), 'ready')
    change((p) => path.join(options.out, p))
    assert.equal((await closed)[0], 78)
  })
}
test('refuse links outside dependencies', (t) => {
  const { file, options } = setup(t)
  fs.symlinkSync(file('keys/signing.pem'), file('deps/secret'))
  assert.throws(
    () => guard({ ...options, out: file('another') }),
    /Invalid dependency link/,
  )
  assert(!fs.existsSync(file('another')))
})

test('one remaining guarded module detects 99 replaced modules in a copied application', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-copy-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const p = (name) => path.join(root, name)
  fs.mkdirSync(p('app'))
  fs.writeFileSync(
    p('app/00.js'),
    "console.log('ready');setInterval(()=>{},1000)",
  )
  for (let i = 1; i < 100; i++) {
    fs.writeFileSync(
      p('app/' + String(i).padStart(2, '0') + '.js'),
      'module.exports=' + i,
    )
  }
  keygen(p('keys'))
  const meta = guard({
    entry: p('app'),
    entries: ['00.js'],
    out: p('signed'),
    privateKey: fs.readFileSync(p('keys/signing.pem')),
  })
  assert.equal(meta.modules, 100)
  fs.cpSync(p('signed'), p('copy'), { recursive: true })
  // Directly start the sole original module. None of the others is imported.
  const child = cp.spawn(process.execPath, ['app/00.js'], {
    cwd: p('copy'),
    timeout: 12000,
  })
  t.after(() => child.kill())
  const closed = once(child, 'close')
  const [ready] = await once(child.stdout, 'data')
  assert.equal(ready.toString().trim(), 'ready')
  for (let i = 1; i < 100; i++)
    fs.writeFileSync(
      p('copy/app/' + String(i).padStart(2, '0') + '.js'),
      'module.exports=' + i + ';',
    )
  assert.equal((await closed)[0], 78)
  assert.deepEqual(
    fs.readFileSync(p('copy/app/00.js')),
    fs.readFileSync(p('signed/app/00.js')),
  )
  const restarted = cp.spawnSync(process.execPath, ['app/00.js'], {
    cwd: p('copy'),
    timeout: 6000,
  })
  assert.equal(restarted.status, 78)
  assert.equal(restarted.stdout.length, 0)
})

test('fresh deployment: a single original library rejects 99 rewritten modules including main', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-redeploy-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const file = (p) => path.join(root, p)
  fs.mkdirSync(file('input'))
  fs.writeFileSync(file('input/leaf.js'), 'module.exports=42')
  fs.writeFileSync(file('input/main.js'), "console.log(require('./leaf'))")
  for (let i = 1; i <= 98; i++)
    fs.writeFileSync(file('input/' + i + '.js'), 'module.exports=' + i)
  keygen(file('keys'))
  const meta = guard({
    entry: file('input'),
    entries: ['main.js'],
    out: file('supplier'),
    privateKey: fs.readFileSync(file('keys/signing.pem')),
  })
  assert.equal(meta.modules, 100)
  fs.cpSync(file('supplier'), file('clean'), { recursive: true })
  const start = (dir) =>
    cp.spawnSync(process.execPath, ['app/main.js'], {
      cwd: file(dir),
      timeout: 8000,
      encoding: 'utf8',
    })
  assert.equal(start('clean').stdout.trim(), '42')
  // Create a new directory before starting this copy. No existing monitor is running.
  fs.mkdirSync(file('rebuilt/app'), { recursive: true })
  for (const filename of [
    'guard.cjs',
    'manifest.json',
    'signature.bin',
    'app/leaf.js',
  ])
    fs.copyFileSync(file('supplier/' + filename), file('rebuilt/' + filename))
  for (let i = 1; i <= 98; i++)
    fs.writeFileSync(
      file('rebuilt/app/' + i + '.js'),
      'module.exports=' + (i + 100),
    )
  fs.writeFileSync(
    file('rebuilt/app/main.js'),
    "const result=require('./leaf');console.log('up',result)",
  )
  for (const change of [
    'rebuilt',
    'single trailing space',
    'replaced launcher',
    'absent launcher',
  ]) {
    if (change === 'single trailing space')
      fs.appendFileSync(file('rebuilt/app/leaf.js'), ' ')
    if (change === 'replaced launcher')
      fs.copyFileSync(file('supplier/app/leaf.js'), file('rebuilt/app/leaf.js'))
    if (change === 'replaced launcher')
      fs.writeFileSync(file('rebuilt/guard.cjs'), 'module.exports=function(){}')
    if (change === 'absent launcher') fs.unlinkSync(file('rebuilt/guard.cjs'))
    const p = start('rebuilt')
    assert.equal(p.status, 78, change + ' ' + p.stderr)
    assert.equal(p.stdout, '')
  }
})
