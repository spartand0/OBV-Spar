'use strict'
// Application templates and generated runtime code are covered by ADDITIONAL-PERMISSION.md.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { build, verify, keygen } = require('./index.cjs')
const { digest } = require('./signatures.cjs')
const version = require('../package.json').version

function init(dir) {
  const dest = path.resolve(dir)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  try {
    fs.mkdirSync(dest)
  } catch (err) {
    if (err.code === 'EEXIST')
      throw Error('Choose a new starter directory. Already exists: ' + dest)
    throw err
  }
  try {
    fs.mkdirSync(path.join(dest, 'vendor'))
    for (const name of ['index.ts', 'policy.json', 'vendor/fees.ts'])
      fs.copyFileSync(
        path.join(__dirname, '../examples/starter', name),
        path.join(dest, name),
        fs.constants.COPYFILE_EXCL,
      )
    fs.writeFileSync(
      path.join(dest, '.gitignore'),
      'keys/\n*.pem\nclient/\nreceipt.json\n',
      { flag: 'wx' },
    )
  } catch (err) {
    fs.rmSync(dest, { force: true, recursive: true })
    throw err
  }
}

async function demo() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'obv-proof-'))
  try {
    const keys = path.join(temp, 'keys')
    keygen(keys)
    const privateKey = fs.readFileSync(path.join(keys, 'signing.pem'))
    const publicKey = fs.readFileSync(path.join(keys, 'verify.pem'))
    const inputs = [],
      outputs = []
    const fees = [
      125, 125, 125, 125, 150, 150, 150, 150, 175, 175, 175, 175, 200, 200, 200,
      200,
    ]
    for (const implementation of ['formula', 'table']) {
      const dir = path.join(temp, implementation)
      init(dir)
      const file = path.join(dir, 'vendor/fees.ts')
      if (implementation === 'table')
        fs.writeFileSync(
          file,
          'const charges=' +
            JSON.stringify(fees) +
            '\nexport function fee(units: number) { return charges[units] }\n',
        )
      inputs.push(digest(fs.readFileSync(file)))
      const out = path.join(dir, 'client')
      await build({
        entry: path.join(dir, 'index.ts'),
        policy: path.join(dir, 'policy.json'),
        out,
        privateKey,
        customer: 'demo',
        mode: 'portable',
      })
      const meta = verify(out, publicKey, { customer: 'demo' })
      assert.equal(meta.isolation.rows, fees.length)
      const api = require(out)
      assert.deepEqual(Object.keys(api), ['quote'])
      for (const [i, cents] of fees.entries())
        assert.deepEqual(api.quote(i), { cents })
      for (const x of [-1, 16, 0.5, '6'])
        assert.throws(() => api.quote(x), RangeError)
      outputs.push(
        Object.fromEntries(
          fs
            .readdirSync(out)
            .sort()
            .map((f) => [f, digest(fs.readFileSync(path.join(out, f)))]),
        ),
      )
    }
    assert.notEqual(inputs[0], inputs[1])
    assert.deepEqual(outputs[0], outputs[1])
    return {
      sources: inputs,
      matchedInputs: fees.length,
      identical: true,
      files: outputs[0],
      example: { cents: fees[6] },
    }
  } finally {
    fs.rmSync(temp, { force: true, recursive: true })
  }
}
function doctor() {
  const rust = spawnSync('rustc', ['--version'], {
    encoding: 'utf8',
    timeout: 8000,
  })
  const tar = spawnSync('tar', ['--version'], {
    encoding: 'utf8',
    timeout: 8000,
  })
  const esbuild = require('esbuild')
  esbuild.transformSync('const check: number = 1', { loader: 'ts' })
  return {
    version,
    target: [process.platform, process.arch, process.versions.node].join('-'),
    esbuild: esbuild.version,
    bytecode: [22, 24].includes(Number(process.versions.node.split('.')[0])),
    rustc: rust.status === 0 ? rust.stdout.trim() : null,
    tar: tar.status === 0 ? tar.stdout.split('\n')[0] : null,
  }
}
module.exports = { demo, init, doctor }
