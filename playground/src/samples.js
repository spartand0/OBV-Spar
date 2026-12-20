export const defaults = {
  language: 'ts',
  edition: 'D',
  kind: 'function',
  name: 'fee',
  domain: [{ min: 0, max: 15 }],
  customer: 'demo',
  projection: null,
  cases: null,
  features: {},
  forbidden: [],
  compact: false,
  format: 'esm',
}
export const samples = [
  {
    label: 'Pricing tiers',
    file: 'pricing',
    args: [6],
    params: ['units'],
    code: `// Private pricing rule
export function fee(units: number): number {
  const base = 125
  const tier = Math.floor(units / 4)

  return base + tier * 25
}`,
  },
  {
    label: 'Shipping rates',
    file: 'shipping',
    name: 'shipping',
    language: 'js',
    domain: [['local', 'express'], { min: 1, max: 20 }],
    args: ['express', 4],
    params: ['service', 'kg'],
    code: `// Flat rate plus weight in kilograms
export function shipping(service, kg) {
  const base = service === 'express' ? 1200 : 450
  const excess = Math.max(0, kg - 3)

  return base + excess * 75
}`,
  },
  {
    label: 'Sensor readings',
    file: 'sensor',
    name: 'action',
    publicStrings: ['idle', 'watch', 'stop'],
    domain: [{ min: 0, max: 99 }],
    args: [64],
    params: ['reading'],
    projection: { from: 'severity', map: 'label' },
    cases: [
      { args: [10], secret: 0 },
      { args: [45], secret: 1 },
      { args: [64], secret: 2 },
      { args: [72], secret: 2 },
      { args: [97], secret: 3 },
    ],
    code: `export function severity(x: number) {
  return x < 25 ? 0 : x < 60 ? 1 : x < 90 ? 2 : 3
}
export function label(level: number) {
  return ['idle', 'idle', 'watch', 'stop'][level]
}
export function action(reading: number) {
  return label(severity(reading))
}`,
  },
  {
    label: 'Customer discount',
    file: 'discount',
    language: 'js',
    name: 'price',
    domain: [{ min: 0, max: 100 }],
    customer: 'premium',
    features: { PREMIUM: true },
    args: [80],
    params: ['price'],
    code: `// Switch PREMIUM in Policy → Advanced
export function price(subtotal) {
  const discount = OBV_FEATURES.PREMIUM ? 0.2 : 0
  return Math.round(subtotal * (1 - discount))
}
export function internalCost() {
  return 39
}`,
  },
  {
    label: 'Turnstile machine',
    file: 'turnstile',
    kind: 'machine',
    name: 'gate',
    edition: 'B',
    domain: ['coin', 'push'],
    args: ['coin', 'push', 'push'],
    code: `// The machine helper is built in
export const gate = machine('locked', (state, event) => {
  if (event === 'coin') return ['open', 'ready']
  if (state === 'open') return ['locked', 'enter']
  return ['locked', 'wait']
})`,
  },
  {
    label: 'Portable bundle',
    file: 'cart',
    kind: 'bundle',
    name: 'total',
    language: 'js',
    args: [[12, 19, 3]],
    compact: true,
    code: `// Ordinary JS stays in the delivery
export function total(prices) {
  const sum = prices.reduce((a, b) => a + b, 0)
  return { count: prices.length, sum }
}`,
  },
  {
    label: 'Node compiler',
    file: 'editions',
    language: 'js',
    kind: 'node',
    entry: 'editions.cjs',
    files: [['layouts.cjs', __LAYOUTS__]],
    name: 'compile',
    format: 'cjs',
    compact: true,
    code: __NODE_EXAMPLE__,
  },
]
export const table = `// Another private implementation
export function fee(units: number): number {
  const prices = [
    125, 125, 125, 125,
    150, 150, 150, 150,
    175, 175, 175, 175,
    200, 200, 200, 200
  ]
  return prices[units]
}`
