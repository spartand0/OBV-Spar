'use strict'
const json = JSON.stringify
// Intern JS scalars before crossing the Rust boundary. No strings, identifiers
// or executable vendor code are accepted by the numeric compiler.
function compile(spec, operations, stats, run) {
  const vocab = []
  const input = operations
    .map(({ rows, width = 0, span = 0, next = [], original = [] }) => {
      const rawIds = new Map([...new Set(original)].map((v, i) => [v, i]))
      const values = [...new Set(rows)]
      vocab.push(values)
      const index = new Map(values.map((v, i) => [v, i]))
      return [
        width,
        rows.length,
        span,
        ...rows.map((v) => index.get(v)),
        ...next,
        ...original.map((v) => rawIds.get(v)),
      ].join(' ')
    })
    .join('\n')
  const stdout = run(input, spec.edition, spec.seed)
  const reductions = new Map()
  const layouts = stdout
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
    .filter((x) => {
      if (x.reduction !== undefined) {
        reductions.set(x.reduction, x)
        return false
      }
      return true
    })
  if (layouts.length !== operations.length)
    throw Error('Rust operation count mismatch')
  stats.emittedStates = 0
  stats.decisionSlots = 0
  stats.assessment = []
  return layouts.map((model, op) => {
    const dict = vocab[op],
      { rows, span, width } = operations[op]
    const {
      kind,
      states = 0,
      blocks,
      data,
      shift,
      cuts,
      left,
      right,
      spill,
      ends,
      offsets,
      labels,
    } = model
    // The report stays on the build side. The probes simulate nearest-neighbour
    // recovery with a fixed sampling budget across the flattened input space.
    let slots = 0,
      setup,
      read
    const decode = (ids) => json(ids.map((id) => dict[id]))
    if (kind === 'tiles') {
      slots = cuts.length * 3 + spill.length
      const first = left.map((id, i) => (cuts[i] < 0 ? id : dict[id]))
      setup =
        'const cuts=' +
        json(cuts) +
        ',a=' +
        json(first) +
        ',b=' +
        decode(right) +
        ',spill=' +
        decode(spill) +
        ';'
      setup +=
        'function choose(k){const t=k>>>' +
        shift +
        ',c=cuts[t];return c<0?spill[a[t]+(k&' +
        ((1 << shift) - 1) +
        ')]:k*4<c?a[t]:b[t]}'
      read = (i) => 'choose(' + i + ')'
    } else if (kind === 'intervals') {
      slots = offsets.length + ends.length * 2
      setup =
        'const ends=' +
        json(ends) +
        ',off=' +
        json(offsets) +
        ',labels=' +
        decode(labels) +
        ';'
      setup +=
        'function choose(k){const g=(k/' +
        span +
        ')|0;let lo=off[g],hi=off[g+1]-1;while(lo<hi){const m=(hi+lo)>>>1;if(k*4<ends[m])hi=m;else lo=m+1}return labels[lo]}'
      read = (i) => 'choose(' + i + ')'
    } else {
      slots = data.length + blocks.length
      setup = 'const data=' + (states ? json(data) : decode(data)) + ';'
      if (shift) setup += 'const pages=' + json(blocks) + ';'
      read = (i) =>
        shift
          ? 'data[(pages[(' +
            i +
            ')>>>' +
            shift +
            ']<<' +
            shift +
            ')|((' +
            i +
            ')&' +
            ((1 << shift) - 1) +
            ')]'
          : 'data[' + i + ']'
      if (states) setup += 'const dict=' + json(dict) + ';'
    }
    stats.emittedStates += states
    if (!states) stats.decisionSlots += slots
    const probes = []
    if (!width)
      for (const budget of [64, 256, 1024]) {
        const total = rows.length,
          queries = Math.min(total, budget)
        let exact = 0
        for (let j = 0; j < queries; j++) {
          const start = Math.floor((j * total) / queries),
            end = Math.floor(((j + 1) * total) / queries)
          const guess = rows[(start + end - 1) >>> 1]
          for (let k = start; k < end; k++)
            if (Object.is(guess, rows[k])) exact++
        }
        probes.push({ queries, exact, total })
      }
    stats.assessment.push({
      operation: operations[op].name,
      projection: reductions.get(op),
      kind: states ? 'machine' : kind,
      cells: rows.length,
      slots,
      witnesses: model.witnesses || 0,
      probes,
    })
    return { setup, read }
  })
}
module.exports = { compile }
