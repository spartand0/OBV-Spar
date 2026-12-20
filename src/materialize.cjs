'use strict'
// Runs only on the build machine, in a separate process for trusted vendor code.
// Generates closed tables for bounded functions and deterministic transducers.
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { generate, PolicyError } = require('./engine.cjs')
async function main() {
  const spec = JSON.parse(fs.readFileSync('spec.json', 'utf8'))
  const api = require(path.resolve('vendor.cjs'))
  if (spec.outcomesOnly) {
    let tables
    if (spec.counterfactuals) {
      const result = require('./counterfactual.cjs').synthesize(spec, api)
      tables = result.tables
      fs.writeFileSync('assessment.json', JSON.stringify(result.reports), {
        flag: 'wx',
        mode: 0o600,
      })
    } else tables = require('./outcomes.cjs').observe(spec, api)
    fs.writeFileSync('outcomes.json', JSON.stringify(tables), {
      flag: 'wx',
      mode: 0o600,
    })
    return
  }
  const { code, stats, checks } = generate(
    spec,
    api,
    require('./editions.cjs').compile,
  )
  const file = path.resolve('public.mjs')
  fs.writeFileSync(file, code, { flag: 'wx' })
  const target = await import(pathToFileURL(file).href)
  for (const check of checks) check(target)
  fs.writeFileSync('stats.json', JSON.stringify(stats), { flag: 'wx' })
}
// Never forward vendor diagnostics or returned data into the public release.
if (require.main === module)
  main().catch((e) => {
    const message =
      e instanceof PolicyError ? e.message : 'Vendor evaluation failed'
    console.error(message)
    process.exitCode = 1
  })
