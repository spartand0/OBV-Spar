// Pure integer-cents money helpers. No module state, no side effects.
export function toCents(amount: number): number {
  if (!Number.isFinite(amount)) throw new RangeError('amount must be finite')
  return Math.round(amount * 100)
}
export function sum(values: number[]): number {
  let total = 0
  for (const v of values) total += v
  return total
}
export function format(cents: number): string {
  if (!Number.isSafeInteger(cents)) throw new RangeError('cents must be an integer')
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(cents)
  return sign + '$' + Math.floor(abs / 100) + '.' + String(abs % 100).padStart(2, '0')
}
