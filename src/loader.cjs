'use strict'
// One initialization per CommonJS module. Export the application's functions directly.
const fs = require('node:fs')
const vm = require('node:vm')
const v8 = require('node:v8')
const crypto = require('node:crypto')
const target = TARGET_METADATA
const { node, v8: engine, arch, platform, tag, length, sha256 } = target
if (
  node !== process.versions.node ||
  engine !== process.versions.v8 ||
  arch !== process.arch ||
  platform !== process.platform ||
  tag !== v8.cachedDataVersionTag()
) {
  throw new Error(
    'Obv-Spar requires Node ' +
      node +
      ' ' +
      platform +
      '/' +
      arch +
      ' with --no-lazy --no-flush-bytecode and matching V8 settings. Rebuild for this target.',
  )
}
// LIVE_GUARD
const cachedData = fs.readFileSync(__dirname + '/module.v8')
if (crypto.createHash('sha256').update(cachedData).digest('hex') !== sha256)
  throw new Error('Obv-Spar bytecode checksum mismatch')
// V8 on tested Node versions accepts same-length placeholder text for eager code.
// This behavior is implementation-specific. Never repair or override rejected cache headers.
const script = new vm.Script(' '.repeat(length), {
  cachedData,
  filename: __filename,
})
if (script.cachedDataRejected)
  throw new Error('Obv-Spar bytecode rejected. Rebuild for this target.')
const start = script.runInThisContext()
if (typeof start !== 'function')
  throw new Error('Obv-Spar bytecode unavailable')
start.call(
  module.exports,
  module.exports,
  require,
  module,
  __filename,
  __dirname,
)
