'use strict'
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { spawnSync } = require('node:child_process')
function record(o, fields) {
  if (
    !o ||
    typeof o !== 'object' ||
    Array.isArray(o) ||
    (fields && Object.keys(o).some((k) => !fields.includes(k)))
  )
    throw Error('Invalid or unknown policy fields')
}
function array(a) {
  if (!Array.isArray(a)) throw Error('Expected a policy array')
  return a
}
function location(base, p) {
  if (typeof p !== 'string' || !p) throw Error('Expected a policy path')
  return fs.realpathSync.native(path.resolve(base, p))
}
function inside(root, file) {
  const r = path.relative(root, file)
  return (
    !r || (!path.isAbsolute(r) && r !== '..' && !r.startsWith('..' + path.sep))
  )
}
function prepare(source, spec, define) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obv-vendor-'))
  try {
    const bundle = require('esbuild').buildSync({
      entryPoints: [source],
      define,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node22',
      write: false,
      logLevel: 'silent',
      outfile: 'vendor.cjs',
    })
    if (bundle.warnings.length || bundle.outputFiles.length !== 1)
      throw Error('Expected a self-contained vendor module')
    fs.writeFileSync(
      path.join(dir, 'vendor.cjs'),
      bundle.outputFiles[0].contents,
      { flag: 'wx', mode: 0o600 },
    )
    fs.writeFileSync(path.join(dir, 'spec.json'), JSON.stringify(spec), {
      flag: 'wx',
    })
    if (spec.edition && !spec.outcomesOnly)
      require('./editions.cjs').compileCore(dir)
    const child = spawnSync(
      process.execPath,
      [path.join(__dirname, 'materialize.cjs')],
      {
        cwd: dir,
        timeout: 90000,
        encoding: 'utf8',
        stdio: ['ignore', 'ignore', 'pipe'],
        env: {
          SystemRoot: process.env.SystemRoot,
          TEMP: dir,
          TMP: dir,
          TMPDIR: dir,
          HOME: dir,
          NODE_COMPILE_CACHE: '',
          NODE_OPTIONS: '',
        },
      },
    )
    if (child.error) throw child.error
    if (child.status !== 0)
      throw Error('Private module rejected. ' + child.stderr.trim().slice(-250))
    if (spec.outcomesOnly) {
      const file = path.join(dir, 'outcomes.json')
      const info = fs.lstatSync(file)
      if (!info.isFile() || info.size > 10 * 1024 * 1024)
        throw Error('Invalid outcomes file')
      return {
        tables: JSON.parse(fs.readFileSync(file, 'utf8')),
        reports: spec.counterfactuals
          ? JSON.parse(
              fs.readFileSync(path.join(dir, 'assessment.json'), 'utf8'),
            )
          : undefined,
      }
    }
    return {
      contents: fs.readFileSync(path.join(dir, 'public.mjs'), 'utf8'),
      stats: JSON.parse(fs.readFileSync(path.join(dir, 'stats.json'), 'utf8')),
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
function createPolicy(
  filename,
  dest,
  edition,
  customer,
  expose,
  outcomesOnly = false,
) {
  if (filename === undefined) return
  if (typeof filename !== 'string' || !filename)
    throw Error('Expected a policy JSON file path')
  const file = fs.realpathSync.native(filename)
  const plan = JSON.parse(fs.readFileSync(file, 'utf8'))
  record(plan, ['private', 'forbid', 'modules', 'customers', 'disclosure'])
  const combined = edition === 'D'
  let capabilities
  if (plan.customers !== undefined) {
    record(plan.customers)
    if (edition !== 'B' && !combined)
      throw Error('Customer capabilities require B or D')
    if (!Object.hasOwn(plan.customers, customer))
      throw Error('Unknown customer')
    capabilities = plan.customers[customer]
    record(capabilities, ['expose', 'features'])
    const allowed = array(capabilities.expose)
    if (
      !allowed.length ||
      new Set(allowed).size !== allowed.length ||
      allowed.some(
        (k) => typeof k !== 'string' || !/^[$A-Za-z_][$A-Za-z0-9_]*$/.test(k),
      )
    )
      throw Error('Invalid customer exports')
    if (expose !== undefined && array(expose).some((k) => !allowed.includes(k)))
      throw Error('Unauthorized export')
    expose = expose ?? allowed
    if (capabilities.features !== undefined) record(capabilities.features)
  }
  if (plan.disclosure !== undefined) {
    if (edition !== 'C' && !combined) throw Error('Disclosure requires C or D')
    require('./disclosure.cjs').validate(plan.disclosure)
  }
  const base = path.dirname(file)
  const roots = array(plan.private).map((p) => location(base, p))
  if (!roots.length || roots.some((p) => !fs.statSync(p).isDirectory()))
    throw Error('Declare at least one private directory')
  const hidden = (p) => roots.some((root) => inside(root, p))
  // Hard links do not resolve through realpath. Index only multiply-linked
  // vendor files, lazily, so ordinary npm and pnpm layouts keep working.
  let aliases
  const identity = (st) => st.dev + ':' + st.ino
  function indexLinks(dir) {
    for (const item of fs.readdirSync(dir)) {
      const p = path.join(dir, item),
        st = fs.lstatSync(p)
      if (st.isDirectory()) indexLinks(p)
      else if (st.isFile() && st.nlink > 1) aliases.add(identity(st))
    }
  }
  function privateAlias(p) {
    const st = fs.statSync(p)
    if (st.nlink === 1) return false
    if (!aliases) {
      aliases = new Set([identity(fs.statSync(file))])
      for (const root of roots) indexLinks(root)
    }
    return aliases.has(identity(st))
  }
  if (hidden(dest)) throw Error('Release must be outside private directories')
  const forbidden = array(plan.forbid ?? [])
  if (forbidden.some((v) => typeof v !== 'string' || !v.length))
    throw Error('Expected nonempty forbidden literals')
  const modules = new Map()
  for (const mod of array(plan.modules ?? [])) {
    record(mod, [
      'file',
      'functions',
      'machines',
      'projections',
      ...(outcomesOnly ? ['publicStrings', 'counterfactuals'] : []),
    ])
    if (mod.projections !== undefined) {
      if (edition !== 'A' && !combined)
        throw Error('Projections require A or D')
      record(mod.projections)
      for (const [name, v] of Object.entries(mod.projections)) {
        record(v, ['from', 'map'])
        if (
          !Object.hasOwn(mod.functions || {}, name) ||
          ![v.from, v.map].every(
            (k) =>
              typeof k === 'string' && /^[$A-Za-z_][$A-Za-z0-9_]*$/.test(k),
          )
        )
          throw Error('Invalid projection')
      }
    }
    const source = location(base, mod.file)
    if (
      !hidden(source) ||
      !fs.statSync(source).isFile() ||
      modules.has(source) ||
      source === file
    )
      throw Error('Expected a unique vendor module under a private directory')
    const names = []
    for (const k of ['functions', 'machines'])
      if (k in mod) {
        record(mod[k])
        names.push(...Object.keys(mod[k]))
      }
    if (
      !names.length ||
      names.length !== new Set(names).size ||
      names.some(
        (n) =>
          !/^[$A-Za-z_][$A-Za-z0-9_]*$/.test(n) ||
          ['then', '__esModule', '__proto__', 'constructor'].includes(n),
      )
    )
      throw Error('Expected unique named exports')
    if (Object.hasOwn(mod, 'counterfactuals'))
      require('./counterfactual.cjs').validate(mod)
    modules.set(source, mod)
  }
  const stats = {
    modules: 0,
    functions: 0,
    rows: 0,
    machines: 0,
    states: 0,
    transitions: 0,
  }
  const seed = require('node:crypto')
    .createHash('sha256')
    .update(customer)
    .digest()
    .readUInt32LE(0)
  const assessments = []
  const counterfactuals = []
  if (!outcomesOnly && (edition === 'B' || edition === 'D')) {
    if (!Array.isArray(expose) || !expose.length)
      throw Error('Workflow editions require explicit --expose names')
    for (const mod of modules.values()) {
      if (
        expose.some(
          (name) =>
            Object.hasOwn(mod.functions || {}, name) ||
            Object.hasOwn(mod.machines || {}, name),
        )
      )
        throw Error('Workflow must not expose a policy helper')
    }
  }
  if (edition && !modules.size)
    throw Error('An edition requires bounded modules')
  if (edition) Object.assign(stats, { emittedStates: 0, decisionSlots: 0 })
  const replaced = new Set()
  function scan(data) {
    const bytes = Buffer.from(data)
    if (
      forbidden.some(
        (token) =>
          bytes.includes(token) ||
          bytes.includes(Buffer.from(token, 'utf16le')),
      )
    )
      throw Error('Forbidden literal in release')
  }
  function buildOutcomes(entry, define) {
    if (modules.size !== 1 || !modules.has(entry))
      throw Error(
        'Outcomes only requires the single declared private module as entry',
      )
    const mod = modules.get(entry)
    if (
      Object.keys(mod.machines || {}).length ||
      !Object.keys(mod.functions || {}).length
    )
      throw Error('Outcomes only requires bounded functions')
    const names = (expose ?? Object.keys(mod.functions)).slice().sort()
    if (names.some((n) => !Object.hasOwn(mod.functions, n)))
      throw Error('Unknown public function')
    const functions = Object.fromEntries(
      names.map((n) => [n, mod.functions[n]]),
    )
    const contract = {
      functions,
      edition,
      seed,
      publicStrings: mod.publicStrings,
    }
    const { tables, reports } = prepare(
      entry,
      {
        ...contract,
        projections: mod.projections,
        outcomesOnly: true,
        counterfactuals: mod.counterfactuals
          ? Object.fromEntries(names.map((n) => [n, mod.counterfactuals[n]]))
          : undefined,
      },
      define,
    )
    if (reports) for (const r of reports) counterfactuals.push(r)
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obv-public-'))
    try {
      const core = require('./editions.cjs')
      if (edition) core.compileCore(dir)
      const result = require('./outcomes.cjs').emit(
        contract,
        tables,
        (s, ops, counts) => core.compile(s, ops, counts, dir),
      )
      const { assessment, ...counts } = result.stats
      if (assessment) assessments.push(assessment)
      Object.assign(stats, counts, { modules: 1 })
      scan(result.code)
      return result
    } finally {
      fs.rmSync(dir, { force: true, recursive: true })
    }
  }
  const plugin = {
    name: 'private-source-boundary',
    setup(build) {
      build.onLoad({ filter: /.*/, namespace: 'file' }, (args) => {
        const p = fs.realpathSync.native(args.path)
        if (p === file) throw Error('Policy file cannot be imported')
        if (!hidden(p) && privateAlias(p))
          throw Error('Undeclared private import via hard link')
        if (!hidden(p)) return
        // Never pass private source text to the public bundle, even for a
        // side-effect-only import that the optimizer could otherwise discard.
        if (!modules.has(p)) throw Error('Undeclared private import blocked')
        const { contents, stats: counts } = prepare(p, {
          ...modules.get(p),
          edition,
          seed,
        })
        if (edition) {
          assessments.push(counts.assessment)
          stats.emittedStates += counts.emittedStates
          stats.decisionSlots += counts.decisionSlots
        }
        scan(contents)
        replaced.add(p)
        stats.modules++
        for (const k of [
          'functions',
          'rows',
          'machines',
          'states',
          'transitions',
        ])
          stats[k] += counts[k]
        return { contents, loader: 'js' }
      })
    },
  }
  function checkGraph(inputs) {
    for (const name of Object.keys(inputs)) {
      if (!fs.existsSync(name)) continue
      const p = fs.realpathSync.native(name)
      if (p === file || (hidden(p) && !replaced.has(p)))
        throw Error('Unexpected private source in bundle graph')
    }
    if (replaced.size !== modules.size)
      throw Error('Unused module declaration in policy')
  }
  return {
    plugin,
    buildOutcomes: outcomesOnly ? buildOutcomes : undefined,
    stats,
    scan,
    checkGraph,
    hidden,
    assessments,
    counterfactuals,
    expose,
    capabilities,
    disclosure: plan.disclosure,
  }
}
module.exports = { createPolicy }
