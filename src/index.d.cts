export type Key = string | Uint8Array
export interface Gate {
  baseline: string
  fixtures: string
  exportName?: string
  maxOverhead?: number
}
export interface OutputOptions {
  entry: string
  out: string
  privateKey: Key
}
export interface StripOptions {
  /** Remove `debugger` statements. Defaults to true when strip is enabled. */
  debugger?: boolean
  /** Remove `console.*` calls. Changes output of code that logs; opt in. */
  console?: boolean
  /**
   * Rename internal properties whose names match this regular-expression
   * source. Use a private naming convention (e.g. "_$") so public names are
   * preserved. Powerful and application-specific: test the release.
   */
  mangleProps?: string
  /** Drop extracted legal comments instead of emitting NOTICE.txt. */
  legal?: boolean
}
export interface Elimination {
  dropConsole: boolean
  dropDebugger: boolean
  mangleProps: string | null
  legalComments: 'external' | 'none'
}
export interface Assessment {
  edition: 'Base' | 'A' | 'B' | 'C' | 'D'
  /** Vendor-only counts for the declared private alternatives. */
  counterfactuals?: Array<{
    name: string
    mode: 'exact' | 'classes'
    inputs: number
    variants: number
    disputed: number
    rawValues: number
    publicValues: number
  }>
  customer: string
  disclosures: Array<{
    export: string
    cases: number
    distinct: number
    findings: Array<{
      path: string
      distinct: number
      signal: 'direct' | 'separates-samples' | 'partial'
    }>
  }>
  workflow: boolean
  exposed?: string[]
  modules: Array<
    Array<{
      operation: string
      projection?: {
        reduction: number
        originalClasses: number
        emittedClasses: number
        originalBoundaries: number
        emittedBoundaries: number
      }
      kind: string
      cells: number
      witnesses: number
      slots: number
      probes: Array<{ queries: number; exact: number; total: number }>
    }>
  >
}
export interface CompilerReport {
  customer: string
  inputs: number
  outputs: number
  edges: number
  dependencies: Record<string, string[]>
  external: string[]
  unresolved: string[]
  dynamic: Record<string, number>
  constant_folds: Record<string, number>
  specializations: Record<string, number>
  native: string[]
  outcomes: Record<string, number>
  pruned: string[]
  adaptive?: {
    selected: string[]
    fallback: string[]
    rounds: Array<
      Array<{
        module: string
        export: string
        matches: number
        baselineNs: number[]
        candidateNs: number[]
        won?: boolean
      }>
    >
  }
}
export interface BuildOptions extends OutputOptions {
  /** Private X report, never included in the release. Throw to reject the build. */
  onReport?: (report: CompilerReport) => void | Promise<void>
  /** Staged backend options. Entry paths are relative to the input directory. */
  entries?: string[]
  config?: string
  dependencies?: string
  /** Trusted input fixtures. Enables profiling that runs code on the build host. */
  probes?: string
  mode?: 'portable' | 'bytecode'
  /** Defaults to true for bytecode. Staged directories always use continuous checks. */
  guard?: boolean
  platform?: 'node' | 'browser'
  format?: 'cjs' | 'esm'
  keepNames?: boolean
  customer?: string
  features?: Record<string, boolean>
  exclude?: string[]
  expose?: string[]
  edition?: 'A' | 'B' | 'C' | 'D'
  /** Receives vendor metrics after verification and before publication. Throw to reject. */
  onAssessment?: (report: Assessment) => void | Promise<void>
  /** Trusted vendor-only JSON file. Executes declared modules at build time. */
  policy?: string
  /** Emit portable lookups from the declared finite functions only. */
  outcomesOnly?: boolean
  gate?: Gate
  /** Opt-in information elimination. `true` applies safe defaults. */
  strip?: boolean | StripOptions
}
export interface Manifest {
  product: 'Obv-Spar'
  version: string
  format: 1
  customer?: string
  platform?: 'node' | 'browser'
  moduleFormat?: 'cjs' | 'esm'
  runtime?: {
    node: string
    v8: string
    platform: string
    arch: string
    tag: number
  } | null
  compiler?: 'X'
  mode: 'portable' | 'bytecode' | 'tree' | 'guard'
  entries?: string[]
  modules?: number
  integrity?: 'continuous'
  files: Record<string, string | null>
  edition?: 'A' | 'B' | 'C' | 'D'
  outcomesOnly?: true
  isolation?: {
    emittedStates?: number
    decisionSlots?: number
    modules: number
    functions: number
    rows: number
    machines: number
    states: number
    transitions: number
  }
  elimination?: Elimination
  measurement?: {
    fixtures: number
    baselineUs: number
    releaseUs: number
    overhead: number
    maxOverhead: number
  }
}
export function build(options: BuildOptions): Promise<Manifest>
export function verify(
  dir: string,
  publicKey: Key,
  expected?: {
    customer?: string
    pin?: string
    outcomesOnly?: true
    guard?: true
  },
): Manifest
export interface Observation {
  rps: number
  p50: number
  p95: number
}
export function compare(
  input: { samples: { original: Observation[]; compiled: Observation[] } },
  budget?: number,
): { budget_percent: number; pass: boolean } & Record<
  keyof Observation,
  {
    rounds: number
    original: number
    compiled: number
    change_percent: number
  }
>
export function keygen(dir: string): void
export function seal(options: OutputOptions): Manifest
export function guard(
  options: OutputOptions & { entries: string[]; dependencies?: string },
): {
  modules: number
  files: number
  pin: string
  launcher: string
}
export function verifyGuarded(
  dir: string,
  key: Key,
  options?: { pin?: string },
): {
  format: 1
  mode: 'guard'
  entries: string[]
  modules: number
  files: Record<string, string | null>
}
export const flags: readonly string[]
export function archive(options: {
  entry: string
  out: string
  customer: string
  target: string
  pin?: string
  publicKey: Key
}): {
  customer: string
  target: string
  pin: string
  sha256: string
  files: string[]
}
