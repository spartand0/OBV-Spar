'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path'),
  fs = require('node:fs'),
  os = require('node:os')
const { execFileSync, spawnSync } = require('node:child_process')
const bin = path.resolve(__dirname, '../src/cli.cjs')
function sandbox(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'obv starter '))
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }))
  const cli = (...args) =>
    execFileSync(process.execPath, [bin, ...args], { encoding: 'utf8', cwd })
  const file = (n) => path.join(cwd, n)
  return { cwd, cli, file }
}
test('demo compares the complete signed releases and leaves no project files', (t) => {
  const { cwd, cli } = sandbox(t)
  const r = JSON.parse(cli('demo', '--json'))
  assert.notEqual(...r.sources)
  assert.equal(r.identical, true)
  assert.equal(r.matchedInputs, 16)
  assert.equal(r.example.cents, 150)
  assert.deepEqual(Object.keys(r.files), [
    'index.cjs',
    'manifest.json',
    'package.json',
    'signature.bin',
  ])
  assert.deepEqual(fs.readdirSync(cwd), [])
})
test('starter is buildable outside the project, including paths with spaces', (t) => {
  const { file, cli, cwd } = sandbox(t)
  cli('init', 'my fees')
  const target = file('my fees/vendor/fees.ts')
  const before = fs.readFileSync(target)
  const second = spawnSync(process.execPath, [bin, 'init', 'my fees'], {
    cwd,
    encoding: 'utf8',
  })
  assert.notEqual(second.status, 0)
  assert.match(second.stderr, /Already exists/)
  assert.deepEqual(fs.readFileSync(target), before)
  cli('keygen', 'nested/keys')
  cli(
    'build',
    'my fees/index.ts',
    '--policy',
    'my fees/policy.json',
    '--mode',
    'portable',
    '--key',
    'nested/keys/signing.pem',
    '--out',
    'client',
  )
  cli('verify', 'client', '--public-key', 'nested/keys/verify.pem')
  assert.deepEqual(require(file('client')).quote(6), { cents: 150 })
  assert.throws(() => require(file('client')).quote(16), RangeError)
})
test('doctor reports optional tools without requiring them for the demo', (t) => {
  const { cli, cwd } = sandbox(t)
  assert.equal(cli('-v').trim(), require('../package.json').version)
  const report = JSON.parse(
    execFileSync(process.execPath, [bin, 'doctor', '--json'], {
      cwd,
      env: { ...process.env, PATH: cwd },
    }),
  )
  assert.equal(report.rustc, null)
  assert.equal(report.tar, null)
  assert.match(report.target, new RegExp(process.platform))
})
test('reject a nested sealed destination without creating a directory in the input', (t) => {
  const { cli, file } = sandbox(t)
  cli('keygen', 'keys')
  fs.mkdirSync(file('app'))
  assert.throws(
    () =>
      require('..').seal({
        entry: file('app'),
        out: file('app/new/out'),
        privateKey: fs.readFileSync(file('keys/signing.pem')),
      }),
    /outside/,
  )
  assert.deepEqual(fs.readdirSync(file('app')), [])
})
