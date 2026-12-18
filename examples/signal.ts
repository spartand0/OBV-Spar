// A deterministic signal-processing kernel for the benchmark.
export function energy(samples: number[], gain: number) {
  let sum = 0
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i] * gain
    sum += x * x
  }
  return samples.length ? sum / samples.length : 0
}
