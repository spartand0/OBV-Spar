import { action } from './vendor/tuning'
export function inspect(sensor: string, band: number, reading: number) {
  return { action: action(sensor, band, reading) }
}
