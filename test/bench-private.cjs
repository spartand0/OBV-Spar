'use strict'
// Compare the same vendor TS API compiled with and without the policy.
// Time warmed, direct calls with result checksums, including caller loop overhead.
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')
const { execFileSync } = require('node:child_process')
const assert = require('node:assert/strict')
const { build, keygen, flags } = require('..')
const median = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)]
function worker(dir) {
  const t = performance.now()
  const { adjust, monitor } = require(dir)
  const loadMs = performance.now() - t
  const events = [
    'tick',
    'overload',
    'tick',
    'overload',
    'overload',
    'tick',
    'reset',
    'tick',
  ]
  const step = monitor()
  let checksum = 0
  function measure(fn) {
    const times = []
    for (let i = 0; i < 19; i++) {
      const start = performance.now()
      checksum += fn()
      if (i >= 6) times.push((1e6 * (performance.now() - start)) / 131072)
    }
    return median(times)
  }
  const adjustNs = measure(() => {
    let sum = 0
    for (let j = 0; j < 131072; j++)
      sum += adjust(j & 1023, j & 1024 ? 'compact' : 'wide')
    return sum
  })
  const eventNs = measure(() => {
    let sum = 0
    for (let j = 0; j < 131072; j++)
      sum += step(events[j % events.length]).length
    return sum
  })
  console.log(JSON.stringify({ adjustNs, eventNs, loadMs, checksum }))
}
async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'obv-timing-'))
  try {
    keygen(path.join(tmp, 'keys'))
    const root = path.resolve(__dirname, '../examples/device')
    const samples = { original: [], policy: [] }
    for (const name of Object.keys(samples)) {
      await build({
        entry: path.join(root, 'client.ts'),
        out: path.join(tmp, name),
        privateKey: fs.readFileSync(path.join(tmp, 'keys/signing.pem')),
        policy: name === 'policy' ? path.join(root, 'policy.json') : undefined,
      })
    }
    for (let j = 0; j < 9; j++) {
      const order = Object.keys(samples)
      if (j % 2) order.reverse()
      for (const name of order) {
        samples[name].push(
          JSON.parse(
            execFileSync(
              process.execPath,
              [...flags, __filename, path.join(tmp, name)],
              { encoding: 'utf8' },
            ),
          ),
        )
      }
    }
    assert.equal(
      new Set(
        Object.values(samples)
          .flat()
          .map((row) => row.checksum),
      ).size,
      1,
    )
    const summary = {}
    for (const name in samples) {
      summary[name] = Object.fromEntries(
        ['adjustNs', 'eventNs', 'loadMs'].map((field) => [
          field,
          median(samples[name].map((row) => row[field])),
        ]),
      )
    }
    console.log(
      JSON.stringify(
        {
          node: process.version,
          arch: process.arch,
          platform: process.platform,
          summary,
          samples,
        },
        null,
        2,
      ),
    )
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}
if (process.argv[2]) worker(process.argv[2])
else main()
