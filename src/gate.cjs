'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { spawnSync } = require('node:child_process')
const { isDeepStrictEqual } = require('node:util')
function check(
  { baseline, fixtures, exportName = 'default', maxOverhead = 5 },
  target,
  flags,
) {
  if (
    !baseline ||
    !fixtures ||
    !exportName ||
    !Number.isFinite(maxOverhead) ||
    maxOverhead < 0
  )
    throw Error(
      'Gate requires baseline, fixtures and a nonnegative overhead limit',
    )
  const child = spawnSync(
    process.execPath,
    [
      ...flags,
      __filename,
      path.resolve(baseline),
      target,
      path.resolve(fixtures),
      exportName,
    ],
    {
      encoding: 'utf8',
      timeout: 60000,
      stdio: ['ignore', 'ignore', 'pipe', 'pipe'],
      env: { ...process.env, NODE_OPTIONS: '', NODE_COMPILE_CACHE: '' },
    },
  )
  if (child.status !== 0 || !child.output[3])
    throw child.error || Error(child.stderr || 'Gate did not finish')
  const result = JSON.parse(child.output[3])
  if (!Number.isFinite(result.overhead) || result.overhead > maxOverhead)
    throw Error('Overhead budget exceeded ' + JSON.stringify(result))
  return { ...result, maxOverhead }
}
async function measure() {
  const [baseline, target, file, name] = process.argv.slice(2)
  const batch = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (!Array.isArray(batch) || !batch.length || !batch.every(Array.isArray))
    throw Error('Expected a nonempty JSON array of argument lists')
  async function resolve(file) {
    const mod = await import(pathToFileURL(file).href)
    const api = mod.default
    const fn =
      name === 'default'
        ? typeof api === 'function'
          ? api
          : api?.default
        : (mod[name] ?? api?.[name])
    if (typeof fn !== 'function') throw Error('Missing function export ' + name)
    return fn
  }
  const fns = [await resolve(baseline), await resolve(target)]
  function invoke(fn, args) {
    try {
      const value = fn(...args)
      if (value && typeof value.then === 'function') return { async: true }
      return { value }
    } catch (e) {
      return { error: e instanceof Error ? [e.name, e.message] : e }
    }
  }
  for (const [i, args] of batch.entries()) {
    const actual = fns.map((fn) => {
      const input = structuredClone(args)
      const out = invoke(fn, input)
      if (out.async || !isDeepStrictEqual(args, input))
        throw Error('Gate requires synchronous non-mutating functions')
      return out
    })
    if (!isDeepStrictEqual(...actual))
      throw Error('Behavior mismatch at fixture ' + i)
  }
  const samples = [[], []]
  let sink
  function run(fn, reps) {
    const t = performance.now()
    for (let j = 0; j < reps; j++)
      for (const args of batch) sink = invoke(fn, args)
    return performance.now() - t
  }
  let reps = 1
  for (const fn of fns) run(fn, 1)
  while (reps < 65536 && Math.max(...fns.map((fn) => run(fn, reps))) < 3)
    reps *= 2
  for (let i = 0; i < 25; i++)
    for (let j = 0; j < 2; j++) {
      const k = (i + j) % 2
      const us = (run(fns[k], reps) * 1000) / (reps * batch.length)
      if (i >= 4) samples[k].push(us)
    }
  const [baselineUs, releaseUs] = samples.map(
    (xs) => xs.sort((a, b) => a - b)[10],
  )
  if (!sink) throw Error('Empty benchmark')
  fs.writeFileSync(
    3,
    JSON.stringify({
      fixtures: batch.length,
      baselineUs,
      releaseUs,
      overhead: (releaseUs / baselineUs - 1) * 100,
    }),
  )
}
if (require.main === module)
  measure().catch((e) => {
    console.error(e.message)
    process.exitCode = 1
  })
module.exports = { check }
