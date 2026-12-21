'use strict'
// Short, offline smoke test. Only the --save option retains signed archives.
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const assert = require('node:assert/strict')
const { parseArgs } = require('node:util')
const { performance } = require('node:perf_hooks')
const start = performance.now()
const current = require('..')
const { values: args } = parseArgs({
  options: {
    compare: { type: 'string' },
    save: { type: 'string' },
    report: { type: 'string' },
  },
})
const control = args.compare && require(path.resolve(args.compare))
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'obv-quick-'))
const customer = 'demo'
const target = [process.platform, process.arch, process.versions.node].join('-')
const rounds = 9,
  batch = 16384
const report = { target, rounds, batch, projects: [] }
function median(samples) {
  const sorted = [...samples].sort((a, b) => a - b)
  return sorted[sorted.length >> 1]
}
function timed(entries, inputs, call) {
  // Deterministic input order. Rotate the first implementation on each round.
  const samples = entries.map(() => [])
  const pool = Array.from(
    { length: 4096 },
    (_, i) => inputs[(Math.imul(i + 11, 2654435761) >>> 0) % inputs.length],
  )
  let ref
  for (let r = -3; r < rounds; r++)
    for (let j = 0; j < entries.length; j++) {
      const i = (j + r + entries.length) % entries.length
      const fn = entries[i].fn
      let sum = 0
      const t = performance.now()
      for (let k = 0; k < batch; k++) sum += call(fn, pool[k & 4095])
      const ns = ((performance.now() - t) * 1e6) / batch
      ref ??= sum
      assert.equal(sum, ref)
      if (r >= 0) samples[i].push(ns)
    }
  return entries.map(({ fn, ...info }, i) => ({
    ...info,
    nsPerCall: +median(samples[i]).toFixed(2),
    samplesNs: samples[i].map((n) => +n.toFixed(2)),
  }))
}
async function run(name, keys) {
  const sensor = name === 'sensor',
    dir = path.resolve(__dirname, '../examples', name)
  const method = sensor ? 'inspect' : 'quote'
  const entry = path.join(dir, sensor ? 'full.ts' : 'index.js')
  const reference = path.join(root, name + '.cjs')
  require('esbuild').buildSync({
    entryPoints: [entry],
    bundle: true,
    platform: 'node',
    outfile: reference,
  })
  const oracle = require(reference)[method]
  const input = []
  const axes = Object.values(
    require(path.join(dir, 'base.json')).modules[0].functions,
  )[0]
  function expand(a) {
    if (a.length === axes.length) {
      input.push(a)
      return
    }
    const axis = axes[a.length]
    if (Array.isArray(axis)) {
      for (const v of axis) expand([...a, v])
    } else for (let v = axis.min; v <= axis.max; v++) expand([...a, v])
  }
  expand([])
  const expected = input.map((a) => oracle(...a))
  const entries = [{ label: 'source', fn: oracle }]
  for (const e of [...(control ? ['base'] : []), 'A', 'B', 'C', 'D']) {
    const prev = e === 'base',
      edition = prev ? 'D' : e
    const compiler = prev ? control : current,
      out = path.join(root, name + e)
    const label = prev
      ? '0.6 D'
      : require('../package.json').version + ' ' + edition
    let assessment
    const t = performance.now()
    const manifest = await compiler.build({
      entry:
        sensor && ['A', 'D'].includes(e) ? path.join(dir, 'index.ts') : entry,
      customer,
      edition,
      out,
      policy: path.join(dir, e + '.json'),
      privateKey: fs.readFileSync(path.join(keys, 'signing.pem')),
      expose: prev ? [method] : undefined,
      onAssessment: (r) => {
        assessment = r
      },
    })
    const buildMs = Math.round(performance.now() - t)
    const publicKey = fs.readFileSync(path.join(keys, 'verify.pem'))
    compiler.verify(out, publicKey, { customer })
    assert.equal(
      manifest.version,
      prev ? '0.6.0' : require('../package.json').version,
    )
    assert.equal(manifest.isolation.rows, input.length)
    assert.ok(!JSON.stringify(manifest).includes('disclosures'))
    const api = require(out),
      fn = api[method]
    if (edition === 'B' || edition === 'D')
      assert.deepEqual(Object.keys(api), [method])
    if (!prev && ['C', 'D'].includes(edition)) {
      assert.equal(
        assessment.disclosures[0].findings[0].signal,
        sensor ? 'partial' : 'direct',
      )
    }
    if (sensor && ['A', 'D'].includes(e)) {
      const q = assessment.modules[0][0].projection
      assert.equal(q.originalClasses, 5)
      assert.equal(q.emittedClasses, 3)
      assert.ok(q.emittedBoundaries < q.originalBoundaries)
    }
    for (let i = 0; i < input.length; i++) {
      const result = fn(...input[i]),
        key = sensor ? 'action' : 'net'
      if (result[key] !== expected[i][key] || Object.keys(result).length !== 1)
        assert.deepEqual(result, expected[i])
    }
    assert.throws(() => fn(...input[0].slice(0, -1), -1), RangeError)
    let archiveBytes
    if (args.save && !prev) {
      const file = path.join(args.save, edition + '-' + name + '.tgz')
      compiler.archive({ entry: out, out: file, customer, publicKey, target })
      archiveBytes = fs.statSync(file).size
    }
    entries.push({
      label,
      fn,
      buildMs,
      bytes: fs.statSync(path.join(out, 'module.v8')).size,
      archiveBytes,
      assessment,
    })
  }
  const results = timed(
    entries,
    input,
    sensor
      ? (fn, a) => fn(a[0], a[1], a[2]).action.charCodeAt(0)
      : (fn, a) => fn(a[0], a[1], a[2], a[3]).net,
  )
  report.projects.push({ name, inputs: input.length, results })
  console.log(name, input.length, 'inputs per release')
  console.table(
    results.map(({ label, nsPerCall, bytes, buildMs }) => ({
      label,
      nsPerCall,
      bytes,
      buildMs,
    })),
  )
}
async function main() {
  const keys = path.join(root, 'keys')
  current.keygen(keys)
  if (args.save) {
    fs.mkdirSync(args.save, { recursive: false })
    fs.copyFileSync(
      path.join(keys, 'verify.pem'),
      path.join(args.save, 'verify.pem'),
    )
  }
  await run('sensor', keys)
  await run('freight', keys)
  report.durationMs = Math.round(performance.now() - start)
  if (args.report)
    fs.writeFileSync(args.report, JSON.stringify(report, null, 2) + '\n', {
      flag: 'wx',
    })
  console.log('Passed in', report.durationMs, 'ms')
}
// Keep guarded releases intact until the benchmark process exits.
process.on('exit', () => fs.rmSync(root, { recursive: true, force: true }))
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
