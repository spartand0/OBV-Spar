import { Account } from './accounts'
import { defaultRule, type Rule } from './rules'

export interface Entry {
  readonly account: string
  readonly delta: number
  readonly balance: number
  readonly at: number
}
export interface Statement {
  readonly balances: Record<string, number>
  readonly entries: number
}

// In-memory, stateful across calls within one loaded module: the account map
// and the append-only history accumulate for the lifetime of the Ledger.
export class Ledger {
  #accounts = new Map<string, Account>()
  #history: Entry[] = []
  #seq = 0
  open(id: string): void {
    if (this.#accounts.has(id)) throw new Error('account exists: ' + id)
    this.#accounts.set(id, new Account(id))
  }
  post(id: string, delta: number, rule: Rule = defaultRule): number {
    const account = this.#accounts.get(id)
    if (!account) throw new Error('unknown account: ' + id)
    const balance = account.apply(delta, rule)
    this.#history.push({ account: id, delta, balance, at: ++this.#seq })
    return balance
  }
  transfer(from: string, to: string, amount: number, rule: Rule = defaultRule): void {
    if (!Number.isInteger(amount) || amount < 0)
      throw new RangeError('amount must be a nonnegative integer')
    this.post(from, -amount, rule)
    this.post(to, amount, rule)
  }
  balance(id: string): number {
    const account = this.#accounts.get(id)
    if (!account) throw new Error('unknown account: ' + id)
    return account.balance
  }
  history(): readonly Entry[] {
    return this.#history.slice()
  }
  statement(): Statement {
    const balances: Record<string, number> = {}
    for (const [id, account] of this.#accounts) balances[id] = account.balance
    return { balances, entries: this.#history.length }
  }
}
