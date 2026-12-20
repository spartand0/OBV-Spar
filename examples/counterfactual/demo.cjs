'use strict'
// Run a complete 256-model experiment in disposable directories.
const { build, verify, keygen } = require('../../src/index.cjs')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')
async function demo() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'obv-counterfactual-'))
  const file = (name) => path.join(root, name)
  try {
    fs.mkdirSync(file('vendor'))
    keygen(file('keys'))
    const privateKey = fs.readFileSync(file('keys/signing.pem'))
    const publicKey = fs.readFileSync(file('keys/verify.pem'))
    const names = Array.from({ length: 256 }, (_, i) => 'calibration' + i)
    const labels = ['idle', 'normal', 'warm', 'hot']
    const variants = names
      .map(
        (name, i) =>
          'export const ' +
          name +
          ' = (x:number) => (x & ~255) + ((x + ' +
          i +
          ') & 255)',
      )
      .join('\n')
    fs.writeFileSync(file('vendor/models.ts'), variants)
    fs.writeFileSync(
      file('vendor/reference.js'),
      'export const band=x=>["idle","normal","warm","hot"][Math.floor(x/256)]',
    )
    async function release(label, models, mode) {
      const source = models ? 'vendor/models.ts' : 'vendor/reference.js'
      const rule = { variants: models, mode }
      if (mode === 'classes') {
        rule.minClasses = 4
        rule.labels = labels.map((value, k) => ({ at: [256 * k], value }))
      }
      const spec = {
        file: source,
        functions: { band: [{ min: 0, max: 1023 }] },
        publicStrings: labels,
        counterfactuals: models ? { band: rule } : undefined,
      }
      const policy = file(label + '.json'),
        out = file(label)
      fs.writeFileSync(
        policy,
        JSON.stringify({ private: ['vendor'], modules: [spec] }),
      )
      let receipt
      await build({
        entry: file(source),
        policy,
        privateKey,
        out,
        outcomesOnly: true,
        onAssessment: (r) => {
          receipt = r.counterfactuals[0]
        },
      })
      verify(out, publicKey, { outcomesOnly: true })
      const api = require(path.join(out, 'index.cjs'))
      for (let x = 0; x < 1024; x++) assert.equal(api.band(x), labels[x >> 8])
      assert.throws(() => api.band(1024), RangeError)
      return {
        receipt,
        files: Object.fromEntries(
          fs
            .readdirSync(out)
            .sort()
            .map((n) => [n, fs.readFileSync(path.join(out, n))]),
        ),
      }
    }
    await assert.rejects(
      release('blocked', names.slice(0, 2), 'exact'),
      /disagree at public input \[0\]/,
    )
    assert(!fs.existsSync(file('blocked')))
    console.log('Exact mode stopped at input 0. No client was published.')
    const a = await release('all', names, 'classes')
    const b = await release('pair', names.slice(0, 2), 'classes')
    const c = await release('reference')
    assert.deepEqual(a.files, b.files)
    assert.deepEqual(a.files, c.files)
    const r = a.receipt
    assert.equal(r.disputed, 1024)
    assert.equal(r.publicValues, 4)
    console.log(
      r.variants +
        ' private models × ' +
        r.inputs +
        ' inputs = ' +
        (r.variants * r.inputs).toLocaleString('en-US') +
        ' evaluations before replay',
    )
    console.log(r.disputed + ' inputs with different raw answers')
    console.log(
      r.rawValues +
        ' distinct raw scores → ' +
        r.publicValues +
        ' public labels',
    )
    console.log(
      'All four files identical across the 256-model build, two-model build and handwritten reference.',
    )
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}
if (require.main === module)
  demo().catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
module.exports = { demo }
