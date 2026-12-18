import { adjust, monitor } from './vendor/tuning'
export function measure(raw: number, sensor: 'compact' | 'wide') {
  return adjust(raw, sensor)
}
export function history(events: Array<'tick' | 'overload' | 'reset'>) {
  const step = monitor()
  return events.map((e) => step(e))
}
