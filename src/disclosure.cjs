'use strict'
// CI only. Inputs and expected private values never enter the client bundle.
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const scalar = (v) =>
  typeof v === 'boolean' || typeof v === 'string' || Number.isFinite(v)
function validate(suites) {
  if (!Array.isArray(suites) || !suites.length)
    throw Error('Expected disclosure probes')
  for (const s of suites) {
    if (
      !s ||
      typeof s.export !== 'string' ||
      Object.keys(s).some((k) => !['export', 'cases'].includes(k)) ||
      !/^[$A-Za-z_][$A-Za-z0-9_]*$/.test(s.export) ||
      !Array.isArray(s.cases) ||
      s.cases.length < 2 ||
      s.cases.length > 4096 ||
      s.cases.some(
        (c) =>
          !c ||
          Object.keys(c).some((k) => !['args', 'secret'].includes(k)) ||
          !Array.isArray(c.args) ||
          !scalar(c.secret),
      ) ||
      new Set(s.cases.map((c) => c.secret)).size < 2
    )
      throw Error(
        'Expected 2–4096 labeled disclosure cases with varying scalar secrets',
      )
  }
}
function analyze(api, suite) {
  const paths = new Map(),
    targets = suite.cases.map((c) => c.secret)
  const distinct = new Set(targets).size
  if (
    !Object.hasOwn(api, suite.export) ||
    typeof api[suite.export] !== 'function'
  )
    throw Error('Expected a callable public export')
  let remaining = 262144
  function visit(v, p, i, depth) {
    if (depth > 10 || --remaining < 0) throw Error('Probe limits exceeded')
    if (scalar(v) || v === null) {
      if (!paths.has(p)) paths.set(p, new Map())
      if (paths.size > 2048) throw Error('Probe limits exceeded')
      paths.get(p).set(i, v)
    } else if (
      typeof v === 'object' &&
      (Array.isArray(v) ||
        [Object.prototype, null].includes(Object.getPrototypeOf(v)))
    ) {
      if (Object.keys(v).length > 2048) throw Error('Probe limits exceeded')
      for (const [k, x] of Object.entries(v))
        visit(
          x,
          p + '/' + k.replaceAll('~', '~0').replaceAll('/', '~1'),
          i,
          depth + 1,
        )
    } else throw Error('Expected synchronous JSON results')
  }
  for (const [i, c] of suite.cases.entries())
    visit(api[suite.export](...c.args), '', i, 0)
  const findings = []
  for (const [field, items] of paths) {
    // Missing fields are observable too. Undefined is distinct from JSON null.
    const groups = new Map()
    for (let i = 0; i < targets.length; i++) {
      const x = items.get(i)
      if (!groups.has(x)) groups.set(x, new Set())
      groups.get(x).add(targets[i])
    }
    const direct = targets.every((x, i) => Object.is(items.get(i), x))
    const unique = [...groups.values()].every((g) => g.size === 1)
    if (direct || groups.size > 1)
      findings.push({
        path: field || '(return)',
        distinct: groups.size,
        signal: direct ? 'direct' : unique ? 'separates-samples' : 'partial',
      })
  }
  return { export: suite.export, cases: targets.length, distinct, findings }
}
function check(entry, flags, suites) {
  validate(suites)
  const p = spawnSync(
    process.execPath,
    [...flags, '--no-addons', __filename, entry],
    {
      input: JSON.stringify(suites),
      encoding: 'utf8',
      timeout: 10000,
      stdio: ['pipe', 'ignore', 'pipe', 'pipe'],
      env: { NODE_OPTIONS: '', NODE_COMPILE_CACHE: '' },
    },
  )
  if (p.status !== 0 || !p.output[3])
    throw Error(
      'Disclosure evaluation failed. Check export and fixture arguments.',
    )
  return JSON.parse(p.output[3])
}
if (require.main === module)
  (async () => {
    const m = await import(
      require('node:url').pathToFileURL(path.resolve(process.argv[2])).href
    )
    const api = path.extname(process.argv[2]) === '.cjs' ? m.default : m
    const results = JSON.parse(fs.readFileSync(0, 'utf8')).map((s) =>
      analyze(api, s),
    )
    fs.writeFileSync(3, JSON.stringify(results))
  })().catch(() => {
    process.exitCode = 1
  })
module.exports = { check, validate, analyze }
