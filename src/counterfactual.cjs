'use strict'
// A mapping of raw result -> public result must be constant on the raw
// results produced for each public input. Its finest possible partition
// is the connected components of the union of these equality constraints.
const { generate, axis, inputs, PolicyError } = require('./engine.cjs')

function ensure(condition, reason) {
  if (!condition) throw new PolicyError('Counterfactuals: ' + reason)
}
const object = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const id = (n) =>
  typeof n === 'string' &&
  /^[$A-Za-z_][$A-Za-z0-9_]*$/.test(n) &&
  !['constructor', 'then', '__proto__', '__esModule'].includes(n)

function validate(mod) {
  const rules = mod.counterfactuals
  ensure(
    object(rules) && !mod.projections && !mod.machines,
    'expected function rules without machines or projections',
  )
  const names = Object.keys(mod.functions || {})
  ensure(
    names.length &&
      Object.keys(rules).length === names.length &&
      names.every((n) => Object.hasOwn(rules, n)),
    'declare alternatives for every public function',
  )
  for (const [name, rule] of Object.entries(rules)) {
    ensure(
      object(rule) && ['exact', 'classes'].includes(rule.mode),
      'choose exact or classes explicitly',
    )
    const keys =
      rule.mode === 'classes'
        ? ['mode', 'variants', 'minClasses', 'labels']
        : ['mode', 'variants']
    ensure(
      Object.keys(rule).every((k) => keys.includes(k)),
      'unknown option for ' + name,
    )
    const v = rule.variants
    ensure(
      Array.isArray(v) &&
        v.length >= 2 &&
        v.length <= 1024 &&
        v.every(id) &&
        new Set(v).size === v.length,
      'expected 2–1024 distinct variant export names',
    )
    if (rule.mode === 'classes') {
      ensure(!v.includes(name), 'class exports need a distinct new public name')
      const min = rule.minClasses ?? 2
      ensure(
        Number.isSafeInteger(min) && min >= 2,
        'minClasses must be at least 2',
      )
      if (rule.labels !== undefined) {
        ensure(
          Array.isArray(rule.labels) &&
            rule.labels.length >= min &&
            rule.labels.length <= 262144,
          'invalid public labels',
        )
        for (const label of rule.labels)
          ensure(
            object(label) &&
              Object.keys(label).length === 2 &&
              Array.isArray(label.at) &&
              typeof label.value === 'string' &&
              label.value.length > 0,
            'each label requires an input tuple and a public string',
          )
      }
    }
  }
}

function rowIndex(axes, tuple) {
  ensure(tuple.length === axes.length, 'label input has the wrong arity')
  let k = 0
  for (let j = 0; j < axes.length; j++) {
    const { values, indices } = axes[j]
    ensure(indices.has(tuple[j]), 'label input is outside the public contract')
    k = k * values.length + indices.get(tuple[j])
  }
  return k
}

function merge(name, rule, axes, variants) {
  const count = variants[0].length
  const parent = Array.from({ length: count }, (_, i) => i)
  const size = new Uint32Array(count).fill(1)
  function root(i) {
    while (i !== parent[i]) {
      parent[i] = parent[parent[i]]
      i = parent[i]
    }
    return i
  }
  function unite(i, j) {
    let a = root(i),
      b = root(j)
    if (a === b) return
    if (size[a] < size[b]) [a, b] = [b, a]
    parent[b] = a
    size[a] += size[b]
  }
  // Rows sharing any raw result must agree, even across different variants.
  const owner = new Map()
  let disputed = 0
  for (let i = 0; i < count; i++) {
    let differs = false
    for (const values of variants) {
      const v = values[i]
      if (!Object.is(v, variants[0][i])) {
        if (rule.mode === 'exact')
          throw new PolicyError(
            'Counterfactuals: variants of ' +
              name +
              ' disagree at public input ' +
              JSON.stringify(inputs(axes, i)).slice(0, 136) +
              ' (row ' +
              i +
              ')',
          )
        differs = true
      }
      if (owner.has(v)) unite(i, owner.get(v))
      else owner.set(v, i)
    }
    if (differs) disputed++
  }
  // Canonical IDs depend only on first public row, never private enumeration.
  const classes = new Map()
  const rows = parent.map((_, i) => {
    const key = root(i)
    if (!classes.has(key)) classes.set(key, classes.size)
    return rule.mode === 'exact' ? variants[0][i] : classes.get(key)
  })
  if (rule.mode === 'classes') {
    ensure(
      classes.size >= (rule.minClasses ?? 2),
      'only ' +
        classes.size +
        ' distinct classes remain for ' +
        name +
        ' after merging',
    )
    if (rule.labels !== undefined) {
      const indexed = axes.map(({ values }) => ({
        values,
        indices: new Map(values.map((v, i) => [v, i])),
      }))
      const labels = new Map(),
        used = new Set()
      for (const { at, value } of rule.labels) {
        const key = rows[rowIndex(indexed, at)]
        ensure(
          !labels.has(key),
          'label anchors collapse into the same class for ' + name,
        )
        ensure(!used.has(value), 'labels must be distinct')
        labels.set(key, value)
        used.add(value)
      }
      ensure(
        labels.size === classes.size,
        'supply one public label for every class',
      )
      for (let i = 0; i < count; i++) rows[i] = labels.get(rows[i])
    }
  }
  // Independently check the resulting mapping against each original table.
  const projection = new Map()
  for (const values of variants)
    for (let i = 0; i < count; i++) {
      const v = values[i]
      if (projection.has(v))
        ensure(
          Object.is(projection.get(v), rows[i]),
          'inconsistent result mapping',
        )
      else projection.set(v, rows[i])
    }
  return {
    rows,
    report: {
      name,
      mode: rule.mode,
      variants: variants.length,
      inputs: count,
      disputed,
      rawValues: owner.size,
      publicValues: classes.size,
    },
  }
}

function synthesize(spec, api) {
  validate(spec)
  const functions = Object.create(null),
    aliases = Object.create(null),
    groups = []
  for (const [name, domain] of Object.entries(spec.functions)) {
    const rule = spec.counterfactuals[name]
    ensure(
      !Object.hasOwn(api, name) || rule.variants.includes(name),
      'public name ' + name + ' would shadow an existing implementation',
    )
    let length = 0
    for (const variant of rule.variants) {
      ensure(
        Object.hasOwn(api, variant),
        'missing private implementation for ' + name,
      )
      const key = 'v' + groups.length + '_' + length++
      functions[key] = domain
      aliases[key] = api[variant]
    }
    groups.push({ name, domain, rule, length })
  }
  const { tables, checks } = generate({ functions }, aliases, null, true)
  for (const check of checks) check(aliases)
  let cursor = 0
  const results = [],
    reports = []
  for (const { name, domain, rule, length } of groups) {
    const { rows, report } = merge(
      name,
      rule,
      domain.map(axis),
      tables.slice(cursor, cursor + length),
    )
    cursor += length
    results.push(rows)
    reports.push(report)
  }
  return { tables: results, reports }
}
module.exports = { synthesize, validate }
