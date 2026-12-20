import { makeOrbit } from './orbit'
// Project the three glass plates onto an isometric plane. The artwork, light
// trails and particles are drawn locally with no remote assets or textures.
const tau = Math.PI * 2
function palette(g, colors) {
  colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v))
  return g
}
function halo(ctx, x, y, w, h, color) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(w, h)
  ctx.fillStyle = palette(ctx.createRadialGradient(0, 0, 0, 0, 0, 1), [
    color + 'a8',
    color + '47',
    color + '12',
    color + '00',
  ])
  ctx.fillRect(-1, -1, 2, 2)
  ctx.restore()
}
function plate(level) {
  const c = document.createElement('canvas')
  c.width = 1160
  c.height = 700
  const ctx = c.getContext('2d')
  ctx.translate(580, 327)
  ctx.scale(3.35, 3.35)
  const top = level === 2
  const path = new Path2D()
  path.roundRect(-82, -82, 164, 164, 15)
  // Front and side faces have different reflection angles.
  const side = palette(ctx.createLinearGradient(-112, 0, 112, 0), [
    '#e9caff',
    '#8049ff',
    '#572ab3',
    '#161046',
    '#7660d5',
    '#231d54',
    '#0b142a',
    '#013c56',
    '#26dbea',
    '#b3faff',
  ])
  const edge = palette(ctx.createLinearGradient(-110, 0, 110, 0), [
    '#fffaff',
    '#b595ff',
    '#6138e6',
    '#b9beff',
    '#ffffff',
    '#32fedb',
    '#b4fffc',
  ])
  function surface(depth) {
    ctx.save()
    ctx.translate(0, depth)
    ctx.transform(0.945, 0.47, -0.945, 0.47, 0, 0)
  }
  for (let y = 11; y > 0; y--) {
    surface(y)
    ctx.fillStyle = side
    ctx.fill(path)
    ctx.restore()
    if (y === 11 || y === 3 || y === 9) {
      ctx.save()
      ctx.translate(0, y)
      ctx.lineWidth = y === 11 ? 1.6 : 0.65
      ctx.strokeStyle = edge
      ctx.transform(0.945, 0.47, -0.945, 0.47, 0, 0)
      ctx.stroke(path)
      ctx.restore()
    }
  }
  surface(0)
  const glass = palette(
    ctx.createLinearGradient(-90, 66, 77, -62),
    top
      ? [
          '#9946f8',
          '#5433a6',
          '#2b1e63',
          '#171344',
          '#101338',
          '#161e48',
          '#0b5265',
          '#39efee',
        ]
      : [
          '#c791ff',
          '#762aff',
          '#19103e',
          '#070b24',
          '#151543',
          '#15b6e3',
          '#8efff9',
        ],
  )
  ctx.fillStyle = glass
  ctx.fill(path)
  ctx.save()
  ctx.clip(path)
  ctx.globalCompositeOperation = 'lighter'
  halo(ctx, -65, 77, 69, 56, '#8630ff')
  halo(ctx, 87, -58, 50, 49, '#08ecc9')
  for (let i = -72; i <= 72; i += 9) {
    ctx.beginPath()
    ctx.moveTo(-81, i)
    ctx.lineTo(81, i)
    ctx.moveTo(i, -81)
    ctx.lineTo(i, 81)
    ctx.strokeStyle = '#a4bcff24'
    ctx.lineWidth = 0.35
    ctx.stroke()
    for (let j = -72; j <= 72; j += 9) {
      ctx.fillStyle = i % 27 === 0 && j % 27 === 0 ? '#e2ebff88' : '#ffffff31'
      ctx.fillRect(i - 0.5, j - 0.5, 1, 1)
    }
  }
  for (let i = 0; i < 3; i++) {
    ctx.beginPath()
    ctx.roundRect(-79 + i * 4, -79 + i * 4, 158 - i * 8, 158 - i * 8, 14 - i)
    ctx.strokeStyle = ['#fafaffb8', '#cac4ff62', '#e9f7ff36'][i]
    ctx.lineWidth = [1.3, 0.8, 0.45][i]
    ctx.stroke()
  }
  // Short metallic traces terminating on the perimeter.
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 2)
    for (let k = -6; k <= 6; k++) {
      ctx.fillStyle = k % 3 === 0 ? '#ffffff94' : '#dedcff52'
      ctx.fillRect(72, k * 9, 3.5, 1.3)
      ctx.beginPath()
      ctx.moveTo(68, k * 9)
      ctx.lineTo(57 + Math.abs(k), k * 9)
      ctx.lineTo(48 + Math.abs(k), k * 9 - 6)
      ctx.strokeStyle = '#eafaff2b'
      ctx.lineWidth = 0.6
      ctx.stroke()
    }
  }
  const shine = palette(ctx.createLinearGradient(0, -86, 18, 86), [
    '#ffffff38',
    '#ffffff04',
    '#ffffff06',
    '#ffffff15',
    '#ffffff03',
    '#ffffff20',
  ])
  ctx.fillStyle = shine
  ctx.fillRect(-83, -83, 166, 166)
  ctx.restore()
  ctx.restore()
  ctx.save()
  ctx.strokeStyle = edge
  ctx.lineWidth = 1.55
  ctx.transform(0.945, 0.47, -0.945, 0.47, 0, 0)
  ctx.stroke(path)
  ctx.restore()
  if (top) {
    // The logo is inset into the top plate.
    ctx.save()
    ctx.scale(1.29, 0.83)
    ctx.rotate(-0.19)
    ctx.translate(-50, -49)
    ctx.lineJoin = 'round'
    ctx.lineWidth = 12
    for (const [logo, color, glow] of [
      ['M47 7 8 29v43l22 13 46-73', '#ddcfff', '#ab4bff'],
      ['M53 93 92 71V28L70 15 24 88', '#80ffeb', '#08ffd6'],
    ]) {
      const shape = new Path2D(logo)
      ctx.save()
      ctx.strokeStyle = glow
      ctx.shadowColor = glow
      ctx.shadowBlur = 54
      ctx.stroke(shape)
      ctx.translate(0, -2)
      ctx.strokeStyle = color
      ctx.shadowBlur = 19
      ctx.stroke(shape)
      ctx.lineWidth = 1
      ctx.strokeStyle = 'white'
      ctx.translate(0, -5)
      ctx.stroke(shape)
      ctx.restore()
    }
    ctx.restore()
  }
  return c
}
function randomSequence() {
  let a = 37241
  return () => {
    a = (a * 16807) % 2147483647
    return a / 2147483647
  }
}
export function illuminate(canvas) {
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    canvas.hidden = true
    return {
      paused: true,
      pulse() {},
      redraw() {},
      toggle() {
        return true
      },
    }
  }
  const rand = randomSequence()
  let plates,
    orbit = makeOrbit(halo, rand),
    spinning = true,
    drag = null,
    spin = 0,
    velocity = 0,
    pitch = -0.28,
    travel = 0
  const motes = Array.from({ length: 580 }, () => ({
    x: rand(),
    y: rand(),
    size: rand(),
    speed: 0.6 + rand(),
    phase: rand() * tau,
  }))
  const paths = Array.from({ length: 88 }, (_, i) => ({
    side: i % 2 ? 1 : -1,
    start: rand(),
    speed: 0.046 + 0.123 * rand(),
    z: rand(),
    width: rand(),
    alpha: rand(),
    gap: ((i % 11) - 5) * 4 + rand() * 3,
    bend: rand() * 1.75 - 0.875,
    phase: rand() * tau,
  }))
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  let active = true,
    paused = motion.matches,
    previous = 0,
    at = 0,
    raf = 0,
    flare = -4,
    x = 0,
    y = 0,
    dx = 0,
    dy = 0,
    w = 0,
    h = 0,
    ratio = 1
  const draw = (now, resized = false) => {
    raf = 0
    if (!w || !h || (!resized && (!active || document.hidden))) return
    if (!resized && !paused && now - previous < 32) {
      schedule()
      return
    }
    if (!paused) {
      const dt = Math.max(0, Math.min(now - previous, 55)) * 0.001
      at += dt
      if (!drag) {
        spin += velocity * dt
        velocity *= Math.exp(-dt * 3.6)
      }
    }
    previous = now
    x += (dx - x) * 0.085
    y += (dy - y) * 0.085
    const light = document.documentElement.classList.contains('light')
    const cx = w * (w < 590 ? 0.6 : 0.606),
      cy = h * 0.49
    const scale = spinning
      ? Math.min(h / 256, w / 563, 1.46)
      : Math.min(h / 278, w / 615, 1.32)
    const elapsed = at - flare,
      burst = elapsed < 1.4 ? Math.sin((elapsed * Math.PI) / 1.4) ** 2 : 0
    const lift = paused ? 0 : Math.sin(at * 1.48) * 4
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, w, h)
    ctx.save()
    ctx.translate(cx, cy)
    ctx.scale(scale, scale)
    const left = cx / scale,
      right = (w - cx) / scale
    const origin = (y + lift) * 0.7
    ctx.globalCompositeOperation = light ? 'source-over' : 'lighter'
    ctx.globalAlpha = light ? 0.34 : 0.67
    halo(ctx, -139, -3, 334, 147, '#6224ed')
    halo(ctx, 144, 0, 268, 133, '#007e90')
    ctx.globalAlpha = 0.85
    halo(ctx, -26, 23, 229, 114, '#4823ad')
    for (const p of motes) {
      const u = p.x * (left + right) - left,
        v = ((p.y - 0.5) * h) / scale
      ctx.globalAlpha =
        (0.36 + 0.26 * Math.sin(at * p.speed + p.phase)) * p.size
      ctx.fillStyle =
        u < 0 ? (light ? '#5831ab' : '#ceabff') : light ? '#006c82' : '#9ffbff'
      const size = p.size * 1.8
      ctx.fillRect(u, v, size, size)
      if (p.size > 0.955) {
        ctx.fillRect(u - 2.5, v + 0.4, 7, 0.65)
        ctx.fillRect(u + 0.5, v - 2.5, 0.65, 7)
      }
    }
    for (let i = 0; i < paths.length; i++) {
      const p = paths[i]
      const a = p.side === 1 ? right : left
      const A = p.side
      const t = (at * p.speed + p.start) % 1
      const alt = p.phase + at * 0.48
      const anchor = origin + p.gap * 1.14
      const b = (p.bend * 65 + 62 * Math.sin(p.phase * 0.45 + at * 0.4)) * A
      const c = -A * (58 + 35 * p.bend) + Math.cos(alt) * 25
      const d = (p.bend * 170 + Math.sin(alt) * 44) * A
      const color =
        A < 0
          ? light
            ? '#8555ff'
            : i % 3
              ? '#8a52ff'
              : '#ea85ff'
          : light
            ? '#008596'
            : i % 3
              ? '#17d6eb'
              : '#59f7c9'
      ctx.globalAlpha = (light ? 0.14 : 0.18) * p.alpha
      ctx.strokeStyle = color
      ctx.lineWidth = 0.45 + 1.2 * p.width
      ctx.beginPath()
      ctx.moveTo(A * 40, anchor)
      ctx.bezierCurveTo(
        A * (40 + (a - 40) * 0.333),
        anchor + b,
        A * (40 + (a - 40) * 0.667),
        anchor + c,
        A * a,
        anchor + d,
      )
      ctx.stroke()
      ctx.globalAlpha = light ? 0.64 : 0.92
      for (let j = 0; j < 6; j++) {
        const n = (t + j / 6) % 1,
          q = A < 0 ? 1 - n : n
        const pos = A * (40 + q * (a - 40)),
          v = anchor + 3 * q * (1 - q) * ((1 - q) * b + q * c) + q * q * q * d
        ctx.fillStyle = (j + i) % 3 ? color : light ? '#5854a4' : '#d5faff'
        const z = p.z * p.z
        ctx.globalAlpha = (0.12 + 0.78 * z) * (0.7 + 0.3 * Math.sin(i + at))
        if ((i * 7 + j) % 17 === 0) {
          ctx.font = '10px Jet,monospace'
          ctx.fillText((i + j) % 2 ? '1' : '0', pos, v)
        } else ctx.fillRect(pos, v, 0.9 + z * 4, 0.7 + z * 0.85)
      }
    }
    // Four luminous, slowly undulating guide strands on either side.
    for (const side of [-1, 1]) {
      const a = side < 0 ? left : right,
        col = side < 0 ? '#984efe' : '#00f1da'
      for (let i = 0; i < 4; i++) {
        const b = Math.sin(at * 0.87 + i * 1.2) * 38,
          c = Math.sin(at * 0.7 + i * 0.8) * 47
        const pos = (q) => [
          side * (65 + (a - 65) * q),
          origin -
            6 +
            i * 5 +
            3 * q * (1 - q) * ((1 - q) * b + q * c) +
            q ** 3 * (i - 1.5) * 57,
        ]
        ctx.beginPath()
        ctx.moveTo(...pos(0))
        for (let q = 0.02; q <= 1.01; q += 0.02) ctx.lineTo(...pos(q))
        for (const [width, alpha] of [
          [13, 0.025],
          [5, 0.08],
          [1.3, 0.47],
          [0.55, 0.6],
        ]) {
          ctx.lineWidth = width
          ctx.strokeStyle = width < 1 ? '#ffffff' : col
          ctx.globalAlpha = alpha
          ctx.stroke()
        }
        let u = (at * 0.32 + i / 4) % 1
        if (elapsed < 1.15)
          u = Math.max(0, Math.min(1, 2 * elapsed - (side > 0 ? 1 : 0)))
        const [tx, ty] = pos(side < 0 ? 1 - u : u)
        ctx.globalAlpha = 0.85
        halo(ctx, tx, ty, 22 + burst * 17, 7 + burst * 8, col)
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(tx - 3, ty - 0.9, 8 + burst * 8, 1.8)
      }
    }
    ctx.translate(x * 0.52, origin)
    ctx.rotate(0.016 * Math.sin(at * 0.76) + x * 0.0012)
    ctx.scale(1, 1 + y * 0.004)
    if (spinning)
      orbit(ctx, at, spin + x * 0.022, pitch + y * 0.018, burst, light)
    else
      for (let i = 0; i < 3; i++) {
        const row =
          (1 - i) * (25 + Math.sin(at * 1.48 + 0.5) * 1.5 + burst * 10)
        ctx.globalCompositeOperation = 'source-over'
        ctx.globalAlpha = 1
        ctx.drawImage(plates[i], -173, row - 97.6, 346, 209)
        ctx.globalCompositeOperation = light ? 'source-over' : 'lighter'
        ctx.globalAlpha = 0.8
        const ray = (at * 0.48 + i / 3) % 1
        const leftX = ray < 0.5 ? ray * 2 : 2 - 2 * ray
        const u = leftX * 137
        for (const side of [-1, 1]) {
          halo(
            ctx,
            u * side,
            row + 80 - u * 0.5,
            18,
            9,
            side < 0 ? '#ba57ff' : '#1ce5ff',
          )
          halo(
            ctx,
            137 * side,
            row + 10,
            33,
            17,
            side < 0 ? '#7d33ff' : '#0ab5cc',
          )
        }
      }
    if (burst) {
      ctx.globalAlpha = burst * 0.95
      halo(ctx, 0, -20, 166, 89, '#a48cff')
    }
    ctx.restore()
    if (!paused) schedule()
  }
  function schedule() {
    if (!raf && active) raf = requestAnimationFrame(draw)
  }
  function resize() {
    w = canvas.clientWidth
    h = canvas.clientHeight
    ratio = Math.min(devicePixelRatio || 1, 2)
    if (
      canvas.width === Math.floor(w * ratio) &&
      canvas.height === Math.floor(h * ratio)
    )
      return
    canvas.width = Math.floor(w * ratio)
    canvas.height = Math.floor(h * ratio)
    // Resizing clears the canvas. Repaint before the browser presents this frame.
    cancelAnimationFrame(raf)
    draw(performance.now(), true)
  }
  function pulse() {
    if (!paused) {
      flare = at
      schedule()
    }
  }
  canvas.addEventListener('contextrestored', schedule)
  new ResizeObserver(resize).observe(canvas)
  new IntersectionObserver((entries) => {
    active = entries[entries.length - 1].isIntersecting
    schedule()
  }).observe(canvas)
  canvas.onpointerdown = (e) => {
    if (!spinning || !e.isPrimary || e.button !== 0) return
    canvas.setPointerCapture(e.pointerId)
    velocity = 0
    travel = 0
    drag = e
  }
  canvas.onlostpointercapture = () => {
    drag = null
  }
  canvas.onpointermove = (e) => {
    if (drag && e.pointerId === drag.pointerId) {
      const delta = e.clientX - drag.clientX
      const theta = (delta * 4) / Math.max(160, h)
      spin += theta
      velocity = Math.max(
        -12,
        Math.min(
          12,
          (theta * 1000) / Math.max(8, e.timeStamp - drag.timeStamp),
        ),
      )
      pitch = Math.max(
        -1.2,
        Math.min(1.2, pitch - (e.clientY - drag.clientY) * 0.012),
      )
      travel += Math.abs(delta) + Math.abs(e.clientY - drag.clientY)
      drag = e
      schedule()
      return
    }
    const rect = canvas.getBoundingClientRect()
    dx = ((e.clientX - rect.left) / w - 0.6) * 43
    dy = ((e.clientY - rect.top) / h - 0.5) * 32
  }
  canvas.onpointerleave = () => {
    dx = 0
    dy = 0
  }
  canvas.onclick = () => {
    if (!spinning || travel < 4) pulse()
  }
  document.addEventListener('visibilitychange', schedule)
  motion.onchange = () => {
    paused = motion.matches
    schedule()
    canvas.dispatchEvent(new Event('motionchange'))
  }
  resize()
  return {
    pulse,
    setOrbit(on) {
      spinning = on
      if (!on) plates ??= [0, 1, 2].map(plate)
      canvas.classList.toggle('stack', !on)
      schedule()
    },
    redraw: schedule,
    toggle() {
      paused = !paused
      schedule()
      return paused
    },
    get paused() {
      return paused
    },
  }
}
