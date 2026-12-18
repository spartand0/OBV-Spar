// A larger, stateful, multi-module example application: an in-memory account
// ledger assembled from several modules. It is built by the same compiler with
// no application-specific configuration, and serves as the permanent
// cross-mode regression workload (see test/regression.test.cjs).
import { Ledger, type Statement } from './ledger'
import { toCents } from './money'

export { Ledger } from './ledger'
export { Account } from './accounts'
export { defaultRule } from './rules'
export type { Rule } from './rules'
export type { Entry, Statement } from './ledger'
export { toCents, sum, format } from './money'

export function createLedger(): Ledger {
  return new Ledger()
}

// Pure, synchronous, non-mutating, plain-value in/out: a valid workload for the
// comparison gate and benchmark, driven from the same multi-module build.
export function netPosition(deltas: number[], rate: number): number {
  let acc = 0
  for (let i = 0; i < deltas.length; i++) acc += Math.round(deltas[i] * rate)
  return toCents(acc / 100)
}

export type Op =
  | ['open', string]
  | ['post', string, number]
  | ['transfer', string, string, number]

// Replay a program of operations against a fresh ledger and return its state.
export function run(program: Op[]): Statement {
  const ledger = createLedger()
  for (const op of program) {
    if (op[0] === 'open') ledger.open(op[1])
    else if (op[0] === 'post') ledger.post(op[1], op[2])
    else if (op[0] === 'transfer') ledger.transfer(op[1], op[2], op[3])
    else throw new Error('unknown operation')
  }
  return ledger.statement()
}

// CLI entry: `obv-spar run DIR --public-key verify.pem -- '<json program>'`.
if (require.main === module) {
  const program = JSON.parse(process.argv[2] ?? '[]') as Op[]
  console.log(JSON.stringify(run(program)))
}
