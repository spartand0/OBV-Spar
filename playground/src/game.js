import { rounds, settings, candidate } from './rounds'
import { sign, zip, download } from './package'
import { request } from './runner'

const $ = (id) => document.getElementById(id)
const letter = (i) => 'ABC'[i]
const filesEqual = (p, q) =>
  Object.keys(p.files).length === Object.keys(q.files).length &&
  Object.keys(p.files).every(
    (k) =>
      p.files[k].length === q.files[k]?.length &&
      p.files[k].every((b, i) => b === q.files[k][i]),
  )
const arrow =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 12h17m-7-7 7 7-7 7"/></svg>'

// The ink ridges are a decorative print, independent of the file digest.
function printMark() {
  let svg =
    '<svg aria-hidden="true" viewBox="0 0 156 156" class="printMark"><g fill="none" stroke="#191a12" stroke-width="2.5" stroke-linecap="round">'
  for (let i = 0; i < 15; i++) {
    const r = 15 + i * 4
    let d = ''
    for (let n = 0; n < 169; n++) {
      const t = (n * Math.PI) / 84
      const a =
        r +
        Math.sin(t * 3 + i * 0.08) * r * 0.093 +
        Math.cos(t * 2) * 3 +
        Math.cos(t * 5 + i * 0.16) * 2
      const x = 78 + Math.cos(t) * a * 0.89 + Math.sin(t) * 9,
        y = 78 + Math.sin(t) * a * 0.97
      const cut = (n + Math.floor(i * 1.4)) % 59 < 3
      d += (cut || n === 0 ? 'M' : 'L') + x.toFixed(1) + ' ' + y.toFixed(1)
    }
    svg += '<path d="' + d + '"/>'
  }
  return (
    svg +
    '</g><circle cx="78" cy="78" r="22" fill="#191a12"/><path d="M77 64 65 71v14l7 4 14-22 5 4v14l-12 7" fill="none" stroke="#ffdc37" stroke-width="4"/></svg>'
  )
}
function highlight(s) {
  // Only static example text is used here.
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(
      /\b(export|function|return|if|const|let|Math|\d+)\b/g,
      (v) =>
        '<b class="' + (/^\d/.test(v) ? 'number' : 'word') + '">' + v + '</b>',
    )
}

export function setupGame({ modal, inspect }) {
  const root = $('game')
  root.innerHTML = `<div class="game-page">
 <div class="mast">
 <a href="#game" class="mastBrand"><img src="mark.svg" alt="">Obv-Spar</a>
 <div class="gameLinks"><a class="on" href="#game">Source game</a><a href="#playground">Playground</a><a href="#challenge">Compare</a></div>
 <a class="gameStar" href="https://github.com/spartand0/OBV-Spar" target="_blank" rel="noopener">☆ <span>Star on GitHub</span> ↗</a>
 </div>
 <div class="spread">
 <div class="cover">
 <div class="caseIndex"><span class="caseStripe"></span> <span id="gameCase"></span><span class="indexLine"></span> OBV-SPAR LAB</div>
 <h1>Which code<br><span>shipped?</span></h1>
 <p>Select <strong>every source</strong> that builds the exact same client files. Test the package for clues.</p>
 </div>
 <svg class="scribble" viewBox="0 0 210 135" aria-hidden="true"><path d="M6 115C45 27 113 46 92 75S56 28 191 27M164 11l32 16-28 18" stroke="currentColor" stroke-width="4" stroke-linecap="round" fill="none"/></svg>
 <div class="evidence">
 <button id="openEvidence" disabled aria-label="Inspect the target package">
 <span class="rearFolder"></span>
 <span class="document"><span>OBV–SPAR &nbsp; / &nbsp; RELEASE</span><i></i></span>
 <span class="folder">
 ${printMark()}
 <span class="seal">CLIENT COPY</span>
 <span class="sticker"><small id="signedMark">COMPILING</small><b>index.mjs</b><span id="sizeTag">LOCAL BUILD</span><span class="barcode"></span><span id="digestTag">···· ···· ····</span></span>
 <span class="foldLabel">Inspect package &nbsp;↗</span>
 <span class="clip"></span>
 </span></button>
 </div>
 </div>
 <section class="probe">
 <div class="probeTitle"><span></span>Test input</div>
 <label><span id="callName"></span>(<input type="number" id="gameInput" aria-label="Test an input" min="0" value="0">)</label>
 <span>0</span><input type="range" id="gameSlider" aria-label="Test input slider" min="0" value="0"><span id="gameMax"></span>
 <div class="probeResult">${arrow}<span>Result</span><output id="gameAnswer">…</output></div>
 </section>
 <div id="choices"></div>
 <div class="gameAction">
 <div id="caseProgress" aria-label="Choose a round"></div>
 <div class="actRight"><span id="selectedCount" aria-live="polite"></span><button id="checkCase" disabled>Check answer ${arrow}</button></div>
 </div>
 <div class="gameFoot"><button id="instructions">How it works ↗</button><span>JavaScript + Rust · Runs locally</span><a href="#playground">Try your own code ${arrow}</a></div>
 </div>`
  let selected,
    round,
    ready,
    busy = false,
    position = -1,
    serial = 0
  const built = new Map()
  const update = () => {
    $('selectedCount').textContent = busy
      ? 'Building files…'
      : ready
        ? selected.size + ' of 3 selected'
        : 'Build unavailable'
    $('checkCase').disabled = !ready || !selected.size
    $('openEvidence').disabled = !ready
  }
  const seek = (n) => {
    const x = Math.max(0, Math.min(round.max, Math.round(n)))
    $('gameInput').value = $('gameSlider').value = x
    $('gameSlider').style.setProperty('--pct', (x / round.max) * 100 + '%')
    $('gameAnswer').textContent = ready ? ready.answers[x] : '…'
  }
  async function generate(i) {
    const r = rounds[i],
      spec = settings(r)
    const { report, answers, options, summary } = await request('case', i)
    const target = await sign(report, spec)
    for (const option of options) {
      option.pkg = await sign(option.report, spec)
      option.match = filesEqual(option.pkg, target)
      option.first = answers.findIndex((v, n) => option.answers[n] !== v)
    }
    return { report, target, answers, options, summary }
  }
  const select = async (i) => {
    const rev = ++serial
    position = i
    round = rounds[i]
    ready = null
    busy = true
    selected = new Set()
    $('gameCase').textContent = 'CASE 0' + (i + 1) + ' / 03'
    $('signedMark').textContent = 'COMPILING'
    $('sizeTag').textContent = 'LOCAL BUILD'
    $('digestTag').textContent = '···· ···· ····'
    $('gameSlider').max = $('gameInput').max = round.max
    $('gameMax').textContent = round.max
    $('callName').textContent = round.name
    seek(round.start)
    $('choices').innerHTML = round.options
      .map(
        (
          [name],
          n,
        ) => `<button class="sourceCard" aria-pressed="false" id="pick${n}">
   <span class="cardTop"><b>${letter(n)}</b>${name}<span class="boxCheck"></span></span>
   <code>${highlight(candidate(round, n))}</code><span class="cardRule"></span></button>`,
      )
      .join('')
    $('caseProgress').innerHTML = rounds
      .map(
        (_, n) =>
          `<button aria-label="Case ${n + 1}" aria-pressed="${i === n}">0${n + 1}</button>`,
      )
      .join('')
    Array.from($('caseProgress').children).forEach(
      (b, n) => (b.onclick = () => select(n)),
    )
    Array.from($('choices').children).forEach(
      (b, n) =>
        (b.onclick = () => {
          if (selected.has(n)) selected.delete(n)
          else selected.add(n)
          b.setAttribute('aria-pressed', String(selected.has(n)))
          update()
        }),
    )
    update()
    try {
      if (!built.has(i)) built.set(i, generate(i))
      const result = await built.get(i)
      if (rev !== serial) return
      ready = result
      const { target } = ready
      $('signedMark').textContent = target.pub ? '✓ SIGNED' : 'UNSIGNED'
      $('sizeTag').textContent = target.files[target.filename].length + ' BYTES'
      $('digestTag').textContent = target.digest.slice(0, 12).toUpperCase()
      seek(Number($('gameSlider').value))
    } catch (e) {
      built.delete(i)
      if (rev !== serial) return
      $('signedMark').textContent = 'RETRY ↓'
      $('sizeTag').textContent = 'BUILD FAILED'
      $('gameAnswer').textContent = '–'
      $('selectedCount').title = e.message
    } finally {
      if (rev === serial) {
        busy = false
        update()
        if (!ready) {
          $('checkCase').disabled = false
          $('checkCase').textContent = 'Retry build'
        } else $('checkCase').innerHTML = 'Check answer ' + arrow
      }
    }
  }
  $('gameSlider').oninput = (e) => seek(+e.target.value)
  $('gameInput').oninput = (e) => {
    if (e.target.value !== '') seek(+e.target.value)
  }
  $('gameInput').onchange = (e) => seek(+e.target.value)
  $('openEvidence').onclick = () => {
    if (!ready) return
    const { target, report } = ready
    modal(
      'Inspect client package',
      '<p>Actual compiled module · SHA-256</p><code class="digests" id="targetDigest"></code><pre id="publicCode"></pre><button class="btn primary" id="getTarget">Download ' +
        (target.pub ? 'signed ZIP' : 'module') +
        '</button>',
    )
    $('targetDigest').textContent = target.digest
    $('publicCode').textContent = report.delivered
    $('getTarget').onclick = () =>
      target.pub
        ? download('case-' + (position + 1) + '.zip', zip(target))
        : download(target.filename, target.files[target.filename])
  }
  $('instructions').onclick = () =>
    modal(
      'How to play',
      '<p>Move the slider to test the client. Open the yellow folder to inspect the generated code. Pick every candidate you think will compile to the same client files, then check your answer.</p><p>Each case combines private calibration models with different raw scores. Obv-Spar groups scores that have to share an answer, assigns a number to each group, and compiles a lookup. Each candidate is compiled separately using the same settings and temporary signing key.</p><p>We compare every client file, including the signature when supported. Identical bytes cannot identify a single original. They still reveal the public behavior.</p>',
    )
  $('checkCase').onclick = () => {
    if (!ready) {
      select(position)
      return
    }
    const { summary: s, options, target } = ready
    const won = options.every((o, i) => o.match === selected.has(i))
    const letters = options
      .map((o, i) => (o.match ? letter(i) : ''))
      .filter(Boolean)
      .join(' + ')
    modal(
      won ? 'Case solved.' : 'Take another look.',
      `<div class="proofLead"><b>${letters}</b><span>${options.filter((o) => o.match).length === 1 ? 'builds' : 'build'} the same ${Object.keys(target.files).length} files.</span></div>
  <p>The target came from <b>${s.variants} private models</b>. They disagreed on ${s.disputed} of ${s.inputs} inputs. The compiler grouped ${s.rawValues} raw scores into ${s.publicValues} public results. Each candidate below was compiled independently.</p>
  <div class="proofList">${options.map((o, i) => `<div><strong>${letter(i)}</strong><span>${o.match ? 'Byte for byte identical' : o.first < 0 ? 'Different files' : round.name + '(' + o.first + ') gives ' + o.answers[o.first] + ' instead of ' + ready.answers[o.first]}</span><button id="diff${i}">Compare ↗</button></div>`).join('')}</div>
  <p class="hint">The public results can still be copied. When sources give identical files, the files alone cannot tell you which one was used.</p>
  <div class="inline"><button id="openRule" class="btn">Edit a match</button><button id="nextCase" class="btn primary">${position === rounds.length - 1 ? 'Play again' : 'Next case'} ${arrow}</button></div>`,
    )
    options.forEach(
      (o, i) =>
        ($('diff' + i).onclick = () => inspect(target, o.pkg, letter(i))),
    )
    $('openRule').onclick = () => {
      $('modal').close()
      window.open(
        '#case-' +
          position +
          '-' +
          options.findIndex((o) => o.match) +
          '-' +
          $('gameSlider').value,
        '_blank',
        'noopener',
      )
    }
    $('nextCase').onclick = () => {
      $('modal').close()
      select((position + 1) % rounds.length)
      window.scrollTo(0, 0)
    }
  }
  return () => {
    if (position < 0) select(0)
  }
}
