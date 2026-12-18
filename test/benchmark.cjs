'use strict'
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { build, keygen } = require('..')

// Two workloads built by the same compiler: the original numeric kernel and a
// pure function drawn from the larger multi-module example application. Each is
// gated against a trusted runnable baseline and reported per mode.
const workloads = [
  {
    name: 'signal.energy',
    entry: path.join(__dirname, '../examples/signal.ts'),
    baseline: path.join(__dirname, '../examples/reference.cjs'),
    exportName: 'energy',
    modes: [
      ['portable', 'cjs'],
      ['portable', 'esm'],
      ['bytecode', 'cjs'],
    ],
    fixtures: Array.from({ length: 128 }, (_, i) => [
      Array.from({ length: 512 }, (_, j) => Math.sin(i + j)),
      0.5 + (i % 7),
    ]),
  },
  {
    name: 'app.netPosition',
    entry: path.join(__dirname, '../examples/app/index.ts'),
    baseline: path.join(__dirname, '../examples/app/reference.cjs'),
    exportName: 'netPosition',
    // The app ships a require.main CLI entry, so it is a Node CommonJS module.
    modes: [
      ['portable', 'cjs'],
      ['bytecode', 'cjs'],
    ],
    fixtures: Array.from({ length: 128 }, (_, i) => [
      Array.from({ length: 256 }, (_, j) => ((i + j) % 97) - 48),
      1 + (i % 4) * 0.25,
    ]),
  },
]

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obv-perf-'))
  try {
    const keys = path.join(dir, 'keys')
    keygen(keys)
    const privateKey = fs.readFileSync(path.join(keys, 'signing.pem'))
    for (const workload of workloads) {
      const fixtures = path.join(dir, workload.name + '.json')
      fs.writeFileSync(fixtures, JSON.stringify(workload.fixtures))
      for (const [mode, format] of workload.modes) {
        const result = await build({
          entry: workload.entry,
          privateKey,
          out: path.join(dir, workload.name + '-' + mode + format),
          mode,
          format,
          gate: {
            baseline: workload.baseline,
            fixtures,
            exportName: workload.exportName,
            maxOverhead: 1e6,
          },
        })
        const { maxOverhead, ...data } = result.measurement
        console.log(
          JSON.stringify({
            workload: workload.name,
            mode,
            format,
            ...data,
            withinFivePercent: data.overhead <= 5,
          }),
        )
      }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
