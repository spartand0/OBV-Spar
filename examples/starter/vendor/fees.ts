// Only the build machine needs this implementation.
export function fee(units: number) {
  return 125 + 25 * Math.floor(units / 4)
}

export function internalDiagnostics() {
  return 'DEMO_PRIVATE_DIAGNOSTICS'
}
