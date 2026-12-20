'use strict'
// CI only. Inputs and expected private values never enter the client bundle.
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { analyze, validate } = require('./probes.cjs')
function check(entry, flags, suites) {
  validate(suites)
  const p = spawnSync(
    process.execPath,
    [...flags, '--no-addons', __filename, entry],
    {
      input: JSON.stringify(suites),
      encoding: 'utf8',
      timeout: 10000,
      stdio: ['pipe', 'ignore', 'pipe', 'pipe'],
      env: { NODE_OPTIONS: '', NODE_COMPILE_CACHE: '' },
    },
  )
  if (p.status !== 0 || !p.output[3])
    throw Error(
      'Disclosure evaluation failed. Check export and fixture arguments.',
    )
  return JSON.parse(p.output[3])
}
if (require.main === module)
  (async () => {
    const m = await import(
      require('node:url').pathToFileURL(path.resolve(process.argv[2])).href
    )
    const api = path.extname(process.argv[2]) === '.cjs' ? m.default : m
    const results = JSON.parse(fs.readFileSync(0, 'utf8')).map((s) =>
      analyze(api, s),
    )
    fs.writeFileSync(3, JSON.stringify(results))
  })().catch(() => {
    process.exitCode = 1
  })
module.exports = { check, validate, analyze }
