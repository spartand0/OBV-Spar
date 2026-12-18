type Calibration = readonly [number, number, number, number]
const tuning: Record<string, Calibration> = {
  pump: [0.41, 0.16, 1.43, 1.03],
  motor: [0.6, 0.27, 1.13, 1.15],
  turbine: [0.33, 0.28, 1.84, 1.52],
  valve: [0.51, 0.11, 1.23, 1.62],
  kiln: [0.71, 0.25, 1.64, 1.09],
  labBench: [0.83, 0.15, 2.01, 1.03],
}
export function latentLevel(sensor: string, band: number, x: number) {
  const [offset, bias, power, gain] = tuning[sensor]
  const scaled = gain * Math.pow(x, power)
  const oscillation = Math.cos(11 * x + offset) * bias
  return (
    scaled +
    oscillation +
    offset +
    band * (0.051 + 0.028 * x) -
    0.0037 * band * band
  )
}
export function normalized(sensor: string, band: number, x: number) {
  const score = latentLevel(sensor, band, x)
  if (score >= 1.81) return 'critical'
  if (score >= 1.34) return 'high'
  if (score >= 1.07) return 'elevated'
  if (score >= 0.62) return 'normal'
  return 'low'
}
export function severity(sensor: string, band: number, reading: number) {
  return normalized(sensor, band, reading / 8191)
}
export function debugTuning() {
  return ['factory-drift-82', tuning.labBench]
}
export function toAction(level: string) {
  return level === 'critical' ? 'alarm' : level === 'high' ? 'warn' : 'sample'
}
export function action(sensor: string, band: number, reading: number) {
  return toAction(severity(sensor, band, reading))
}
