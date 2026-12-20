import { byteMap, signal } from './bytes'
import { illuminate } from './scene'
import {
  createIcons,
  Orbit,
  Pause,
  Maximize2,
  Minimize2,
  LockKeyhole,
  CodeXml,
  BookOpen,
  Sun,
  Moon,
  Star,
  Boxes,
  ChevronDown,
  RotateCcw,
  Play,
  SlidersHorizontal,
  Upload,
  Layers,
  ArrowRight,
  FileJson,
  Copy,
  Download,
  FlaskConical,
  ChartNoAxesColumn,
  ShieldCheck,
  ArrowUpRight,
  X,
  Check,
  CheckCheck,
  CircleCheck,
  Clock3,
  ShieldAlert,
  LoaderCircle,
  Terminal,
  Lock,
  FileCode2,
  TriangleAlert,
  Activity,
  Square,
} from 'lucide'
import { defaults, samples } from './samples'
import { editor } from './editor'
import { request, start, cancel } from './runner'
import { sign, verify, download, zip } from './package'
const $ = (id) => document.getElementById(id)
const scene = illuminate($('scene'))
const icons = () =>
  createIcons({
    nameAttr: 'data-icon',
    icons: {
      Orbit,
      Pause,
      Maximize2,
      Minimize2,
      LockKeyhole,
      CodeXml,
      BookOpen,
      Sun,
      Moon,
      Star,
      Boxes,
      ChevronDown,
      RotateCcw,
      Play,
      SlidersHorizontal,
      Upload,
      Layers,
      ArrowRight,
      FileJson,
      Copy,
      Download,
      FlaskConical,
      ChartNoAxesColumn,
      ShieldCheck,
      ArrowUpRight,
      X,
      Check,
      CheckCheck,
      CircleCheck,
      Clock3,
      ShieldAlert,
      LoaderCircle,
      Terminal,
      Lock,
      FileCode2,
      TriangleAlert,
      Activity,
      Square,
    },
  })
const icon = (n) => '<i data-icon="' + n + '"></i>'
const show = (id, v) => {
  $(id).hidden = !v
}
const text = (id, t) => ($(id).textContent = t)
const val = (id) => $(id).value
const str = JSON.stringify
const bytes = (s) => {
  let n = new TextEncoder().encode(s).length
  return n < 1024 ? n + ' B' : (n / 1024).toFixed(1) + ' KB'
}
const click = (id, fn) => ($(id).onclick = fn)
const active = (id, is) => {
  $(id).classList.toggle('active', is)
  $(id).setAttribute('aria-pressed', String(is))
}
let timer
function toast(s) {
  text('toast', s)
  show('toast', true)
  clearTimeout(timer)
  timer = setTimeout(() => show('toast', false), 2700)
}
function modal(title, markup) {
  text('modalTitle', title)
  $('modalBody').innerHTML = markup
  icons()
  $('modal').showModal()
}
let sample,
  job,
  changing = false,
  busy = false,
  revision = 0,
  view = 'test',
  runId = 0,
  probeId = 0
const src = editor($('src'), 'Original source', changed)
const out = editor($('out'), 'Client code', () => {})
function put(ed, s, readonly = false) {
  changing = true
  ed.set(s, readonly)
  changing = false
}
function mapFiles() {
  const { pkg, spec } = job
  const module = (p, title) => ({
    name: p.filename,
    bytes: p.files[p.filename],
    title,
  })
  return [
    {
      name: $('filename').textContent,
      bytes: new TextEncoder().encode(spec.code),
      title: 'Source entry',
    },
    module(pkg, 'Client output'),
  ]
}
function signals() {
  $('byteMap').disabled = !job
  const [a, b] = job ? mapFiles() : []
  signal($('sourceSignal'), a?.bytes)
  signal($('clientSignal'), b?.bytes)
}
for (const id of ['byteMap', 'sourceSignal', 'clientSignal'])
  click(id, () => {
    if (!job) return
    modal('Byte map', '')
    byteMap($('modalBody'), ...mapFiles())
  })
$('modal').addEventListener('close', () => {
  if (!$('modal').open && $('modalBody').querySelector('.maps'))
    $('modalBody').replaceChildren()
})
function changed() {
  if (changing) return
  revision++
  if ($('useNode')) renderTest()
  text('srcBytes', bytes(src.get()))
  if (src.get() !== sample.code) text('presetLabel', 'Custom code')
  if (job) {
    $('download').disabled = true
    $('copy').disabled = true
    job = null
    signals()
    status('Edited · recompile', 'accent')
    text('pass', '')
    renderTest()
    selectTab('test')
  }
}
function status(s, cls = '') {
  $('state').className = cls
  $('state').replaceChildren()
  $('state').innerHTML = icon(
    cls === 'ok'
      ? 'CircleCheck'
      : cls === 'bad'
        ? 'TriangleAlert'
        : cls === 'accent'
          ? 'Activity'
          : 'LoaderCircle',
  )
  $('state').append(s)
  icons()
}
function leftTab(policy) {
  active('sourceTab', !policy)
  active('policyTab', policy)
  show('src', !policy)
  show('policy', policy)
  src.measure()
}
function rightTab(manifest) {
  if (!job) return
  active('outputTab', !manifest)
  active('manifestTab', manifest)
  if (job) put(out, manifest ? job.pkg.manifest : job.report.delivered, true)
  out.measure()
}
function info() {
  $('minify').setAttribute('aria-checked', String($('compact').checked))
  updateRange()
  const bundle = ['bundle', 'node'].includes(val('kind')),
    machine = val('kind') === 'machine'
  text('langLabel', val('lang') === 'ts' ? 'TypeScript' : 'JavaScript')
  text('fileIcon', val('lang').toUpperCase())
  $('fileIcon').classList.toggle('js', val('lang') === 'js')
  if (!busy)
    text(
      'runLabel',
      val('kind') === 'node' ? 'Build Node module' : 'Compile & run',
    )
  text('filename', sample.file + '.' + val('lang'))
  text(
    'editionLabel',
    bundle
      ? val('kind') === 'node'
        ? 'Node bundle'
        : 'Bundle only'
      : val('edition') === 'Base'
        ? 'Base lookup'
        : 'Edition ' + val('edition'),
  )
  $('edition').disabled = bundle
  show('domainField', !bundle)
  show('publicStringsField', !bundle && !machine)
  $('sourceMark').replaceChildren()
  $('sourceMark').innerHTML = icon(
    bundle ? 'TriangleAlert' : machine ? 'Activity' : 'ShieldCheck',
  )
  $('sourceMark').append(
    bundle ? 'Logic visible' : machine ? 'Event model' : 'Outcomes only',
  )
  $('sourceMark').title = bundle
    ? 'Bundle mode keeps your implementation in the client.'
    : machine
      ? 'Reachable transitions and results are visible.'
      : 'Only the public contract and verified results enter the emitter.'
  $('sourceMark').classList.toggle('bad', bundle)
  icons()
  $('name').disabled = val('kind') === 'node'
  text(
    'intro',
    bundle
      ? 'Bundle your module. Review which logic remains visible.'
      : 'Compile JavaScript and TypeScript locally in your browser.',
  )
  text(
    'domainTitle',
    machine ? 'Event alphabet' : 'Inputs · one domain per argument',
  )
  text(
    'domainHelp',
    machine
      ? 'List allowed event values, e.g. ["coin","push"].'
      : 'Use an inclusive range or a list of allowed values for each parameter.',
  )
  text(
    'editionInfo',
    bundle
      ? 'Bundle mode ships reachable source logic. It does not replace rules.'
      : {
          Base: 'Generate a direct lookup without Rust.',
          A: 'Rust · check optional projections and compress repeated outcomes.',
          B: 'Rust · select a customer export and minimize machine states.',
          C: 'Rust · use intervals and check optional labeled disclosure cases.',
          D: 'Rust · combine projections, customer builds and disclosure checks.',
        }[val('edition')],
  )
  try {
    const d = JSON.parse(val('domain'))
    text(
      'domainHint',
      bundle
        ? 'All exports'
        : machine
          ? d.length + ' events'
          : d.length === 1 && !Array.isArray(d[0])
            ? 'Range ' + d[0].min + ' – ' + d[0].max
            : d.length + ' arguments',
    )
  } catch {
    text('domainHint', 'Edit inputs')
  }
}
function load(data) {
  sample = structuredClone({ ...defaults, ...data })
  text('presetLabel', sample.label)
  put(src, sample.code)
  for (const k of ['name', 'edition', 'language', 'kind', 'format', 'customer'])
    $(k === 'language' ? 'lang' : k).value = sample[k]
  for (const k of [
    'domain',
    'features',
    'forbidden',
    'publicStrings',
    'projection',
    'cases',
  ])
    $(k).value = sample[k] ? str(sample[k]) : ''
  $('compact').checked = sample.compact
  text('srcBytes', bytes(src.get()))
  info()
  leftTab(false)
}
function config() {
  const spec = {
    entry: sample.entry,
    files: sample.files,
    code: src.get(),
    language: val('lang'),
    compact: $('compact').checked,
  }
  for (const k of ['edition', 'name', 'kind', 'customer', 'format'])
    spec[k] = val(k)
  for (const k of [
    'domain',
    'features',
    'forbidden',
    'publicStrings',
    'projection',
    'cases',
  ]) {
    const empty = {
      features: {},
      forbidden: [],
      publicStrings: [],
      domain: [],
      cases: null,
      projection: null,
    }
    try {
      spec[k] = val(k).trim() ? JSON.parse(val(k)) : empty[k]
    } catch {
      throw Error(
        'Invalid ' + k + ' JSON in Policy. Use double quotes and check commas.',
      )
    }
  }
  return spec
}
function message(title, body, bad = false) {
  show('out', false)
  show('message', true)
  $('message').innerHTML =
    icon(bad ? 'ShieldAlert' : 'LoaderCircle') + '<strong></strong><p></p>'
  $('message').querySelector('strong').textContent = title
  $('message').querySelector('p').textContent = body
  $('message').className = bad ? 'bad' : ''
  icons()
}
function running(on) {
  document.body.classList.toggle('building', on)
  if (on) scene.pulse()
  busy = on
  text(
    'runLabel',
    on
      ? 'Stop'
      : val('kind') === 'node'
        ? 'Build Node module'
        : 'Compile & run',
  )
  $('compile').firstElementChild.replaceWith(document.createElement('i'))
  $('compile').firstElementChild.dataset.icon = on ? 'Square' : 'Play'
  for (const k of ['reset', 'example', 'openFile']) $(k).disabled = on
  icons()
}
async function run() {
  if (busy) {
    runId++
    cancel()
    running(false)
    status('Stopped', 'accent')
    message('Stopped', 'Compile again when ready.')
    return
  }
  const id = ++runId,
    rev = revision
  $('copy').disabled = true
  $('download').disabled = true
  running(true)
  job = null
  signals()
  probeId++
  text('time', '')
  text('outBytes', '')
  text('pass', '')
  status('Compiling…')
  renderTest()
  selectTab('test')
  message('Preparing client output', 'Your source stays on this device.')
  try {
    const spec = config()
    await start()
    if (id !== runId) return
    const report = await request('build', spec)
    if (id !== runId) return
    if (report.blocked) {
      if (revision !== rev)
        throw Error('Source changed. Compile again to use the latest version.')
      status('No output', 'accent')
      message(
        'This module needs Node',
        'No client files were generated. Isolate a bounded function to keep its implementation private.',
      )
      $('message').firstElementChild.replaceWith(document.createElement('i'))
      $('message').firstElementChild.dataset.icon = 'ShieldCheck'
      icons()
      $('test').innerHTML =
        '<div class="inline"><div><h3>Node dependencies detected</h3><p class="hint" id="deps"></p><p class="hint">A Node bundle includes your implementation. Only use it for code you can share.</p></div><button class="btn" id="useNode">Build visible Node bundle</button></div>'
      text('deps', report.dependencies.join(', '))
      click('useNode', () => {
        $('kind').value = 'node'
        $('format').value = 'cjs'
        $('compact').checked = true
        $('projection').value = ''
        $('cases').value = ''
        info()
        run()
      })
      return
    }
    const pkg = await sign(report, spec)
    if (id !== runId) return
    if (rev !== revision)
      throw Error(
        'Source changed during compilation. Compile again to use the latest version.',
      )
    job = { report, pkg, spec }
    signals()
    document.querySelector('.bench-frame').classList.remove('built')
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        document.querySelector('.bench-frame').classList.add('built'),
      ),
    )
    if (report.node)
      text('intro', 'Review the compiled module here. Run native APIs in Node.')
    $('copy').disabled = false
    $('download').disabled = false
    show('out', true)
    show('message', false)
    text('time', report.buildMs.toFixed(1) + ' ms')
    text('outBytes', bytes(report.delivered))
    if (report.name && report.name !== spec.name) $('name').value = report.name
    text('outputLabel', report.node ? 'Node output' : 'Client output')
    status(
      report.node ? 'Build only' : 'Compiled',
      report.node ? 'accent' : 'ok',
    )
    rightTab(false)
    $('pass').disabled = !report.total || spec.kind !== 'function'
    $('pass').title = $('pass').disabled ? '' : 'Explore verified results'
    if (report.total) {
      $('pass').innerHTML =
        icon('CheckCheck') +
        report.total.toLocaleString() +
        ' / ' +
        report.total.toLocaleString() +
        ' verified'
      icons()
    } else text('pass', report.node ? 'Requires Node' : 'Bundle only')
    renderTest()
  } catch (e) {
    if (id !== runId) return
    status('Build failed', 'bad')
    message('Check your source or policy', e.message, true)
  } finally {
    if (id === runId) running(false)
  }
}
function selectTab(page) {
  view = page
  for (const [name, tab] of Object.entries({
    test: 'testTab',
    bench: 'benchTab',
    checks: 'checkTab',
  })) {
    show(name, page === name)
    active(tab, page === name)
  }
  if (page === 'bench') bench()
  if (page === 'checks') checks()
}
function renderTest() {
  if (!job) {
    $('test').innerHTML =
      '<p class="hint">Compile to test the source and client side by side.</p>'
    return
  }
  const { spec, report } = job
  if (report.node) {
    nodePanel()
    return
  }
  $('test').innerHTML =
    '<div class="test-grid"><div id="args" class="inputs"></div><div class="value"><div class="label">' +
    icon('CodeXml') +
    'Original result</div><pre id="original">…</pre></div><div class="value"><div class="label">' +
    icon('FileCode2') +
    'Client result <span id="match"></span></div><pre id="client">…</pre></div></div>'
  icons()
  const params = []
  const add = (label) => {
    const el = document.createElement('div')
    el.innerHTML = '<label></label><div class="row"></div>'
    $('args').append(el)
    el.firstChild.textContent = label
    return el.lastChild
  }
  if (spec.kind === 'function') {
    spec.domain.forEach((d, i) => {
      const label = sample.params?.[i] || 'arg' + (i + 1)
      const row = add(report.name + '( ' + label + ' )')
      const value = sample.args?.[i]
      if (Array.isArray(d)) {
        const list = document.createElement('select')
        list.setAttribute('aria-label', label)
        d.forEach((v, n) => list.add(new Option(str(v), n)))
        list.selectedIndex = Math.max(0, d.indexOf(value))
        list.onchange = probe
        row.append(list)
        params.push(() => d[list.selectedIndex])
      } else {
        const range = document.createElement('input'),
          num = document.createElement('input')
        range.type = 'range'
        num.type = 'number'
        for (const el of [range, num]) {
          el.min = d.min
          el.max = d.max
          el.value =
            Number.isSafeInteger(value) && value >= d.min && value <= d.max
              ? value
              : d.min
          el.setAttribute('aria-label', label + (el === range ? ' slider' : ''))
          row.append(el)
        }
        const fill = () => {
          const pct =
            d.max === d.min
              ? 100
              : ((Number(range.value) - d.min) * 100) / (d.max - d.min)
          range.style.setProperty('--pct', pct + '%')
        }
        fill()
        range.oninput = () => {
          num.value = range.value
          fill()
          probe()
        }
        num.oninput = () => {
          range.value = num.value
          fill()
          probe()
        }
        params.push(() => (num.value === '' ? null : Number(num.value)))
      }
    })
    if (!params.length) text('args', report.name + '()')
    job.args = () => params.map((f) => f())
    sparkline()
  } else {
    const row = add(
      spec.kind === 'machine'
        ? 'Events in order · JSON array'
        : 'Arguments · JSON array',
    )
    row.innerHTML =
      '<input type="text" aria-label="JSON arguments" spellcheck="false">'
    const input = row.firstChild
    input.value = str(sample.args || [])
    input.oninput = probe
    job.args = () => JSON.parse(input.value)
  }
  probe()
}
async function probe() {
  const id = ++probeId
  try {
    const args = job.args()
    if (job.report.series)
      Array.from(document.querySelectorAll('.spark button')).forEach((b, i) =>
        b.classList.toggle('current', job.spec.domain[0].min + i === args[0]),
      )
    const res = await request('test', args)
    if (id !== probeId || !job) return
    for (const [key, val] of [
      ['original', res.a],
      ['client', res.b],
    ]) {
      text(key, val.error || str(val.value))
      $(key).className = val.error ? 'bad' : ''
    }
    text('match', res.match ? '✓ Match' : 'Different')
    $('match').className = res.match ? 'ok' : 'bad'
  } catch {
    if (id === probeId && job) {
      text('original', 'Check arguments')
      text('client', '—')
      text('match', '')
    }
  }
}
function choose() {
  if (busy) run()
  load(samples[Number(val('example'))])
  run()
}
samples.forEach((s, i) => $('example').add(new Option(s.label, String(i))))
$('example').onchange = choose
click('reset', choose)
click('compile', run)
click('sourceTab', () => leftTab(false))
click('policyTab', () => leftTab(true))
click('domainHint', () => {
  leftTab(true)
  $('domain').focus()
})
click('outputTab', () => rightTab(false))
click('manifestTab', () => rightTab(true))
for (const [id, tab] of [
  ['testTab', 'test'],
  ['benchTab', 'bench'],
  ['checkTab', 'checks'],
])
  click(id, () => selectTab(tab))
for (const id of [
  'lang',
  'edition',
  'name',
  'kind',
  'customer',
  'format',
  'compact',
  'domain',
  'projection',
  'cases',
  'features',
  'forbidden',
  'publicStrings',
]) {
  $(id).oninput = () => {
    changed()
    info()
  }
}
click('close', () => $('modal').close())
function animationLabel(paused) {
  const label = paused ? 'Play animation' : 'Pause animation'
  $('animate').title = label
  $('animate').setAttribute('aria-label', label)
  $('animate').innerHTML = icon(paused ? 'Play' : 'Pause')
  icons()
}
animationLabel(scene.paused)
show('visuals', !$('scene').hidden)
for (const name of ['orbit', 'plates'])
  click(name, () => {
    const orbit = name === 'orbit'
    scene.setOrbit(orbit)
    $('scene').title = orbit ? 'Drag to spin' : 'Click to pulse'
    active('orbit', orbit)
    active('plates', !orbit)
  })
$('scene').addEventListener('motionchange', () => animationLabel(scene.paused))
click('animate', () => animationLabel(scene.toggle()))
click('focusMode', () => {
  const focused = document.body.classList.toggle('focused')
  const label = focused ? 'Exit focus mode' : 'Focus editors'
  $('focusMode').title = label
  $('focusMode').setAttribute('aria-label', label)
  $('focusMode').innerHTML = icon(focused ? 'Minimize2' : 'Maximize2')
  icons()
  src.measure()
  out.measure()
  window.scrollTo({ top: 0, behavior: 'instant' })
})
document.querySelector('.flow').onclick = run
click('minify', () => {
  $('compact').checked = !$('compact').checked
  changed()
  info()
  if (!busy) run()
})
click('theme', () => {
  const light = document.documentElement.classList.toggle('light')
  scene.redraw()
  $('theme').innerHTML = icon(light ? 'Moon' : 'Sun')
  icons()
})
click('copy', async () => {
  try {
    await navigator.clipboard.writeText(out.get())
    toast('Copied to clipboard')
  } catch {
    toast('Select the code and copy it manually.')
  }
})
click('openFile', () => $('file').click())
$('file').onchange = async () => {
  const files = Array.from($('file').files)
  $('file').value = ''
  await readModules(files)
}
document.addEventListener('keydown', (e) => {
  if ($('modal').open || e.defaultPrevented) return
  if (e.key === 'Escape' && document.body.classList.contains('focused'))
    $('focusMode').click()
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
    e.preventDefault()
    run()
  }
})
if (!/Mac|iPhone|iPad/.test(navigator.platform))
  document.querySelector('kbd').textContent = 'Ctrl ↵'
function bench() {
  const current = job
  if (!current)
    return text('bench', 'Compile your module before running the benchmark.')
  if (job.report.node)
    return text(
      'bench',
      'This build needs Node APIs. Benchmark the downloaded file on the target host.',
    )
  if (job.spec.kind === 'machine')
    return text(
      'bench',
      'State machines are verified by replaying reachable transitions. Select a function to measure call time.',
    )
  $('bench').innerHTML =
    `<div class="stack"><div class="inline"><div><h3>Call time in QuickJS</h3><p class="hint">Median of seven warm batches using your test inputs. Node and native browser timings can differ.</p></div><button class="btn" id="measure">${icon('Play')} Run benchmark</button></div><div id="chart"></div></div>`
  icons()
  click('measure', async () => {
    const element = $('measure')
    element.disabled = true
    text('chart', 'Warming up both functions…')
    try {
      const { source, output, calls } = await request('bench', current.args())
      if (current !== job || view !== 'bench' || !element.isConnected) return
      const top = Math.max(source, output, 1)
      $('chart').innerHTML =
        [
          ['Original', source],
          ['Client', output],
        ]
          .map(
            ([label, ns]) =>
              `<div class="metric"><span>${label}</span><div><b style="width:${(ns / top) * 100}%"></b></div><code>${ns.toFixed(1)} ns</code></div>`,
          )
          .join('') +
        `<small>${calls.toLocaleString()} calls per batch · Includes the call harness. Build, startup and signing time are excluded.</small>`
    } catch (e) {
      if (element.isConnected) text('chart', e.message)
    } finally {
      element.disabled = false
    }
  })
}
function checks() {
  if (!job)
    return text('checks', 'Compile first to inspect the release checks.')
  const { pkg, report, spec } = job
  if (report.node) {
    $('checks').innerHTML =
      '<div class="inline"><div><h3></h3><p class="hint">Node dependencies and runtime behavior must be tested on your host.</p></div><button class="btn" id="nodeHelp">Why Node?</button></div>'
    $('checks').querySelector('h3').textContent = pkg.pub
      ? 'Signature verified · Node bundle'
      : 'Unsigned Node bundle'
    click('nodeHelp', openSources)
    return
  }
  const op = report.stats.assessment?.[0],
    projection = op?.projection,
    probe = report.disclosure
  $('checks').innerHTML = `<div class="stack"><div class="inline">
 <div><h3>${pkg.pub ? 'Signature verified' : 'Unsigned preview'}</h3><p class="hint">${pkg.pub ? 'Ed25519 · Signed with a temporary key for this tab. Test a one-byte change to a copy.' : 'Your browser does not support Ed25519 signing. Only JS download is available.'}</p></div>
 <button class="btn" id="tamper" ${pkg.pub ? '' : 'disabled'}>${icon('ShieldAlert')} Test tampering</button></div><div id="verdict" hidden></div>
 <div class="checklist"><div><b>${report.total ? report.total.toLocaleString() + ' ' + (report.stats.machines ? 'transitions' : 'inputs') + ' verified' : 'Sample only'}</b>
 <p class="hint">${report.total ? 'Replayed against the generated module.' : 'No exhaustive verification in bundle mode.'}</p></div>
 <div><b>${op ? 'Rust · ' + op.kind : spec.kind === 'bundle' ? 'esbuild · bundle' : 'Direct lookup'}</b>
 <p class="hint">${projection ? projection.originalClasses + ' private classes → ' + projection.emittedClasses + ' public results' : report.stats.machines ? report.stats.states + ' reachable states' : spec.kind === 'bundle' ? 'Ordinary bundled code remains visible.' : 'All allowed results can be observed.'}</p></div>
 <div><b>${probe ? probe.cases + ' labeled probes' : 'Disclosure analysis'}</b><p class="hint" id="findings"></p></div></div>
 <div class="hint">Client SHA-256 <span class="code">${pkg.digest}</span></div></div>`
  text(
    'findings',
    probe
      ? probe.findings.map((f) => f.path + ' · ' + f.signal).join(', ') ||
          'No varying fields in this sample.'
      : 'Add labeled cases in Policy with C or D, or try Sensor readings.',
  )
  icons()
  click('tamper', async () => {
    const button = $('tamper')
    button.disabled = true
    try {
      const valid = await verify(pkg),
        edited = await verify(pkg, true)
      if (!button.isConnected) return
      show('verdict', true)
      const success = valid && !edited
      text(
        'verdict',
        success
          ? '✓ Original accepted. Modified copy rejected by the manifest hash check.'
          : 'Verification returned an unexpected result.',
      )
      $('verdict').className = success ? 'ok' : 'bad'
    } finally {
      button.disabled = false
    }
  })
}
click('download', () => {
  if (!job) return toast('Compile the current source first.')
  const { pkg, spec } = job
  modal(
    'Download client files',
    `<p>${['bundle', 'node'].includes(spec.kind) ? 'This bundle can contain your source logic.' : 'The module contains all public outcomes. Inspect it before sharing.'}</p>
    <div class="inline"><button class="btn" id="module0">${icon('FileCode2')} ${pkg.filename}</button>
    <button class="btn primary" id="zip0" ${pkg.pub ? '' : 'disabled'}>${icon('Download')} Signed ZIP</button></div>
    <p class="hint">${pkg.pub ? 'The ZIP includes the client, manifest, signature and demo public key. Use independently trusted keys for production.' : 'Use a browser with Ed25519 support to create a signed ZIP.'}</p>`,
  )
  click('module0', () => download(pkg.filename, pkg.files[pkg.filename]))
  click('zip0', () => download('obv-spar.zip', zip(pkg)))
})
click('guide', () =>
  modal(
    'Playground guide',
    `
<p><b>1. Start with an example.</b> Choose Pricing tiers and move the input slider. Edit the rule, then compile again with Ctrl or ⌘ + Enter. Use the upload icon to choose a file or a group of sibling JS and TS modules. Select the entry file if prompted.</p>
<p><b>Workspace controls.</b> Use the expand arrows for more editor space and press Escape to return. Toggle Minify to rebuild with compact output. Drag the spinning core, switch scenes or pause above the toolbar. The byte map shows the source entry next to its compiled module.</p>
<p><b>2. Define your contract.</b> In Policy, choose one exported synchronous function. Set an array of input domains, one per argument. For two inputs, try <code>[["local","express"],{"min":1,"max":20}]</code>. Outcomes only accepts finite numbers, booleans, null and text explicitly listed in Public strings. Every published result can be copied. The 262,144-cell limit and time limits apply.</p>
<p><b>3. Choose an edition.</b> Base uses direct lookups. The Rust editions support projections (A), customer builds and reduced states (B), labeled disclosure probes (C), or a combination (D). Try the sensor example for projections and disclosure. Flags such as <code>OBV_FEATURES.PREMIUM</code> come from Advanced policy.</p>
<p><b>4. Check what ships.</b> Inspect the output and signed manifest. Use Checks to try a modified file, or Benchmark to measure calls in the sandbox. Download a portable module or a signed demo ZIP.</p>
<p><b>Other inputs.</b> A state machine uses the built-in <code>machine(initial, step)</code> helper and an array of events. Bundle only keeps ordinary code and accepts JSON arguments. Verify bundled code yourself before running it elsewhere.</p>
<p><b>Browser limits.</b> Use self-contained JS or TS and synthetic data. Code runs in QuickJS with a memory and time limit. The page does not upload or persist your source. Outputs are observable and can be cloned. Local imports resolve from the files you select. Node imports stop a finite build. Choose a visible Node bundle explicitly to keep imported dependencies external. The sandbox does not provide the DOM, Node processes, asynchronous workflows or type checking. Use the CLI for multi-file builds, native Node bytecode, directory sealing and production keys.</p>
<a target="_blank" rel="noopener" href="https://github.com/spartand0/OBV-Spar">Explore the compiler source ${icon('ArrowUpRight')}</a>`,
  ),
)
function nodePanel() {
  const { report: r } = job
  $('test').innerHTML = `<div class="stack">
 <div class="inline"><div><h3>Node bundle · build only</h3>
 <p class="hint">This bundle retains implementation code. Native APIs and processes run only on a Node host.</p></div>
 <div class="row"><button class="btn" id="saveNode">Download .${r.format === 'esm' ? 'mjs' : 'cjs'}</button></div></div>
 <div class="hint">${r.modules} local module${r.modules === 1 ? '' : 's'} · External dependencies <code id="deps"></code></div>
 <div id="needs" class="hint"></div></div>`
  text('deps', r.dependencies.join(', ') || 'None detected')
  const native = r.dependencies.some((id) => /^(node:)?child_process$/.test(id))
  text(
    'needs',
    [
      native
        ? 'The browser cannot launch native processes. Run this file in Node with the required executables and relative assets in place.'
        : '',
      ...r.warnings,
    ]
      .filter(Boolean)
      .join(' '),
  )
  click('saveNode', () =>
    download(job.pkg.filename, job.pkg.files[job.pkg.filename]),
  )
}
function openSources() {
  if (!job?.report?.node) return
  modal(
    'Node build details',
    '<p>Imports and Node APIs can be compiled here. Native operations such as starting subprocesses need a Node host.</p><p class="hint">Minifying keeps implementation logic in the output. Use a separate pure function to replace a bounded rule.</p>',
  )
}
async function readModules(list) {
  if (!list.length) return
  if (
    list.length > 100 ||
    list.reduce((n, f) => n + f.size, 0) > 2 * 1024 * 1024
  )
    return toast('Select up to 100 files totaling 2 MB.')
  const modules = await Promise.all(
    list.map(async (f) => [f.name, await f.text()]),
  )
  const files = modules.filter(([name]) => /\.[cm]?[jt]s$/i.test(name))
  if (!files.length)
    return toast('Select at least one JavaScript or TypeScript file.')
  const select = async (i) => {
    const [entry, code] = files[i]
    if (bytesCount(code) > 65536) return toast('Choose an entry up to 64 KiB.')
    load({
      label: 'Your module',
      file: entry.replace(/\.[^.]+$/, ''),
      entry,
      files: modules.filter(([key]) => key !== entry),
      code,
      language: entry.endsWith('ts') ? 'ts' : 'js',
      args: [6],
    })
    changed()
    leftTab(true)
    toast('Select your export and input domain or choose Node bundle.')
  }
  if (files.length === 1) return select(0)
  modal(
    'Choose the entry module',
    '<p>Files stay in your browser. Local imports resolve by file name. Other imports remain external.</p><select id="entryFile" aria-label="Entry module"></select><button id="chooseFile" class="btn primary">Load project</button>',
  )
  files.forEach(([name], i) => $('entryFile').add(new Option(name, String(i))))
  click('chooseFile', () => {
    $('modal').close()
    select(Number(val('entryFile')))
  })
}
const bytesCount = (s) => new TextEncoder().encode(s).length
function sparkline() {
  const bars = job.report.series
  if (!bars || bars.length < 2) return
  const el = document.createElement('div')
  el.className = 'spark'
  const lo = Math.min(...bars),
    delta = Math.max(...bars) - lo
  bars.forEach((v, i) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.title = i + job.spec.domain[0].min + ' → ' + v
    b.setAttribute('aria-label', 'Test ' + b.title)
    const line = document.createElement('span')
    line.style.height = (delta ? 20 + (80 * (v - lo)) / delta : 60) + '%'
    b.append(line)
    b.onclick = () => {
      const input = $('args').querySelector('input[type=number]')
      input.value = i + job.spec.domain[0].min
      input.oninput()
    }
    el.append(b)
  })
  $('args').firstChild.insertBefore(el, $('args').firstChild.lastChild)
}
async function explore(offset) {
  const current = job
  if (!current || current.spec.kind !== 'function') return
  if (!$('modal').open) modal('Verified inputs', '<p>Loading inputs…</p>')
  try {
    const rows = await request('explore', offset)
    if (!current || current !== job || !$('modal').open) return
    const total = current.report.total
    $('modalBody').innerHTML =
      `<div class="inline"><span>${offset + 1}–${offset + rows.length} of ${total.toLocaleString()}</span><div class="row"><button class="btn" id="prev" ${offset === 0 ? 'disabled' : ''}>Previous</button><button class="btn" id="next" ${offset + rows.length >= total ? 'disabled' : ''}>Next</button></div></div><div class="table"><table><thead><tr><th>Arguments</th><th>Original</th><th>Client</th></tr></thead><tbody></tbody></table></div>`
    const body = $('modalBody').querySelector('tbody')
    for (const row of rows) {
      const tr = body.insertRow()
      for (const value of row) tr.insertCell().textContent = str(value)
      tr.className = str(row[1]) === str(row[2]) ? 'ok' : 'bad'
    }
    click('prev', () => explore(offset - 20))
    click('next', () => explore(offset + 20))
  } catch (e) {
    text('modalBody', e.message)
  }
}
click('pass', () => explore(0))
function updateRange() {
  let axes
  try {
    axes = JSON.parse(val('domain'))
  } catch {}
  const enabled =
    val('kind') === 'function' &&
    Array.isArray(axes) &&
    axes.length === 1 &&
    Number.isSafeInteger(axes[0]?.min) &&
    Number.isSafeInteger(axes[0]?.max)
  show('range', enabled)
  if (enabled) {
    $('minInput').value = axes[0].min
    $('maxInput').value = axes[0].max
  }
}
for (const id of ['minInput', 'maxInput']) {
  $(id).oninput = () => {
    const min = $('minInput').valueAsNumber,
      max = $('maxInput').valueAsNumber
    $('domain').value = str([{ min, max }])
    text(
      'domainHint',
      Number.isSafeInteger(min) && Number.isSafeInteger(max)
        ? 'Range ' + min + ' – ' + max
        : 'Edit inputs',
    )
    changed()
  }
}
if (location.hash === '#node') $('example').value = String(samples.length - 1)
load(samples[Number(val('example'))])
run()
if (
  'serviceWorker' in navigator &&
  (location.protocol === 'https:' ||
    location.search === '?offline' ||
    navigator.serviceWorker.controller)
) {
  navigator.serviceWorker
    .register('./sw.js')
    .then(() => navigator.serviceWorker.ready)
    .then(() => text('local', 'Runs locally · Ready offline'))
    .catch(() => {})
}
