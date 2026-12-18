exports.energy = function energy(samples, gain) {
  let sum = 0
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i] * gain
    sum += x * x
  }
  return samples.length ? sum / samples.length : 0
}
