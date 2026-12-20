'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { synthesize } = require('../src/counterfactual.cjs')
const { demo } = require('../examples/counterfactual/demo.cjs')

function run(a, b, extra = {}) {
  const spec = {
    functions: { band: [{ min: 0, max: a.length - 1 }] },
    counterfactuals: {
      band: { mode: 'classes', variants: ['one', 'two'], ...extra },
    },
  }
  return synthesize(spec, { one: (i) => a[i], two: (i) => b[i] })
}
test('transitive agreement is independent of private naming, values and ordering', () => {
  const a = run([1, 2, 4, 6], [2, 3, 5, 6])
  const b = run(['b', 'c', 'e', 'z'], ['a', 'b', 'd', 'z'])
  assert.deepEqual(a.tables, [[0, 0, 1, 2]])
  assert.deepEqual(b.tables, a.tables)
  assert.equal(a.reports[0].disputed, 3)
  assert.equal(a.reports[0].publicValues, 3)
  assert.equal(a.reports[0].rawValues, 6)
})
test('explicit labels cover each class exactly once', () => {
  const a = [1, 2, 4],
    b = [2, 3, 4]
  const low = { at: [0], value: 'low' },
    high = { at: [2], value: 'high' }
  assert.deepEqual(run(a, b, { labels: [high, low] }).tables, [
    ['low', 'low', 'high'],
  ])
  assert.throws(
    () => run(a, b, { labels: [low, { at: [1], value: 'high' }] }),
    /collapse/,
  )
  assert.throws(
    () => run(a, b, { labels: [low, { at: [20], value: 'high' }] }),
    /outside/,
  )
  assert.throws(
    () => run(a, b, { labels: [low, { at: [2], value: 'low' }] }),
    /distinct/,
  )
  assert.throws(() => run(a, b, { minClasses: 3 }), /only 2/)
  assert.throws(() => run([1, 2], [2, 3]), /only 1/)
})
test('exact mode reports the first public input and omits private values', () => {
  assert.deepEqual(run([1, null], [1, null], { mode: 'exact' }).tables, [
    [1, null],
  ])
  assert.throws(
    () => run([1, 2, 'DO_NOT_RELEASE'], [1, 2, 3], { mode: 'exact' }),
    (e) => e.message.includes('[2]') && !e.message.includes('DO_NOT_RELEASE'),
  )
  assert.throws(
    () => run([1, 2], [1, 2], { variants: ['one', 'one'] }),
    /distinct variant/,
  )
  assert.throws(() => run([1, 2], [1, 2], { mode: 'typo' }), /choose exact/)
})
test('every pair of binary rules on three inputs gives the finest partition or fails closed', () => {
  for (let k = 0; k < 64; k++) {
    const a = [0, 1, 2].map((i) => (k >> i) & 1),
      b = [3, 4, 5].map((i) => (k >> i) & 1)
    if (a.some((v, i) => v !== b[i]) || new Set(a).size === 1)
      assert.throws(() => run(a, b), /only 1/)
    else
      assert.deepEqual(
        run(a, b).tables[0],
        a.map((x) => (x === a[0] ? 0 : 1)),
      )
  }
})
test(
  'a 256-model build matches a pair and an independent reference, including signatures',
  demo,
)
