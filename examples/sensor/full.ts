import { severity } from './vendor/tuning'
export function inspect(sensor: string, band: number, reading: number) {
  const level = severity(sensor, band, reading)
  return {
    action:
      level === 'critical' ? 'alarm' : level === 'high' ? 'warn' : 'sample',
  }
}
