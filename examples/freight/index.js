import { rate } from './vendor/rates'
export function quote(service, zone, band, weight, units = 1) {
  return { net: rate(service, zone, band, weight) * units }
}
export function preview(service, zone, band, weight) {
  return { unit: rate(service, zone, band, weight) }
}
