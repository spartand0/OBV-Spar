import { check, defaultRule, type Rule } from './rules'

// A single account. The balance is a true private field: it never appears in
// the module's public surface and cannot be read from a loaded release.
export class Account {
  #balance = 0
  readonly id: string
  constructor(id: string) {
    if (!id) throw new Error('account id is required')
    this.id = id
  }
  get balance(): number {
    return this.#balance
  }
  apply(delta: number, rule: Rule = defaultRule): number {
    check(rule, this.#balance, delta)
    this.#balance += delta
    return this.#balance
  }
}
