// All pasted and generated programs run inside guest QuickJS, never the page's JS realm.
import { initialize, transform } from 'esbuild-wasm'
import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core'
import variant from '@jitl/quickjs-singlefile-browser-release-sync'
import { synthesize } from '../../src/counterfactual.cjs'
import { rounds, settings, candidate } from './rounds'
import { inspect, linkModules } from './modules'
import { parse } from 'acorn'
import { simple } from 'acorn-walk'
import { generate, axis, inputs } from '../../src/engine.cjs'
import { observe, emit } from '../../src/outcomes.cjs'
import { compile } from '../../src/layouts.cjs'
import { analyze, validate } from '../../src/probes.cjs'
import { machine } from '../../src/model.cjs'
import { scan, scanProgram } from '../../src/scan.cjs'

const utf8 = new TextEncoder()
const [quick, rust] = await Promise.all([
  newQuickJSWASMModuleFromVariant(variant),
  fetch('./compiler.wasm')
    .then((r) => r.arrayBuffer())
    .then((bytes) => WebAssembly.compile(bytes)),
  initialize({ wasmURL: './esbuild.wasm', worker: false }),
])
function layouts(input, edition, seed) {
  const core = new WebAssembly.Instance(rust).exports
  const bytes = utf8.encode(input)
  const start = core.reserve(bytes.length)
  new Uint8Array(core.memory.buffer, start, bytes.length).set(bytes)
  const output = core.compile('ABCD'.indexOf(edition), seed)
  return new TextDecoder().decode(
    new Uint8Array(core.memory.buffer, output, core.size()),
  )
}
function assert(ok, message) {
  if (!ok) throw new Error(message)
}
const ast = (source) =>
  parse(source, { ecmaVersion: 'latest', sourceType: 'module' })
const validName = (n) =>
  typeof n === 'string' &&
  /^[A-Za-z_$][\w$]*$/.test(n) &&
  !['__proto__', 'constructor', 'prototype', '__esModule'].includes(n)
const checkName = (n) =>
  assert(validName(n), 'Use a valid function export name in Policy.')
function guest(program, name, isMachine, extras = [], autoSelect = false) {
  const vm = quick.newContext()
  vm.runtime.setMemoryLimit(48 * 1024 * 1024)
  vm.runtime.setMaxStackSize(512 * 1024)
  let deadline = performance.now() + 4800
  vm.runtime.setInterruptHandler(() => performance.now() > deadline)
  const owned = []
  const keep = (handle) => {
    owned.push(handle)
    return handle
  }
  const dispose = () => {
    for (const h of owned.reverse()) if (h.alive) h.dispose()
    vm.dispose()
  }
  function unwrap(r) {
    if (r.error) {
      const err = r.error.consume((e) => vm.dump(e))
      throw Error(String(err?.message ?? err).slice(0, 360))
    }
    return r.value
  }
  function evaluate(code) {
    return unwrap(vm.evalCode(code))
  }
  function primitive(v) {
    if (typeof v === 'number') return vm.newNumber(v)
    if (typeof v === 'string') return vm.newString(v)
    if (v === null) return vm.null
    if (typeof v === 'boolean') return v ? vm.true : vm.false
    return evaluate('(' + JSON.stringify(v) + ')')
  }
  function invoke(f, args) {
    const values = args.map(primitive)
    try {
      return unwrap(vm.callFunction(f, vm.undefined, ...values))
    } finally {
      for (const v of values) v.dispose()
    }
  }
  const read = (h) => h.consume((v) => vm.dump(v))
  function result(handle) {
    if (vm.typeof(handle) === 'number')
      return handle.consume((h) => vm.getNumber(h))
    if (['function', 'symbol', 'bigint'].includes(vm.typeof(handle))) {
      handle.dispose()
      throw Error('Return a JSON value, or a scalar for a finite rule.')
    }
    return read(handle)
  }
  try {
    evaluate(
      'const machine = (' + machine.toString() + ');\n' + program,
    ).dispose()
    // CommonJS exports are available only after evaluating the module.
    // Select a unique callable, but never guess between multiple exports.
    if (autoSelect) {
      const keys = read(
        evaluate(
          'Object.keys(__api).filter(k => typeof __api[k] === "function")',
        ),
      )
      if (Array.isArray(keys) && keys.length === 1 && validName(keys[0]))
        name = keys[0]
    }
    const api = Object.create(null)
    for (const k of [name, ...extras]) {
      checkName(k)
      const f = keep(
        evaluate(
          'Object.prototype.hasOwnProperty.call(__api,' +
            JSON.stringify(k) +
            ') ? __api[' +
            JSON.stringify(k) +
            '] : undefined',
        ),
      )
      assert(
        vm.typeof(f) === 'function',
        'Missing function “' +
          k +
          '”. Update the export in Policy or use export function ' +
          (k === 'default' ? 'example' : k) +
          '(x) { … }.',
      )
      api[k] = (...args) => result(invoke(f, args))
      if (k === name && isMachine) {
        const model = keep(
          evaluate(
            '__api[' +
              JSON.stringify(k) +
              '][Symbol.for("obv-spar.machine.v1")]',
          ),
        )
        let current = null
        api[k] = () => {
          if (current) owned.pop().dispose()
          current = invoke(f, [])
          owned.push(current)
          return (event) => result(invoke(current, [event]))
        }
        if (vm.typeof(model) === 'object' && !vm.eq(model, vm.null)) {
          const step = keep(vm.getProp(model, 'step'))
          api[k][Symbol.for('obv-spar.machine.v1')] = {
            initial: read(vm.getProp(model, 'initial')),
            step: (...args) => read(invoke(step, args)),
          }
        }
      }
    }
    const fn = '__api[' + JSON.stringify(name) + ']'
    return {
      api,
      name,
      dispose,
      reset() {
        deadline = performance.now() + 4800
      },
      timer(args) {
        const expr = JSON.stringify(args)
        return evaluate(
          '((fn,args)=>n=>{let v;for(let i=0;i<n;i++)v=fn(...args);return v})(' +
            fn +
            ',' +
            expr +
            ')',
        )
      },
      run(t, n) {
        const start = performance.now()
        invoke(t, [n]).dispose()
        return performance.now() - start
      },
    }
  } catch (e) {
    dispose()
    throw e
  }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
function checkProgram(source, forbidden, node = false) {
  const tree = ast(source)
  const policy = {
    scan(s) {
      for (const token of forbidden)
        assert(
          !s.includes(token),
          'Found forbidden text in the delivery. Review Policy and results.',
        )
    },
  }
  scan(source, policy)
  scanProgram(tree, policy)
  if (node) return
  const reject = () => {
    throw Error(
      'Use a single self-contained module without imports, require or re-exports.',
    )
  }
  simple(tree, {
    ImportDeclaration: reject,
    ImportExpression: reject,
    ExportAllDeclaration: reject,
    ExportNamedDeclaration(n) {
      if (n.source) reject()
    },
    CallExpression(n) {
      if (n.callee.name === 'require') reject()
    },
  })
}
const transpile = async (code, options = {}) =>
  (
    await transform(code, {
      target: 'es2022',
      legalComments: 'inline',
      logLevel: 'silent',
      ...options,
    })
  ).code
const program = (code) =>
  transpile(code, { format: 'iife', globalName: '__api' })
async function build(config) {
  const {
    code,
    language,
    edition,
    customer,
    kind,
    domain,
    projection,
    cases,
    forbidden,
    compact,
    format,
    features,
  } = config
  let name = config.name.trim()
  assert(
    code.trim() && utf8.encode(code).length <= 65536,
    'Use a non-empty source file up to 64 KiB.',
  )
  assert(
    ['ts', 'js'].includes(language) && ['esm', 'cjs'].includes(format),
    'Unsupported module settings.',
  )
  assert(
    ['function', 'machine', 'bundle', 'node'].includes(kind),
    'Unknown compilation mode.',
  )
  assert(
    /^[\w.-]{1,64}$/.test(customer),
    'Use up to 64 letters, digits, dots, underscores or hyphens for the customer.',
  )
  assert(
    Array.isArray(forbidden) &&
      forbidden.every((v) => typeof v === 'string' && v),
    'Forbidden markers must be a list of non-empty strings.',
  )
  assert(
    features &&
      typeof features === 'object' &&
      !Array.isArray(features) &&
      Object.entries(features).every(
        ([k, v]) => /^[A-Z][A-Z0-9_]*$/.test(k) && typeof v === 'boolean',
      ),
    'Features require uppercase names and true or false values.',
  )
  const define = Object.fromEntries(
    Object.entries(features).map(([k, v]) => ['OBV_FEATURES.' + k, String(v)]),
  )
  const t = performance.now()
  const js = await transpile(code, { loader: language, define })
  const { host, link, commonjs } = inspect(ast(js))
  let linked
  if (kind === 'node' || link || host || commonjs) {
    assert(!config.files || config.files.length <= 100, 'Too many local files.')
    const localOnly = kind !== 'node'
    const target = localOnly ? 'cjs' : format
    linked = await linkModules(config, define, localOnly || compact, target)
    if (
      !localOnly ||
      host ||
      linked.imports.length ||
      inspect(ast(linked.output)).host
    ) {
      if (localOnly) {
        // Keep ordinary linked code inside this worker. Do not offer an
        // unprotected delivery as a fallback for a finite build.
        return {
          report: { blocked: true, dependencies: linked.imports },
          dispose() {},
        }
      }
      checkProgram(linked.output, forbidden, true)
      const report = {
        node: true,
        delivered: linked.output,
        dependencies: linked.imports,
        modules: linked.modules,
        warnings: linked.warnings,
        format: target,
        stats: {},
        total: 0,
        buildMs: performance.now() - t,
      }
      return { report, dispose() {} }
    }
  }
  let source = linked ? linked.output : await transpile(js, { format: 'esm' })

  const tree = ast(source)
  const exports = tree.body.flatMap((n) =>
    n.type === 'ExportNamedDeclaration'
      ? n.specifiers.map((s) => s.exported.name)
      : n.type === 'ExportDefaultDeclaration'
        ? ['default']
        : [],
  )
  if (!linked && !exports.length) {
    const functions = tree.body.flatMap((n) =>
      n.type === 'FunctionDeclaration'
        ? [n.id.name]
        : n.type === 'VariableDeclaration'
          ? n.declarations
              .filter((x) =>
                ['ArrowFunctionExpression', 'FunctionExpression'].includes(
                  x.init?.type,
                ),
              )
              .map((x) => x.id.name)
          : [],
    )
    if (functions.length === 1 || functions.includes(name)) {
      name = functions.length === 1 ? functions[0] : name
      checkName(name)
      source += '\nexport {' + name + '};'
    } else
      throw Error('Export a named function, or paste one function declaration.')
  } else if (exports.length === 1 && !exports.includes(name)) name = exports[0]
  checkName(name)
  checkProgram(source, [])
  const isMachine = kind === 'machine',
    bundle = kind === 'bundle'
  const spec = {
    edition: edition === 'Base' || bundle ? undefined : edition,
    seed: 0,
  }
  if (spec.edition)
    assert(/^[ABCD]$/.test(spec.edition), 'Choose an edition from A to D.')
  let axes = [],
    extras = []
  if (!bundle) {
    assert(Array.isArray(domain), 'Supply a JSON array of domains or events.')
    assert(
      domain.length <= (isMachine ? 128 : 12),
      'Too many inputs or events.',
    )
    axes = (isMachine ? [domain] : domain).map(axis)
    if (isMachine) spec.machines = { [name]: domain }
    else spec.functions = { [name]: domain }
    if (projection) {
      assert(
        !isMachine && ['A', 'D'].includes(edition),
        'Projections require a function and edition A or D.',
      )
      extras = [projection.from, projection.map]
      extras.forEach(checkName)
      assert(!extras.includes(name), 'Use distinct private projection names.')
      spec.projections = { [name]: projection }
    }
  }
  const asCjs = (source) =>
    'var module={exports:{}},exports=module.exports;\n' +
    source +
    '\nvar __api=typeof module.exports==="function"?{default:module.exports}:module.exports;'
  const left = guest(
    linked ? asCjs(source) : await program(source),
    name,
    isMachine,
    extras,
    !!linked && !projection,
  )
  if (left.name !== name) {
    name = left.name
    if (isMachine) spec.machines = { [name]: domain }
    else if (!bundle) spec.functions = { [name]: domain }
  }
  let right
  try {
    let publicSource = source,
      stats = {},
      checks = []
    if (!bundle) {
      const layout = (s, o, r) => compile(s, o, r, layouts)
      let data
      if (isMachine) data = generate(spec, left.api, layout)
      else {
        spec.publicStrings = config.publicStrings
        const tables = observe(spec, left.api)
        data = emit(spec, tables, layout)
      }
      publicSource = data.code
      stats = data.stats
      checks = data.checks
    }
    const delivered =
      linked && bundle
        ? (await linkModules(config, define, compact, format)).output
        : await transpile(publicSource, { format, minify: compact })
    assert(
      utf8.encode(delivered).length <= 2 * 1024 * 1024,
      'Delivery too large for the editor. Reduce the input domain.',
    )
    checkProgram(delivered, forbidden)
    // Test the exact downloaded file, including module conversion and minification.
    const script =
      format === 'esm'
        ? await program(delivered)
        : 'var module={exports:{}},exports=module.exports;\n' +
          delivered +
          '\nvar __api=typeof module.exports==="function"?{default:module.exports}:module.exports;'
    right = guest(script, name, isMachine)
    left.reset()
    for (const replay of checks) replay(right.api)
    let disclosure = null
    if (cases) {
      assert(
        !isMachine && ['C', 'D'].includes(edition) && !bundle,
        'Labeled probes require edition C or D and a function.',
      )
      const suite = { export: name, cases }
      validate([suite])
      disclosure = analyze(right.api, suite)
    }
    const total = stats.rows || stats.transitions || 0
    let series
    if (
      !bundle &&
      !isMachine &&
      axes.length === 1 &&
      !Array.isArray(domain[0]) &&
      total <= 64
    ) {
      const values = axes[0].values.map((n) => right.api[name](n))
      if (values.every(Number.isFinite)) series = values
    }
    const report = {
      name,
      outcomesOnly: !bundle && !isMachine,
      stats,
      delivered,
      disclosure,
      total,
      series,
      buildMs: performance.now() - t,
    }
    return {
      left,
      right,
      config,
      report,
      axes,
      dispose() {
        left.dispose()
        right.dispose()
      },
    }
  } catch (e) {
    left.dispose()
    right?.dispose()
    throw e
  }
}
function test(job, args) {
  const {
    left,
    right,
    config: { kind },
    report: { name },
  } = job
  assert(
    Array.isArray(args) && args.length <= 128,
    'Use a JSON argument list with up to 128 entries.',
  )
  function attempt(side) {
    side.reset()
    try {
      let fn = side.api[name]
      const value = kind === 'machine' ? args.map(fn()) : fn(...args)
      const json = JSON.stringify(value)
      assert(
        json !== undefined && json.length <= 65536,
        'Return a small JSON value.',
      )
      return { value }
    } catch (e) {
      return { error: e.message }
    }
  }
  const a = attempt(left),
    b = attempt(right)
  return { a, b, match: !a.error && !b.error && same(a, b) }
}
function benchmark(job, args) {
  assert(job.config.kind !== 'machine', 'Use replay to test state machines.')
  assert(
    test(job, args).match,
    'Choose arguments with matching results before measuring.',
  )
  const pair = [job.left, job.right]
  const timers = pair.map((g) => g.timer(args))
  const samples = [[], []]
  let calls = 128
  try {
    for (const [i, g] of pair.entries()) {
      g.reset()
      g.run(timers[i], 64)
    }
    while (calls < 65536 && pair[0].run(timers[0], calls) < 4) calls *= 2
    for (let r = 0; r < 7; r++)
      for (const i of [r % 2, 1 - (r % 2)])
        samples[i].push(pair[i].run(timers[i], calls))
    const [source, output] = samples.map(
      (set) => (set.sort((a, b) => a - b)[3] * 1e6) / calls,
    )
    return { source, output, calls }
  } finally {
    for (const h of timers) h.dispose()
  }
}
// The case generator uses only the built-in rules, separate from the editor.
async function caseFiles(index) {
  const r = rounds[index],
    config = settings(r)
  const variants = Array.from({ length: r.models }, (_, i) => 'model' + i)
  const models = Object.fromEntries(
    variants.map((k, i) => [k, (n) => r.raw(n, i)]),
  )
  const spec = {
    edition: config.edition,
    seed: 0,
    functions: { [r.name]: config.domain },
    counterfactuals: { [r.name]: { mode: 'classes', variants } },
  }
  const { tables, reports } = synthesize(spec, models)
  const result = emit(spec, tables, (s, o, t) => compile(s, o, t, layouts))
  const delivered = await transpile(result.code, {
    format: config.format,
    minify: false,
  })
  checkProgram(delivered, [])
  const target = guest(await program(delivered), r.name, false)
  try {
    for (const check of result.checks) check(target.api)
  } finally {
    target.dispose()
  }
  const options = []
  for (let i = 0; i < r.options.length; i++) {
    const c = await build({ ...config, code: candidate(r, i) })
    try {
      c.right.reset()
      const answers = Array.from({ length: r.max + 1 }, (_, n) =>
        c.right.api[r.name](n),
      )
      options.push({ report: c.report, answers })
    } finally {
      c.dispose()
    }
  }
  return {
    report: { delivered, stats: result.stats, outcomesOnly: true },
    options,
    answers: tables[0],
    summary: reports[0],
  }
}
let job
self.onmessage = async ({ data: { id, op, payload } }) => {
  try {
    let result
    if (op === 'case') result = await caseFiles(payload)
    else if (op === 'build') {
      job?.dispose()
      job = null
      job = await build(payload)
      result = job.report
    } else if (op === 'explore') {
      job.left.reset()
      job.right.reset()
      result = []
      for (let i = payload; i < Math.min(payload + 20, job.report.total); i++) {
        const args = inputs(job.axes, i),
          name = job.report.name
        result.push([
          args,
          job.left.api[name](...args),
          job.right.api[name](...args),
        ])
      }
    } else if (op === 'test') result = test(job, payload)
    else if (op === 'bench') result = benchmark(job, payload)
    else if (op === 'challenge') {
      const other = await build(payload)
      result = other.report
      other.dispose()
    }
    self.postMessage({ id, result })
  } catch (error) {
    const err = error.errors?.[0]
    self.postMessage({
      id,
      error: err
        ? 'Line ' + (err.location?.line ?? '?') + ' · ' + err.text
        : String(error.message || error).slice(0, 450),
    })
  }
}
self.postMessage({ ready: true })
