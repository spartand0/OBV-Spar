'use strict'
// Use a dedicated target Node process. Never execute the customer's module at build time.
const vm = require('node:vm')
const fs = require('node:fs')
const { cachedDataVersionTag } = require('node:v8')
const source = fs.readFileSync(0, 'utf8')
const wrapped =
  '(function(exports,require,module,__filename,__dirname){\n' + source + '\n})'
const cache = new vm.Script(wrapped, {
  filename: 'obv-spar.cjs',
}).createCachedData()
const target = {
  node: process.versions.node,
  v8: process.versions.v8,
  platform: process.platform,
  arch: process.arch,
  tag: cachedDataVersionTag(),
  length: wrapped.length,
}
fs.writeFileSync(process.argv[2], cache, { flag: 'wx' })
process.stdout.write(JSON.stringify(target))
