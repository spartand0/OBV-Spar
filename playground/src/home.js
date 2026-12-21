import { javascriptLanguage } from '@codemirror/lang-javascript'
import { classHighlighter, highlightTree } from '@lezer/highlight'
import { zipSync, strToU8 } from 'fflate'
import { download, hash } from './package'
import { medians } from '../example/benchmark.json'

if (location.hash === '#node') location.replace('./editor.html#node')

const $ = (id) => document.getElementById(id)
const { input, output, flags, pin } = __CHECKOUT__
const from64 = (value) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0))
const isBinary = (name) => /\.(v8|bin)$/.test(name)
const bytes = (file, text) => (isBinary(file) ? from64(text) : strToU8(text))
let noteTimer
function notify(text) {
  $('note').textContent = text
  clearTimeout(noteTimer)
  noteTimer = setTimeout(() => ($('note').textContent = ''), 2400)
}
function menu(open) {
  $('menu').setAttribute('aria-expanded', String(open))
  $('links').classList.toggle('show', open)
}
$('menu').onclick = () => menu(!$('links').classList.contains('show'))
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && $('links').classList.contains('show')) {
    menu(false)
    $('menu').focus()
  }
})
document.addEventListener('click', (e) => {
  if (!$('menu').contains(e.target)) menu(false)
})
function syntax(element, text, typed) {
  const fragment = document.createDocumentFragment()
  const parser = typed
    ? javascriptLanguage.configure({ dialect: 'ts' }).parser
    : javascriptLanguage.parser
  let cursor = 0
  highlightTree(parser.parse(text), classHighlighter, (start, end, cls) => {
    fragment.append(text.slice(cursor, start))
    const part = document.createElement('span')
    part.className = cls
    part.textContent = text.slice(start, end)
    fragment.append(part)
    cursor = end
  })
  fragment.append(text.slice(cursor))
  element.replaceChildren(fragment)
  element.scrollTop = element.scrollLeft = 0
}
function hexView(pre, data) {
  const rows = document.createDocumentFragment()
  const hex = (n, width = 2) =>
    n.toString(16).padStart(width, '0').toUpperCase()
  function row(offset, octets, ascii) {
    const line = document.createElement('span')
    line.className = 'hexRow'
    for (const part of [offset, octets, ascii]) {
      const cell = document.createElement('span')
      cell.textContent = part
      line.append(cell)
    }
    rows.append(line)
  }
  row('HEX', '00 01 02 03  04 05 06 07', 'ASCII')
  for (let i = 0; i < data.length; i += 8) {
    const group = data.subarray(i, i + 8)
    const values = Array.from(group, (n) => hex(n))
    const octets =
      values.slice(0, 4).join(' ') + '  ' + values.slice(4).join(' ')
    const ascii = Array.from(group, (n) =>
      n >= 32 && n < 127 ? String.fromCharCode(n) : '·',
    )
    row(hex(i, 4), octets, ascii.join(''))
  }
  pre.replaceChildren(rows)
  pre.scrollTop = pre.scrollLeft = 0
}
const cache = 'release/module.v8'
function pane(id, files, first, onSelect) {
  const root = $(id),
    tree = root.querySelector('.tree'),
    pre = root.querySelector('pre'),
    copy = root.querySelector('.copy')
  const isOutput = id === 'output'
  let selected = first
  function save() {
    const data = Object.fromEntries(
      Object.entries(files).map(([k, v]) => [k, bytes(k, v)]),
    )
    download('checkout-' + id + '.zip', zipSync(data))
  }
  root.querySelector('.grab').onclick = save
  if (isOutput) $('getRelease').onclick = save
  copy.onclick = async () => {
    const binary = isBinary(selected)
    const text = binary
      ? Array.from(bytes(selected, files[selected]), (n) =>
          n.toString(16).padStart(2, '0'),
        ).join(' ')
      : pre.textContent
    try {
      await navigator.clipboard.writeText(text)
      notify(binary ? 'Copied all bytes as hex' : 'Copied displayed code')
    } catch {
      notify('Select the text and copy it with your keyboard.')
    }
  }
  const buttons = new Map()
  function render() {
    const binary = isBinary(selected)
    if (isOutput) $('fileSize').textContent = ''
    buttons.forEach((b, file) =>
      b.setAttribute('aria-pressed', String(selected === file)),
    )
    const active = buttons.get(selected)
    if (tree.scrollWidth > tree.clientWidth) {
      const offset =
        active.getBoundingClientRect().left - tree.getBoundingClientRect().left
      if (offset < 0 || offset + active.offsetWidth > tree.clientWidth)
        tree.scrollLeft += offset - 8
    }
    root.querySelector('.filebar strong').textContent = selected
      .split('/')
      .at(-1)
    copy.setAttribute(
      'aria-label',
      binary ? 'Copy bytes as hex' : 'Copy ' + id + ' file',
    )
    pre.classList.toggle('hex', binary)
    pre.classList.toggle('exact', !binary)
    if (binary) {
      const data = bytes(selected, files[selected])
      $('fileSize').textContent = data.length.toLocaleString('en-US') + ' bytes'
      pre.setAttribute('aria-label', selected + ' in hexadecimal')
      hexView(pre, data)
    } else {
      syntax(pre, files[selected], selected.endsWith('.ts'))
      pre.setAttribute('aria-label', selected)
    }
  }
  function folder(label, depth) {
    const prefix = document.createElement('div')
    prefix.className = 'directory level' + depth
    prefix.innerHTML = '<svg aria-hidden="true"><use href="#folder"/></svg>'
    prefix.append(label)
    tree.append(prefix)
  }
  tree.replaceChildren()
  tree.scrollLeft = 0
  if (!isOutput) folder('checkout-api', 0)
  const folders = new Set()
  for (const name of Object.keys(files)) {
    const parts = name.split('/')
    const label = parts.pop()
    const depth = isOutput ? 0 : 1
    parts.forEach((dir, i) => {
      if (!folders.has(dir)) folder(dir, i + depth)
      folders.add(dir)
    })
    const b = document.createElement('button')
    const ext = name.split('.').at(-1)
    const icon = document.createElement('b')
    icon.className = ext
    icon.textContent = {
      ts: 'TS',
      js: 'JS',
      cjs: 'JS',
      v8: 'V8',
      json: '{}',
      bin: '01',
      pem: '✱',
    }[ext]
    icon.setAttribute('aria-hidden', 'true')
    b.append(icon, label)
    b.className = 'level' + (parts.length + depth)
    b.title = name
    b.onclick = () => {
      select(name)
      onSelect(name)
    }
    buttons.set(name, b)
    tree.append(b)
  }
  function select(name) {
    selected = name
    render()
  }
  render()
  return select
}
$('run').onclick = () => $('instructions').showModal()
$('close').onclick = () => $('instructions').close()
$('instructions').onclick = (e) => {
  if (e.target === $('instructions')) {
    const r = e.target.getBoundingClientRect()
    if (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    )
      e.target.close()
  }
}

const { runtime } = JSON.parse(output['release/manifest.json'])
const host =
  { darwin: 'macOS', linux: 'Linux', win32: 'Windows' }[runtime.platform] ??
  runtime.platform
const target = ['Node', runtime.node, '·', host, runtime.arch].join(' ')
$('buildLabel').textContent = target
$('runTarget').textContent = target
$('runCommand').textContent = ['node', ...flags, 'release/index.cjs'].join(' ')
const selectInput = pane('input', input, 'src/discount.ts', (file) => {
  selectOutput(file.endsWith('.ts') ? cache : 'release/package.json')
})
const selectOutput = pane(
  'output',
  { [cache]: output[cache], ...output },
  cache,
  (file) => {
    if (file === 'release/package.json') selectInput('src/package.json')
  },
)

async function verifyCopy(edited) {
  const status = $('integrity'),
    button = $('tamper')
  button.disabled = true
  button.textContent = edited ? 'Restore original' : 'Flip one bit'
  status.textContent = 'Checking the signature…'
  status.className = ''
  const value = from64(output[cache])
  if (edited) value[0] ^= 1
  $('size').textContent = value.length.toLocaleString('en-US') + ' bytes'
  try {
    const raw = strToU8(output['release/manifest.json'])
    const key = await crypto.subtle.importKey(
      'spki',
      from64(output['verify.pem'].split('\n')[1]),
      'Ed25519',
      false,
      ['verify'],
    )
    if (
      (await hash(raw)) !== pin ||
      !(await crypto.subtle.verify(
        'Ed25519',
        key,
        from64(output['release/signature.bin']),
        raw,
      ))
    )
      throw Error()
    const files = JSON.parse(output['release/manifest.json']).files
    const mismatch = []
    for (const [file, digest] of Object.entries(files)) {
      const content =
        file === 'module.v8' ? value : bytes(file, output['release/' + file])
      if ((await hash(content)) !== digest) mismatch.push(file)
    }
    if (
      mismatch.length !== (edited ? 1 : 0) ||
      (edited && mismatch[0] !== 'module.v8')
    )
      throw Error()
    status.className = edited ? 'bad' : 'good'
    status.textContent = edited
      ? 'Hash mismatch. The running API would stop.'
      : 'Signature and file hashes match.'
    button.onclick = () => verifyCopy(!edited)
    button.disabled = false
  } catch {
    status.textContent =
      'Verification failed. Use a browser with Ed25519 support on HTTPS or localhost.'
    status.className = 'bad'
  }
}
verifyCopy(false)

const data = [
  [
    'Median requests per second',
    'rps',
    'Higher is better. Guarded V8 led bundled JavaScript in 7 of 12 rounds. The results show no consistent speed advantage.',
  ],
  [
    'Median response time',
    'p50Ms',
    'Lower is better. Half the requests finished in this time or less in a typical round.',
  ],
  [
    '95th percentile response time',
    'p95Ms',
    'Lower is better. This shows how long it took to complete 95% of requests in a typical round.',
  ],
  [
    'Time until the API was ready',
    'startupMs',
    'Lower is better. Guarded V8 verifies the signed package and starts its monitor before serving requests.',
  ],
]
const metrics = Array.from($('metrics').children)
function measure(i) {
  const [label, metric, tip] = data[i]
  const values = [medians.javascript, medians.bytecode, medians.guarded].map(
    (row) => row[metric],
  )
  $('measure').textContent = label
  $('interpretation').textContent = tip
  metrics.forEach((btn, k) => btn.setAttribute('aria-pressed', String(k === i)))
  document.querySelectorAll('.bar').forEach((bar, k) => {
    const n = values[k]
    bar.previousElementSibling.querySelector('strong').textContent =
      metric === 'rps'
        ? Math.round(n).toLocaleString('en-US')
        : n.toFixed(metric === 'startupMs' ? 1 : 3) + ' ms'
    bar.style.setProperty('--width', (n / Math.max(...values)) * 100 + '%')
  })
}
metrics.forEach((b, i) => (b.onclick = () => measure(i)))
measure(0)
if (
  'serviceWorker' in navigator &&
  (location.protocol === 'https:' || location.search === '?offline')
)
  navigator.serviceWorker.register('./sw.js').catch(() => {})
