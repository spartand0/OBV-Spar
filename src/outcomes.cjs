'use strict'
// The only implementation-dependent data accepted by emit() is a matrix of
// public scalar results, in the contract's row-major input order.
const { generate, axis, PolicyError } = require('./engine.cjs')
function reject(reason) {
  throw new PolicyError('Outcomes only: ' + reason)
}

function contract(functions) {
  const names = Object.keys(functions || {})
  if (
    !names.length ||
    names.some(
      (n) =>
        !/^[$A-Za-z_][$A-Za-z0-9_]*$/.test(n) ||
        ['__proto__', 'then', 'constructor', '__esModule'].includes(n),
    )
  )
    reject('expected named functions')
  return names
}

function lookup(functions, tables, publicStrings = []) {
  const names = contract(functions)
  if (
    !Array.isArray(publicStrings) ||
    publicStrings.some((s) => typeof s !== 'string')
  )
    reject('publicStrings must be an array of strings')
  if (!Array.isArray(tables) || tables.length !== names.length)
    reject('unexpected table count')
  const allowed = new Set(publicStrings)
  let remaining = 262144
  const api = Object.create(null)
  for (const [i, name] of names.entries()) {
    const row = tables[i],
      domains = functions[name]
    if (!Array.isArray(domains) || domains.length > 12)
      reject('invalid domains')
    const axes = domains.map((d, j) => axis(d, j).values)
    const count = axes.reduce((n, values) => n * values.length, 1)
    remaining -= count
    if (remaining < 0 || !Array.isArray(row) || row.length !== count)
      reject('invalid result count')
    for (const value of row) {
      if (typeof value === 'string') {
        if (!allowed.has(value))
          reject(
            'unapproved text output. Review Public strings in the policy before releasing it.',
          )
      } else if (
        value !== null &&
        typeof value !== 'boolean' &&
        !(Number.isFinite(value) && !Object.is(value, -0))
      )
        reject('expected public scalar results')
    }
    const indices = axes.map(
      (values) => new Map(values.map((v, index) => [v, index])),
    )
    api[name] = (...args) => {
      let k = 0
      for (let j = 0; j < indices.length; j++)
        k = k * axes[j].length + indices[j].get(args[j])
      return row[k]
    }
  }
  return api
}

function observe(spec, api) {
  if (Object.keys(spec.machines || {}).length)
    reject('only bounded functions are supported')
  contract(spec.functions)
  const { tables, checks } = generate(spec, api, null, true)
  const reference = lookup(spec.functions, tables, spec.publicStrings)
  for (const replay of checks) replay(reference)
  return tables
}

function emit({ functions, edition, seed, publicStrings }, tables, compile) {
  // Intentionally drop file paths, vendor functions, helpers and projections.
  const api = lookup(functions, tables, publicStrings)
  return generate({ functions, edition, seed }, api, compile)
}
module.exports = { observe, emit }
