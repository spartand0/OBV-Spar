'use strict'
// Development API. The compiler replaces the entire vendor module, including
// this helper. Only an event -> output function is public on each session.
function machine(initial, step) {
  function create() {
    let state = initial
    return (event) => {
      const [next, output] = step(state, event)
      state = next
      return output
    }
  }
  return Object.defineProperty(create, Symbol.for('obv-spar.machine.v1'), {
    value: Object.freeze({ initial, step }),
  })
}
module.exports = { machine }
