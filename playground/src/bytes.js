// UTF-8 module bytes, always taken from the current build. No files are stored.
const pageSize = 576
const hex = (n, length = 2) =>
  n.toString(16).toUpperCase().padStart(length, '0')
const glyph = (b) =>
  b === 10
    ? '↵'
    : b === 13
      ? '␍'
      : b === 32
        ? '␣'
        : b === 9
          ? '⇥'
          : b >= 33 && b < 127
            ? String.fromCharCode(b)
            : '·'
const kind = (b) =>
  b <= 32
    ? 'Space'
    : b >= 128
      ? 'UTF-8'
      : b >= 48 && b <= 57
        ? 'Number'
        : (b >= 65 && b <= 90) || (b >= 97 && b <= 122)
          ? 'Letter'
          : 'Symbol'
const kinds = ['Letter', 'Number', 'Symbol', 'Space', 'UTF-8']

// A small sample of the same file in the editor footer.
export function signal(button, file) {
  button.hidden = !file?.length
  button.replaceChildren()
  if (!file?.length) return
  for (let i = 0; i < 44; i++) {
    const value = file[Math.floor((i * file.length) / 44)]
    const bar = document.createElement('span')
    bar.style.height = 3 + (value % 16) + 'px'
    bar.style.opacity = 0.4 + (value % 13) * 0.05
    button.append(bar)
  }
}

function makePanel(panel, { name, bytes, title }, peer) {
  panel.innerHTML = `<div class="fileHeader"><div><small></small><b></b></div><span></span></div>
 <div class="bitmap" tabindex="0" role="slider" aria-valuemin="0" aria-orientation="horizontal"></div>
 <div class="readout"><span></span><strong></strong><code></code><i></i></div>
 <div class="bytesContext"><span></span><mark></mark><span></span></div>
 <div class="byteNav"><button aria-label="Previous page">←</button><span></span><button aria-label="Next page">→</button></div>`
  const find = (selector) => panel.querySelector(selector)
  find('small').textContent = title
  find('b').textContent = name
  find('.fileHeader span').textContent =
    bytes.length.toLocaleString() + ' bytes'
  const grid = find('.bitmap')
  grid.setAttribute('aria-label', title + ' byte offset')
  grid.setAttribute('aria-valuemax', Math.max(0, bytes.length - 1))
  const [prev, next] = panel.querySelectorAll('button')
  const [before, after] = panel.querySelectorAll('.bytesContext span')
  const [offset, byte, bits, symbol] = find('.readout').children
  let start = -1,
    cols = 0,
    current = -1,
    cell = null
  function draw(from) {
    start = from
    const visible = bytes.subarray(start, start + pageSize)
    cols = visible.length <= 160 ? 16 : visible.length <= 288 ? 24 : 32
    const fragment = document.createDocumentFragment()
    for (let n = 0; n < visible.length; n++) {
      const b = visible[n]
      const square = document.createElement('span')
      square.dataset.kind = kind(b)
      square.style.setProperty('--strength', 0.48 + (b % 29) * 0.018)
      if (peer && peer[start + n] !== b) square.classList.add('different')
      fragment.append(square)
    }
    grid.style.setProperty('--cols', cols)
    grid.style.setProperty(
      '--rows',
      Math.max(6, Math.ceil(visible.length / cols)),
    )
    grid.replaceChildren(fragment)
    prev.disabled = start === 0
    next.disabled = start + pageSize >= bytes.length
    find('.byteNav span').textContent =
      (start + 1).toLocaleString() +
      ' – ' +
      (start + visible.length).toLocaleString()
  }
  function select(index) {
    index = Math.max(0, Math.min(bytes.length - 1, index))
    if (current === index) return
    if (start < 0 || index < start || index >= start + pageSize)
      draw(Math.floor(index / pageSize) * pageSize)
    current = index
    cell?.classList.remove('selected')
    cell = grid.children[index - start]
    cell.classList.add('selected')
    const b = bytes[index]
    offset.textContent = '@ ' + hex(index, 6)
    byte.textContent = '0x' + hex(b)
    bits.textContent = b.toString(2).padStart(8, '0')
    symbol.textContent = glyph(b)
    const ascii = (part) =>
      Array.from(part, (c) => (c === 32 ? ' ' : glyph(c))).join('')
    before.textContent = ascii(bytes.subarray(Math.max(0, index - 22), index))
    after.textContent = ascii(bytes.subarray(index + 1, index + 23))
    find('mark').textContent = glyph(b)
    grid.setAttribute('aria-valuenow', index)
    grid.setAttribute(
      'aria-valuetext',
      'Offset ' + index + ', ' + kind(b) + ', hex ' + hex(b),
    )
  }
  if (!bytes.length) {
    grid.textContent = 'Empty file'
    grid.removeAttribute('role')
    grid.tabIndex = -1
    prev.disabled = next.disabled = true
    return
  }
  const inspect = (e) => {
    const rect = grid.getBoundingClientRect()
    const row = Math.floor(
      ((e.clientY - rect.top) / rect.height) *
        Number(grid.style.getPropertyValue('--rows')),
    )
    const col = Math.floor(((e.clientX - rect.left) / rect.width) * cols)
    if (
      col >= 0 &&
      row >= 0 &&
      col < cols &&
      start + row * cols + col < bytes.length
    )
      select(start + row * cols + col)
  }
  grid.onpointermove = inspect
  grid.onpointerdown = inspect
  grid.onkeydown = (e) => {
    const target = {
      ArrowLeft: current - 1,
      ArrowRight: current + 1,
      ArrowUp: current - cols,
      ArrowDown: current + cols,
      Home: 0,
      End: bytes.length - 1,
      PageDown: current + pageSize,
      PageUp: current - pageSize,
    }[e.key]
    if (typeof target === 'number') {
      e.preventDefault()
      select(target)
    }
  }
  prev.onclick = () => select(start - pageSize)
  next.onclick = () => select(start + pageSize)
  select(0)
}
export function byteMap(root, a, b, compare) {
  root.innerHTML = `<div class="byteIntro"><p></p><div class="byteLegend"></div></div>
 <div class="maps"><section></section><section></section></div>
 <p class="mapHelp">Each tile is one byte. Hover, tap or use the arrow keys to inspect it. The line below shows nearby ASCII characters.</p>`
  for (const label of kinds) {
    const item = document.createElement('span')
    item.dataset.kind = label
    item.textContent = label
    root.querySelector('.byteLegend').append(item)
  }
  let summary = 'Source entry and compiled module'
  if (compare) {
    let count = Math.abs(a.bytes.length - b.bytes.length)
    for (let i = 0; i < Math.min(a.bytes.length, b.bytes.length); i++)
      if (a.bytes[i] !== b.bytes[i]) count++
    summary =
      count === 0
        ? 'Identical module bytes'
        : count.toLocaleString() + ' differing offsets marked in red'
  }
  root.querySelector('.byteIntro p').textContent = summary
  const [left, right] = root.querySelectorAll('.maps section')
  makePanel(left, a, compare ? b.bytes : null)
  makePanel(right, b, compare ? a.bytes : null)
}
