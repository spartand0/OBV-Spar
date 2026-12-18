// Transfer rules. Internal fields use a trailing-underscore convention so a
// release built with `--mangle-props _$` can rename them without disturbing the
// public JSON surface (balances, entries, id, ...), which has no such suffix.
export interface Rule {
  readonly max_: number
  readonly minBalance_: number
}
export const defaultRule: Rule = { max_: 100_000, minBalance_: 0 }
export function check(rule: Rule, balance: number, delta: number): void {
  if (!Number.isInteger(delta)) throw new RangeError('delta must be an integer')
  if (Math.abs(delta) > rule.max_)
    throw new RangeError('exceeds per-transfer limit')
  if (balance + delta < rule.minBalance_)
    throw new RangeError('insufficient funds')
}
