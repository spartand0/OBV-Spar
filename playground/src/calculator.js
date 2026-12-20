// The keypad and the range input select the same verified client result.
export function calculator(input, onChange) {
  const get = (id) => document.getElementById(id)
  const machine = document.querySelector('.machine')
  const art = machine.parentElement
  const motion = get('motion')
  const preference = matchMedia('(prefers-reduced-motion: reduce)')
  const pad = Array.from(machine.querySelectorAll('[data-key]'))
  const active = new Set()
  let paused = preference.matches
  let visible = true
  let ready = false
  let idle, printing
  let current = pad.find((b) => b.dataset.key === input.value) ?? pad[0]
  const running = () => ready && !paused && visible && !document.hidden
  const node = (type) => document.createElementNS(machine.namespaceURI, type)
  const label = {
    '−': 'Remove a seat',
    '+': 'Add a seat',
    C: 'Reset to 6 seats',
    print: 'Print this quote again',
  }

  // Use a local coordinate system for the travel of each cap. The chassis
  // and the key positions stay fixed when the keys are pressed.
  for (const [i, button] of pad.entries()) {
    const key = button.dataset.key
    const title = node('title')
    title.textContent = label[key] ?? key + (key === '1' ? ' seat' : ' seats')
    const cap = node('g')
    cap.append(...button.childNodes)
    if (key !== 'print') {
      const legend = node('text')
      legend.setAttribute('x', '17.5')
      legend.setAttribute('y', '19')
      legend.textContent = key
      cap.append(legend)
    }
    button.append(title, cap)
    button.setAttribute('role', 'button')
    button.setAttribute('aria-label', title.textContent)
    button.setAttribute('tabindex', button === current ? '0' : '-1')
    function activate() {
      const seats = Number(input.value)
      input.value =
        key === 'C'
          ? 6
          : key === '+'
            ? seats + 1
            : key === '−'
              ? seats - 1
              : key === 'print'
                ? seats
                : Number(key)
      onChange(key)
    }
    button.onclick = activate
    button.onfocus = () => {
      current.setAttribute('tabindex', '-1')
      current = button
      current.setAttribute('tabindex', '0')
    }
    button.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        if (!e.repeat) activate()
        return
      }
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key))
        return
      e.preventDefault()
      const columns = [
        [0, 6, 11],
        [1, 7, 12],
        [2, 8, 13],
        [3, 9, 14],
        [4, 10, 15],
        [5, 16],
      ]
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const col = columns.find((c) => c.includes(i))
        const step = e.key === 'ArrowUp' ? -1 : 1
        pad[col[(col.indexOf(i) + step + col.length) % col.length]].focus()
      } else
        pad[
          (i + (e.key === 'ArrowLeft' ? -1 : 1) + pad.length) % pad.length
        ].focus()
    }
  }

  function animate(element, frames, duration, delay = 0, easing = 'ease-out') {
    if (!running()) return
    const anim = element.animate(frames, { duration, delay, easing })
    active.add(anim)
    anim.onfinish = anim.oncancel = () => active.delete(anim)
  }
  function stop() {
    clearTimeout(idle)
    clearTimeout(printing)
    for (const anim of active) anim.cancel()
    active.clear()
  }
  function press(key, delay = 0) {
    const button = pad.find((b) => b.dataset.key === key)
    if (!button) return
    animate(
      button.lastElementChild,
      [
        { transform: 'translateY(0)' },
        {
          transform: 'translateY(5px)',
          offset: 0.28,
          filter: 'brightness(.87)',
        },
        {
          transform: 'translateY(5px)',
          offset: 0.48,
          filter: 'brightness(.92)',
        },
        { transform: 'translateY(-.7px)', offset: 0.85 },
        { transform: 'translateY(0)' },
      ],
      245,
      delay,
    )
  }
  function print(first = false) {
    if (!running()) return
    const t = first ? 0 : 115
    animate(
      get('bodyPress'),
      [
        { transform: 'translateY(0)' },
        { transform: 'translateY(3px)' },
        { transform: 'translateY(-1px)' },
        { transform: 'translateY(0)' },
      ],
      330,
    )
    // Tear off the old receipt above the slot. Feed the new one in three
    // short motor steps, keeping its lower edge clipped inside the machine.
    const ticket = get('ticket')
    const feed = [
      { transform: 'translateY(134px)', opacity: 1, offset: 0 },
      { transform: 'translateY(90px)', offset: 0.23 },
      { transform: 'translateY(90px)', offset: 0.3 },
      { transform: 'translateY(41px)', offset: 0.51 },
      { transform: 'translateY(41px)', offset: 0.59 },
      { transform: 'translateY(-1px)', offset: 0.89 },
      { transform: 'translateY(0)', opacity: 1, offset: 1 },
    ]
    if (!first) {
      for (const f of feed) f.offset = 0.23 + f.offset * 0.77
      feed.unshift(
        { transform: 'translateY(0)', opacity: 1, offset: 0 },
        {
          transform: 'translate(7px,-46px) rotate(5deg)',
          opacity: 0,
          offset: 0.22,
        },
      )
    }
    animate(ticket, feed, first ? 720 : 900, t, 'linear')
    animate(
      get('shine'),
      [
        { transform: 'translateX(0)', opacity: 0 },
        { opacity: 0.22, offset: 0.42 },
        { transform: 'translateX(310px)', opacity: 0 },
      ],
      620,
      t,
    )
    animate(
      get('pulse'),
      [
        { opacity: 1 },
        { opacity: 0.1 },
        { opacity: 1 },
        { opacity: 0.1 },
        { opacity: 1 },
      ],
      600,
      t,
    )
    for (const ray of machine.querySelectorAll('.rays path'))
      animate(
        ray,
        [
          { opacity: 0.2, transform: 'scale(.6)' },
          { opacity: 1, transform: 'scale(1.28)' },
          { opacity: 1, transform: 'scale(1)' },
        ],
        440,
        t + 510,
      )
  }
  function repeat() {
    if (!running()) return
    idle = setTimeout(() => {
      if (!running()) return
      const value = input.value
      press(value)
      press('print', 275)
      printing = setTimeout(() => print(), 320)
      repeat()
    }, 7200)
  }

  function visibility() {
    stop()
    art.classList.toggle('still', paused || !visible || document.hidden)
    const text = paused
      ? 'Play calculator animation'
      : 'Pause calculator animation'
    motion.setAttribute('aria-label', text)
    motion.title = text
    motion
      .querySelector('path')
      .setAttribute('d', paused ? 'M6 4 19 12 6 20Z' : 'M8 6v12m8-12v12')
    repeat()
  }
  motion.onclick = () => {
    paused = !paused
    visibility()
    if (!paused) print()
  }
  preference.onchange = () => {
    paused = preference.matches
    visibility()
  }
  document.addEventListener('visibilitychange', visibility)
  new IntersectionObserver((entries) => {
    const next = entries.at(-1).isIntersecting
    if (visible === next) return
    visible = next
    visibility()
  }).observe(art)
  visibility()

  return (hasQuote, key) => {
    stop()
    ready = hasQuote
    if (!running()) return
    const compiled = key === 'build'
    press(compiled || !key ? input.value : key)
    animate(get('readout'), [{ opacity: 0.25 }, { opacity: 1 }], 240)
    if (compiled) print(true)
    else if (key === 'print') print()
    else {
      // Debounce slider drags. A single print follows the last change.
      printing = setTimeout(
        () => {
          press('print')
          print()
        },
        key ? 220 : 155,
      )
    }
    repeat()
  }
}
