'use strict'
// Runs only on the build machine, in a separate process for trusted vendor code.
// Generates closed tables for bounded functions and deterministic transducers.
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const json = JSON.stringify
const MAX_CELLS = 262144,
  MAX_STATES = 4096,
  MAX_BYTES = 8 * 1024 * 1024
class PolicyError extends Error {}
function ensure(condition, message) {
  if (!condition) throw new PolicyError(message)
}
function value(v) {
  ensure(
    v === null ||
      typeof v === 'boolean' ||
      typeof v === 'string' ||
      (Number.isFinite(v) && !Object.is(v, -0)),
    'Expected synchronous scalar output without negative zero',
  )
  return v
}
function stateValue(v) {
  ensure(
    typeof v === 'string' || Number.isSafeInteger(v),
    'State must be a string or safe integer',
  )
  return value(v)
}
function axis(spec, i) {
  const arg = 'a' + i
  if (Array.isArray(spec)) {
    ensure(
      spec.length > 0 &&
        spec.length <= 1024 &&
        new Set(spec).size === spec.length,
      'Invalid or duplicate domain values',
    )
    for (const v of spec) ensure(value(v) !== null, 'Null is not an input')
    // Compare short alphabets directly to avoid a Map lookup on every event.
    if (spec.length <= 6) {
      const selection =
        spec.map((v, n) => `${arg}===${json(v)}?${n}:`).join('') + '-1'
      return {
        values: spec,
        setup: '',
        select: `const i${i}=${selection};if(i${i}<0)throw RangeError("Outside published domain");`,
      }
    }
    return {
      values: spec,
      setup: `const d${i}=new Map(${json(spec.map((v, n) => [v, n]))});`,
      select: `const i${i}=d${i}.get(${arg});if(i${i}===undefined)throw RangeError("Outside published domain");`,
    }
  }
  ensure(
    spec &&
      typeof spec === 'object' &&
      Object.keys(spec).sort().join(',') === 'max,min',
    'Use an enumeration or a min/max range',
  )
  const { min, max } = spec
  ensure(
    Number.isSafeInteger(min) &&
      Number.isSafeInteger(max) &&
      min <= max &&
      max - min < MAX_CELLS,
    'Invalid or oversized integer range',
  )
  return {
    values: Array.from({ length: max - min + 1 }, (_, j) => min + j),
    setup: '',
    select: `if(!Number.isSafeInteger(${arg})||${arg}<${min}||${arg}>${max})throw RangeError("Outside published domain");
  const i${i}=${arg}-(${min});`,
  }
}
function inputs(axes, flat) {
  const args = []
  for (let j = axes.length - 1; j >= 0; j--) {
    const { values } = axes[j]
    args[j] = values[flat % values.length]
    flat = Math.floor(flat / values.length)
  }
  return args
}
function generate(spec, api) {
  let remaining = MAX_CELLS,
    totalBytes = 0
  const stats = {
    functions: 0,
    rows: 0,
    machines: 0,
    states: 0,
    transitions: 0,
  }
  const operations = [],
    checks = [],
    exports = []
  function budget(v) {
    const size = Buffer.byteLength(json(v))
    ensure(size <= 65536, 'Individual output too large')
    totalBytes += size + 1
    ensure(totalBytes <= MAX_BYTES, 'Generated data exceeds byte limit')
  }
  function reserve(count) {
    remaining -= count
    ensure(remaining >= 0, 'Domain exceeds per-module cell limit')
  }
  function add(name, source) {
    const index = exports.length
    exports.push(
      (plan) =>
        'const f' +
        index +
        '=(()=>{' +
        source(plan) +
        '})();export {f' +
        index +
        ' as ' +
        name +
        '};',
    )
  }
  for (const [name, domains] of Object.entries(spec.functions || {})) {
    ensure(Object.hasOwn(api, name), 'Missing vendor export')
    const fn = api[name]
    ensure(
      typeof fn === 'function' && !fn[Symbol.for('obv-spar.machine.v1')],
      'Expected a pure function',
    )
    ensure(
      Array.isArray(domains) && domains.length <= 12,
      'Expected up to twelve domains',
    )
    const axes = domains.map(axis)
    const count = axes.reduce((n, a) => n * a.values.length, 1)
    reserve(count)
    const projection = Object.hasOwn(spec.projections || {}, name)
      ? spec.projections[name]
      : null
    const original = []
    if (projection)
      for (const k of [projection.from, projection.map])
        ensure(
          Object.hasOwn(api, k) && typeof api[k] === 'function',
          'Missing projection function',
        )
    const rows = []
    for (let i = 0; i < count; i++) {
      const tuple = inputs(axes, i)
      const v = value(fn(...tuple))
      if (projection) {
        const raw = value(api[projection.from](...tuple))
        ensure(
          Object.is(value(api[projection.map](raw)), v),
          'Projection changes public behavior',
        )
        original.push(raw)
      }
      budget(v)
      rows.push(v)
    }
    stats.functions++
    stats.rows += count
    const params = axes.map((_, i) => 'a' + i).join(',')
    const setup = axes.map((a) => a.setup).join(';')
    const indices = axes.map((a) => a.select).join('\n')
    const offset = axes.reduce(
      (s, a, i) => `(${s}*${a.values.length}+i${i})`,
      '0',
    )
    operations.push({
      name,
      original,
      rows,
      span:
        domains.length && !Array.isArray(domains.at(-1))
          ? axes.at(-1).values.length
          : 0,
    })
    add(
      name,
      (plan) => `
   ${setup}
   ${plan ? plan.setup : 'const rows=' + json(rows)}
   return function(${params}){
    if(arguments.length!==${axes.length})throw RangeError("Outside published domain")
    ${indices}
    return ${plan ? plan.read(offset) : 'rows[' + offset + ']'}
   }`,
    )
    checks.push((target) => {
      for (let i = count - 1; i >= 0; i--) {
        const args = inputs(axes, i)
        if (projection)
          ensure(
            Object.is(original[i], api[projection.from](...args)) &&
              Object.is(rows[i], api[projection.map](original[i])),
            'Projection replay mismatch',
          )
        ensure(
          Object.is(rows[i], fn(...args)) &&
            Object.is(rows[i], target[name](...args)),
          'Function replay mismatch',
        )
      }
    })
  }
  for (const [name, domain] of Object.entries(spec.machines || {})) {
    const create = api[name],
      model = create?.[Symbol.for('obv-spar.machine.v1')]
    ensure(
      typeof create === 'function' && model && typeof model.step === 'function',
      'Expected an obv-spar machine factory',
    )
    const events = axis(domain, 0),
      width = events.values.length
    const ids = new Map(),
      states = [],
      witness = [],
      rows = [],
      next = []
    function id(state, previous, event) {
      stateValue(state)
      if (!ids.has(state)) {
        ensure(states.length < MAX_STATES, 'Too many reachable states')
        reserve(width)
        ids.set(state, states.length)
        states.push(state)
        witness.push([previous, event])
      }
      return ids.get(state)
    }
    id(model.initial)
    function evaluate(state, event) {
      const pair = model.step(state, event)
      ensure(
        Array.isArray(pair) && pair.length === 2,
        'Step must return [state, output]',
      )
      return [stateValue(pair[0]), value(pair[1])]
    }
    // Breadth-first discovery over the public event alphabet. State labels stay here.
    for (let s = 0; s < states.length; s++)
      for (const e of events.values) {
        const [after, v] = evaluate(states[s], e)
        budget(v)
        rows.push(v)
        next.push(id(after, s, e))
      }
    stats.machines++
    stats.states += states.length
    stats.transitions += rows.length
    operations.push({ name, rows, next, width })
    add(
      name,
      (plan) => `
   ${events.setup}
   ${plan ? plan.setup : 'const next=' + json(next) + ',rows=' + json(rows)}
   return function(){
    if(arguments.length)throw RangeError("Factory takes no arguments")
    let state=0
    return function(a0){
     if(arguments.length!==1)throw RangeError("Outside published domain")
     ${events.select}
     const k=state*${width}+i0
     ${plan ? 'const word=' + plan.read('k') + ';state=word&4095;return dict[word>>>12]' : 'state=next[k];return rows[k]'}
    }
   }`,
    )
    checks.push((target) => {
      // Replay all edges in reverse order. Check the real generated session from
      // each state's shortest witness rather than sampling random histories.
      let work = 0
      for (let s = states.length - 1; s >= 0; s--) {
        const prefix = []
        for (let t = s; t > 0; t = witness[t][0]) prefix.push(witness[t][1])
        prefix.reverse()
        work += (prefix.length + 1) * width
        ensure(work <= 10000000, 'Machine replay budget exceeded')
        for (let j = width - 1; j >= 0; j--) {
          const event = events.values[j],
            k = s * width + j
          const [after, v] = evaluate(states[s], event)
          ensure(
            ids.get(after) === next[k] && Object.is(v, rows[k]),
            'Machine transition replay mismatch',
          )
          const run = target[name]()
          for (const e of prefix) run(e)
          ensure(Object.is(v, run(event)), 'Machine output mismatch')
        }
      }
    })
  }
  const plans = spec.edition
    ? require('./editions.cjs').compile(spec, operations, stats)
    : []
  const code = exports.map((render, i) => render(plans[i])).join('\n')
  ensure(Buffer.byteLength(code) <= MAX_BYTES, 'Generated module too large')
  return { code, stats, checks }
}
async function main() {
  const spec = JSON.parse(fs.readFileSync('spec.json', 'utf8'))
  const api = require(path.resolve('vendor.cjs'))
  const { code, stats, checks } = generate(spec, api)
  const file = path.resolve('public.mjs')
  fs.writeFileSync(file, code, { flag: 'wx' })
  const target = await import(pathToFileURL(file).href)
  for (const check of checks) check(target)
  fs.writeFileSync('stats.json', json(stats), { flag: 'wx' })
}
// Never forward vendor diagnostics or returned data into the public release.
if (require.main === module)
  main().catch((e) => {
    const message =
      e instanceof PolicyError ? e.message : 'Vendor evaluation failed'
    console.error(message)
    process.exitCode = 1
  })
