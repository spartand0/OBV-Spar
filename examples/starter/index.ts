import { fee } from './vendor/fees'

export function quote(units: number) {
  return { cents: fee(units) }
}
