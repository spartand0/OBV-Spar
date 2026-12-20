// All scenarios use synthetic calibration rules. Candidate results are
// measured from the exact compiled files in the worker.
export const rounds = [
  {
    name: 'level',
    max: 1023,
    start: 640,
    models: 256,
    raw: (n, i) => (n & ~255) + ((n + i) & 255),
    options: [
      ['Formula', 'return Math.floor(n / 256)'],
      [
        'Thresholds',
        'if (n < 256) return 0\nif (n < 512) return 1\nreturn n < 767 ? 2 : 3',
      ],
      ['Bit shift', 'return n >> 8'],
    ],
  },
  {
    name: 'channel',
    max: 31,
    start: 13,
    models: 8,
    raw: (n, i) => (n % 2) * 8 + ((n + i) % 8),
    options: [
      ['Lookup', 'const map = [0, 1, 0, 1]\nreturn map[n % 4]'],
      ['Remainder', 'return n % 2'],
      ['Bit mask', 'return n & 1'],
    ],
  },
  {
    name: 'zone',
    max: 23,
    start: 8,
    models: 12,
    raw: (n, i) => (n < 5 ? 0 : n < 17 ? 12 : 24) + ((n + i) % 12),
    options: [
      ['Rounded', 'return Math.round(n / 12)'],
      ['Count', 'let z = 0\nif (n >= 5) z++\nif (n >= 17) z++\nreturn z'],
      ['Thresholds', 'if (n < 5) return 0\nreturn n <= 17 ? 1 : 2'],
    ],
  },
]
export const candidate = (r, i) =>
  'export function ' +
  r.name +
  '(n) {\n  ' +
  r.options[i][1].replaceAll('\n', '\n  ') +
  '\n}'
export const settings = (r) => ({
  language: 'js',
  format: 'esm',
  edition: 'D',
  customer: 'demo',
  name: r.name,
  kind: 'function',
  features: {},
  forbidden: [],
  domain: [{ min: 0, max: r.max }],
  compact: false,
})
