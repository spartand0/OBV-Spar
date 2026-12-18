const schedules = {
  air: [12.4, 31.7, 0.83, 0.38],
  road: [6.2, 17.2, 1.14, 0.22],
  rail: [4.1, 12.9, 1.38, 0.16],
  sea: [2.8, 9.8, 1.53, 0.12],
  testPier: [7.62, 6.26, 0.62, 0.3],
}
const tolls = { local: [0, 1], coast: [2.25, 1.23], inland: [3.72, 1.42] }
export function latentPrice(service, zone, band, x) {
  const [base, rate, exponent, fee] = schedules[service]
  const [flat, multiplier] = tolls[zone]
  const volume = Math.pow(x, exponent) * rate
  const seasonal = fee * Math.sin(13 * x + flat)
  const oversize = Math.max(x - 0.82, 0) * fee * 24
  const factor = 1 - band * (0.026 + 0.011 * x) + 0.0013 * band * band
  return (
    100 * (base + flat + multiplier * (volume + seasonal + oversize)) * factor
  )
}
export function continuous(service, zone, band, x) {
  return Math.round(latentPrice(service, zone, band, x) / 25) * 25
}
export function rate(service, zone, band, weight) {
  return continuous(service, zone, band, weight / 4095)
}
export function traceCosts() {
  return ['audit-dock-97', schedules.testPier]
}
