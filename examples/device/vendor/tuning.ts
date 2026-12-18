import { machine } from 'obv-spar/model'

// Synthetic calibration. The release is scoped to two sensor variants.
type Sensor = 'compact' | 'wide' | 'factory-lab-only'
const calibration = {
  compact: [0.011, 0.87, -3.4, 1.15],
  wide: [0.009, 1.04, -6.1, 1.28],
  'factory-lab-only': [0.071, 2.4, 19, 1.6],
}
export function adjust(raw: number, sensor: Sensor) {
  const [curve, gain, zero, trim] = calibration[sensor]
  const normalized = raw / 1023
  const correction =
    Math.sin(normalized * Math.PI) * curve + Math.pow(normalized, trim)
  return Math.round(Math.max(0, correction * gain * 1000 + zero))
}

// A session has no public state identifiers. Each event emits an instruction.
type Event = 'tick' | 'overload' | 'reset'
type State = 'vendor_idle' | 'vendor_first_strike' | 'vendor_cutoff'
export const monitor = machine<State, Event, string>(
  'vendor_idle',
  (state, event) => {
    if (event === 'reset') return ['vendor_idle', 'clear']
    if (state === 'vendor_cutoff') return [state, 'stop']
    if (event === 'tick') return ['vendor_idle', 'ok']
    return state === 'vendor_idle'
      ? ['vendor_first_strike', 'warn']
      : ['vendor_cutoff', 'stop']
  },
)

// No API in this release needs vendor diagnostics.
export function factoryDiagnostics() {
  return 'INTERNAL_BENCH_V7'
}
