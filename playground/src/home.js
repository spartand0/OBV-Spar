import { calculator } from './calculator'
import { editor } from './editor'
import { request } from './runner'
import { download } from './package'

if (location.hash === '#node') location.replace('./editor.html#node')

const $ = (name) => document.getElementById(name)
const original = `export function quote(seats: number) {
  const rate = 12
  const free = Math.floor(seats / 5)
  return (seats - free) * rate
}`
const spec = {
  language: 'ts',
  name: 'quote',
  kind: 'function',
  domain: [{ min: 1, max: 20 }],
  format: 'esm',
  edition: 'D',
  customer: 'demo',
  compact: false,
  features: {},
  forbidden: [],
}

const prices = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
})
let revision = 0,
  timer,
  running = false,
  report
const source = editor($('rule'), 'Your TypeScript pricing rule', () =>
  schedule(350),
)

const showQuote = calculator($('seats'), update)
function update(key) {
  const n = Number($('seats').value)
  const value = report?.series[n - 1]
  $('seatCount').textContent = n
  $('unit').textContent = n === 1 ? 'seat' : 'seats'
  $('seats').style.setProperty('--pct', ((n - 1) / 19) * 100 + '%')
  $('amount').textContent = value === undefined ? '…' : prices.format(value)
  const formatted = $('amount').textContent
  const receipt =
    formatted.length > 8 ? '$' + value.toExponential(1) : formatted
  $('readout').textContent = receipt
  $('readout').setAttribute('font-size', Math.min(37, 293 / receipt.length))
  $('paperSeats').textContent = n === 1 ? '1 SEAT' : n + ' SEATS'
  $('paperPrice').textContent = receipt
  $('paperPrice').setAttribute('font-size', Math.min(17, 126 / receipt.length))
  showQuote(!!report, key)
}
function status(state, text) {
  $('status').className = state
  $('status').textContent = text
}

function schedule(delay) {
  revision++
  clearTimeout(timer)
  report = null
  $('inspect').disabled = true
  $('delivery').close()
  $('clientCode').textContent = ''
  update()
  status('pending', 'Checking all 20 prices…')
  timer = setTimeout(compile, delay)
}
async function compile() {
  // Only one worker build may be in flight. Discard any superseded result.
  if (running) return
  running = true
  const current = revision
  try {
    const result = await request('build', { ...spec, code: source.get() })
    if (current !== revision) return
    if (result.blocked)
      throw Error(
        'Use a self-contained pricing function. The advanced editor supports imports.',
      )
    if (
      !result.outcomesOnly ||
      result.series?.length !== 20 ||
      result.name !== 'quote'
    )
      throw Error(
        'Export quote(seats) and return a number for every seat count from 1 to 20.',
      )
    report = result
    update('build')
    $('inspect').disabled = false
    status('ok', 'All 20 prices match the original function')
  } catch (e) {
    if (current === revision) status('error', e.message)
  } finally {
    running = false
    if (current !== revision) {
      clearTimeout(timer)
      timer = setTimeout(compile, 100)
    }
  }
}
$('seats').oninput = () => update()
$('restore').onclick = () => {
  $('seats').value = 6
  source.set(original)
  schedule(0)
}
$('inspect').onclick = () => {
  if (!report) return
  $('clientCode').textContent = report.delivered
  $('delivery').showModal()
}
$('dismiss').onclick = () => $('delivery').close()
$('save').onclick = () => {
  if (report) download('index.mjs', new TextEncoder().encode(report.delivered))
}
source.set(original)
schedule(0)
if (
  'serviceWorker' in navigator &&
  (location.protocol === 'https:' || location.search === '?offline')
)
  navigator.serviceWorker.register('./sw.js').catch(() => {})
