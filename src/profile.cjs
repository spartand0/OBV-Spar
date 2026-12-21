'use strict'
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const [base, candidate, probes, report] = process.argv.slice(2)
const rows = JSON.parse(fs.readFileSync(probes, 'utf8'))
let sink = 0
function run({ module: file, export: name, inputs }) {
  const pair = [base, candidate].map((dir) => {
    const target = path.resolve(dir, file)
    if (!target.startsWith(dir + path.sep)) throw Error('Invalid probe path')
    const api = require(target)
    if (!Object.hasOwn(api, name) || typeof api[name] !== 'function')
      throw Error('Expected a named function in ' + file)
    return api[name]
  })
  assert.equal(pair[0].length, pair[1].length, 'Arity changed in ' + file)
  for (const args of inputs) {
    const outputs = pair.map((fn) => {
      const copy = structuredClone(args)
      const value = fn(...copy)
      if (typeof value?.then === 'function')
        throw Error('Async probe unsupported')
      assert.deepStrictEqual(copy, args, 'Probe modified input in ' + file)
      return value
    })
    assert.deepStrictEqual(
      outputs[0],
      outputs[1],
      'Output mismatch in ' + file + '#' + name,
    )
  }
  function time(fn, n) {
    let sum = 0
    const start = performance.now()
    for (let i = 0; i < n; i++) {
      const v = fn(...inputs[i % inputs.length])
      sum +=
        typeof v === 'number'
          ? v
          : typeof v === 'string'
            ? v.length
            : Number(Boolean(v))
    }
    const ns = ((performance.now() - start) * 1e6) / n
    sink += sum
    return ns
  }
  for (let i = 0; i < 4; i++) for (const fn of pair) time(fn, 4096)
  const n = Math.min(
    800000,
    Math.max(
      512,
      Math.ceil(15000000 / Math.max(...pair.map((fn) => time(fn, 8192)))),
    ),
  )
  const samples = [[], []]
  for (let i = 0; i < 15; i++) {
    for (const k of i % 2 ? [1, 0] : [0, 1]) samples[k].push(time(pair[k], n))
  }
  return {
    module: file,
    export: name,
    matches: inputs.length,
    callsPerRound: n,
    baselineNs: samples[0],
    candidateNs: samples[1],
  }
}
fs.writeFileSync(report, JSON.stringify(rows.map(run)))
if (typeof sink !== 'number') throw Error('Invalid timing sink')
