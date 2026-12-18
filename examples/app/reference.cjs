// Trusted runnable baseline for the netPosition workload, independent of the
// compiled multi-module build. Keep it behaviourally identical to
// examples/app/index.ts netPosition.
exports.netPosition = function netPosition(deltas, rate) {
  let acc = 0
  for (let i = 0; i < deltas.length; i++) acc += Math.round(deltas[i] * rate)
  return Math.round((acc / 100) * 100)
}
