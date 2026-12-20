'use strict'
const { spawnSync } = require('node:child_process')
const path = require('node:path')
// Reuse compiler bytes within one trusted CI process, never across workspaces.
let cachedCore
function compileCore(dir) {
  const binary = path.join(dir, 'obv-compiler')
  const fs = require('node:fs')
  if (cachedCore) {
    fs.writeFileSync(binary, cachedCore, { mode: 0o700, flag: 'wx' })
    return
  }
  const result = spawnSync(
    'rustc',
    [
      '--edition=2021',
      '-O',
      path.join(__dirname, '../rust/main.rs'),
      '-o',
      binary,
    ],
    {
      cwd: dir,
      encoding: 'utf8',
      timeout: 60000,
    },
  )
  if (result.error?.code === 'ENOENT')
    throw Error(
      'Editions A–D require rustc and a system linker on PATH. Run obv-spar doctor to check your setup.',
    )
  if (result.error || result.status !== 0)
    throw (
      result.error ||
      Error('Rust compiler build failed: ' + result.stderr.slice(-800))
    )
  cachedCore = fs.readFileSync(binary)
}
function run(input, edition, seed, dir = process.cwd()) {
  const result = spawnSync(
    path.resolve(dir, 'obv-compiler'),
    [edition, String(seed)],
    { input, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: 60000 },
  )
  if (result.status !== 0) throw Error('Rust backend failed')
  return result.stdout
}
function compile(spec, operations, stats, dir) {
  return require('./layouts.cjs').compile(
    spec,
    operations,
    stats,
    (input, edition, seed) => run(input, edition, seed, dir),
  )
}
module.exports = { compile, compileCore }
