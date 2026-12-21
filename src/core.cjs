'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const root = path.resolve(__dirname, '../rust')
const binary = path.join(root, 'backend.wasm')

// Release tarballs include the planner. Only a source checkout builds it.
function compile() {
  execFileSync(
    'cargo',
    [
      'build',
      '--offline',
      '--locked',
      '--lib',
      '--release',
      '--target',
      'wasm32-unknown-unknown',
      '--target-dir',
      'target',
    ],
    { cwd: root, stdio: 'inherit' },
  )
  const tmp = binary + '.' + process.pid
  fs.copyFileSync(
    path.join(root, 'target/wasm32-unknown-unknown/release/obv_spar.wasm'),
    tmp,
  )
  fs.renameSync(tmp, binary)
}
if (require.main === module) compile()

let core
function execute(command, data) {
  if (!core) {
    if (!fs.existsSync(binary)) {
      try {
        compile()
      } catch (cause) {
        throw Error(
          'Run npm run build:compiler from a prepared checkout. See docs/backend.md. ' +
            cause.message,
        )
      }
    }
    core = new WebAssembly.Module(fs.readFileSync(binary))
  }
  // One isolated instance per pass keeps memory bounded between builds.
  const wasm = new WebAssembly.Instance(core).exports
  const input = Buffer.from(
    JSON.stringify(data, (_, v) =>
      typeof v === 'bigint' ? String(v) + 'n' : v,
    ),
  )
  const start = wasm.reserve(input.length)
  new Uint8Array(wasm.memory.buffer, start, input.length).set(input)
  const ptr = wasm.compile(command)
  const result = JSON.parse(
    Buffer.from(wasm.memory.buffer, ptr, wasm.size()).toString('utf8'),
  )
  if (result.error) throw Error(result.error)
  return result
}
module.exports = {
  plan: (data) => execute(0, data),
  select: (policy, probes, rows) => execute(1, [policy, probes, rows]),
  compare: (data, budget = 0) => execute(2, [data, budget]),
}
