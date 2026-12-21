'use strict'
// Run from the source checkout with Node 22 or 24. No external service required.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const { once } = require('node:events')
const { spawn } = require('node:child_process')
const { performance } = require('node:perf_hooks')
const { build, flags, keygen } = require('..')

const clients = 8
const warmup = 512
// Long enough to include the periodic integrity sweep on the benchmark host.
const requests = 8192
const formats = ['javascript', 'bytecode', 'guarded']
const orders = ['012', '120', '201', '210', '102', '021']
const rounds = orders.length * 2
const median = (data) => {
  const sorted = [...data].sort((a, b) => a - b)
  const i = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[i] : (sorted[i - 1] + sorted[i]) / 2
}

async function trial(dir, format) {
  const agent = new http.Agent({ keepAlive: true, maxSockets: clients })
  const args = format === 'javascript' ? [] : flags
  const start = performance.now()
  const child = spawn(
    process.execPath,
    [...args, path.join(dir, format, 'index.cjs')],
    {
      env: {
        ...process.env,
        PORT: '0',
        NODE_OPTIONS: '',
        NODE_COMPILE_CACHE: '',
      },
      stdio: ['ignore', 'pipe', 'inherit'],
      timeout: 30000,
    },
  )
  const closed = once(child, 'close')
  try {
    const [line] = await Promise.race([
      once(child.stdout, 'data'),
      closed.then(() => {
        throw Error('Server exited before startup')
      }),
    ])
    const startup = performance.now() - start
    const port = new URL(line.toString().trim()).port
    const cases = [0, 15, 10, 20].map((percent, i) => ({
      options: {
        host: '127.0.0.1',
        port,
        agent,
        path: '/discount?members=' + (i & 1) + '&coupons=' + (i >> 1),
      },
      body: JSON.stringify({ percent }),
    }))
    async function load(count, latencies) {
      await Promise.all(
        Array.from({ length: clients }, async (_, client) => {
          for (let i = 0; i < count; i++) {
            const { options, body } = cases[(i + client) % 4]
            const tick = performance.now()
            await new Promise((resolve, reject) => {
              http
                .get(options, (res) => {
                  let text = ''
                  res.setEncoding('utf8')
                  res.on('data', (part) => {
                    text += part
                  })
                  res.once('error', reject)
                  res.once('end', () =>
                    res.statusCode === 200 && text === body
                      ? resolve()
                      : reject(Error('Unexpected response')),
                  )
                })
                .once('error', reject)
            })
            if (latencies) latencies.push(performance.now() - tick)
          }
        }),
      )
    }
    await load(warmup)
    const samples = []
    const begin = performance.now()
    await load(requests, samples)
    const elapsedMs = performance.now() - begin
    const rps = (samples.length * 1000) / elapsedMs
    samples.sort((a, b) => a - b)
    return {
      startupMs: startup,
      rps,
      elapsedMs,
      p50Ms: median(samples),
      p95Ms: samples[Math.ceil(samples.length * 0.95) - 1],
    }
  } finally {
    agent.destroy()
    child.kill()
    await closed
  }
}

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obv-bench-'))
  try {
    keygen(path.join(dir, 'keys'))
    const privateKey = fs.readFileSync(path.join(dir, 'keys/signing.pem'))
    const results = {}
    for (const format of formats) {
      await build({
        entry: path.resolve(__dirname, '../playground/example/src/server.ts'),
        out: path.join(dir, format),
        privateKey,
        mode: format === 'javascript' ? 'portable' : 'bytecode',
        guard: format === 'guarded',
      })
      results[format] = []
    }
    for (let i = 0; i < rounds; i++) {
      for (const index of orders[i % orders.length]) {
        const format = formats[index]
        results[format].push(await trial(dir, format))
      }
    }
    const medians = {}
    for (const [format, rows] of Object.entries(results)) {
      medians[format] = Object.fromEntries(
        Object.keys(rows[0]).map((metric) => [
          metric,
          median(rows.map((row) => row[metric])),
        ]),
      )
    }
    console.log(
      JSON.stringify(
        {
          node: process.version,
          platform: process.platform,
          arch: process.arch,
          clients,
          rounds,
          warmupPerRound: clients * warmup,
          timedPerFormat: rounds * clients * requests,
          medians,
          results,
        },
        null,
        2,
      ),
    )
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
