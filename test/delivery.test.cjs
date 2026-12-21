'use strict'
const test = require('node:test'),
  assert = require('node:assert/strict')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { spawnSync, execFileSync } = require('node:child_process')
const { archive, build, verify, flags, keygen } = require('..')
const { digest } = require('../src/signatures.cjs')
const target = [process.platform, process.arch, process.versions.node].join('-')
const base = path.resolve(__dirname, '..')
function sample(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obv-delivery-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const p = (file) => path.join(dir, file)
  keygen(p('k'))
  const publicKey = fs.readFileSync(p('k/verify.pem'))
  const privateKey = fs.readFileSync(p('k/signing.pem'))
  const options = {
    entry: p('release'),
    out: p('customer.tgz'),
    customer: 'sample',
    target,
    publicKey,
  }
  const compile = {
    entry: path.resolve(base, 'examples/signal.ts'),
    privateKey,
    out: options.entry,
    customer: options.customer,
  }
  return { dir, p, publicKey, options, compile }
}
test('archive refuses source fallback, wrong customer/target, injected file, wrong pin and overwrite', async (t) => {
  const { p, options, compile } = sample(t)
  await build({ ...compile, mode: 'portable', out: p('portable') })
  assert.throws(
    () => archive({ ...options, entry: p('portable') }),
    /requires Node bytecode/,
  )
  await build(compile)
  assert.throws(
    () => archive({ ...options, customer: 'different' }),
    /Customer mismatch/,
  )
  assert.throws(
    () => archive({ ...options, target: 'wrong' }),
    /target mismatch/,
  )
  assert.throws(
    () => archive({ ...options, pin: '0'.repeat(64) }),
    /pin mismatch/,
  )
  fs.writeFileSync(p('release/unexpected.js'), 'console.log(0)')
  assert.throws(() => archive(options), /unexpected/)
  fs.unlinkSync(p('release/unexpected.js'))
  assert(!fs.existsSync(options.out))
  archive(options)
  assert.throws(() => archive(options), /already exists/)
})
test(
  'CI script publishes just a runnable bytecode archive, with no offline build step',
  { skip: process.platform === 'win32' },
  (t) => {
    const { p, dir, options, publicKey } = sample(t)
    const env = {
      PATH: path.dirname(process.execPath) + path.delimiter + process.env.PATH,
      HOME: dir,
      OBV_ENTRY: path.join(base, 'examples/device/client.ts'),
      OBV_POLICY: path.join(base, 'examples/device/policy.json'),
      OBV_CUSTOMER: options.customer,
      OBV_GUARD: '1',
      OBV_TARGET: target,
      OBV_VERIFY_FILE: p('k/verify.pem'),
      OBV_SIGNING_FILE: p('k/signing.pem'),
      OBV_OUT: p('deliver/client.tgz'),
    }
    const run = (overrides) =>
      spawnSync('sh', [path.join(base, 'ci/release.sh')], {
        cwd: dir,
        env: { ...env, ...overrides },
        encoding: 'utf8',
      })
    assert.notEqual(run({ OBV_TARGET: 'wrong' }).status, 0)
    assert.notEqual(run({ OBV_GUARD: 'maybe' }).status, 0)
    keygen(p('other'))
    assert.notEqual(run({ OBV_VERIFY_FILE: p('other/verify.pem') }).status, 0)
    assert(!fs.existsSync(env.OBV_OUT))
    const result = run({})
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(fs.readdirSync(p('deliver')), ['client.tgz'])
    const receipt = JSON.parse(result.stdout)
    assert.equal(receipt.sha256, digest(fs.readFileSync(env.OBV_OUT)))
    assert.deepEqual(receipt.files.sort(), [
      'index.cjs',
      'manifest.json',
      'module.v8',
      'package.json',
      'signature.bin',
    ])
    const client = p('client')
    fs.mkdirSync(client)
    execFileSync('tar', ['-xzf', env.OBV_OUT, '-C', client])
    const meta = verify(client, publicKey, {
      guard: true,
      pin: receipt.pin,
      customer: options.customer,
    })
    assert.equal(meta.isolation.rows, 2048)
    const code =
      'const {adjust,monitor}=require("./");console.log(adjust(128,"compact"),monitor()("tick"))'
    const launch = spawnSync(
      process.execPath,
      [...flags, '--no-addons', '-e', code],
      { cwd: client, env: { HOME: client }, encoding: 'utf8' },
    )
    assert.equal(launch.status, 0, launch.stderr)
    assert.equal(launch.stdout.trim(), '80 ok')
  },
)
