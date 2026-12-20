// A rotating point cloud, drawn inside two orbital planes. Keep the mark
// on its own plane so it remains legible while the sphere rotates.
const tau = Math.PI * 2
const { sin, cos } = Math
function crest() {
  const mark = document.createElement('canvas')
  mark.width = mark.height = 440
  const ctx = mark.getContext('2d')
  ctx.scale(3, 3)
  ctx.translate(23, 23)
  ctx.lineJoin = 'round'
  const paths = [
    new Path2D('M47 7 8 29v43l22 13 46-73'),
    new Path2D('M53 93 92 71V28L70 15 24 88'),
  ]
  for (let i = 0; i < 2; i++) {
    const path = paths[i],
      hue = i ? '#13ffe6' : '#a275ff'
    ctx.shadowBlur = 44
    ctx.shadowColor = hue
    ctx.strokeStyle = hue
    ctx.lineWidth = 14
    ctx.stroke(path)
    ctx.shadowBlur = 17
    ctx.stroke(path)
    ctx.shadowBlur = 0
    const g = ctx.createLinearGradient(9, 5, 76, 100)
    ;(i
      ? ['#04d2e8', '#baffff', '#45fff3', '#41ebd5', '#d0ffff']
      : ['#ffffff', '#b19aff', '#8d6cff', '#ffd7ff', '#8d51ee']
    ).forEach((v, j) => g.addColorStop(j * 0.25, v))
    ctx.strokeStyle = g
    ctx.lineWidth = 12
    ctx.stroke(path)
    ctx.translate(-0.9, -1.1)
    ctx.strokeStyle = '#ffffffaa'
    ctx.lineWidth = 1
    ctx.stroke(path)
    ctx.translate(0.9, 1.1)
  }
  return mark
}
export function makeOrbit(glow, rand) {
  const mark = crest()
  const points = []
  for (let j = 1; j < 62; j++) {
    const theta = (Math.PI * j) / 62,
      count = Math.round(135 * sin(theta))
    for (let k = 0; k < count; k++) {
      const f = (tau * k) / count
      const phi =
        theta +
        0.048 * sin(4 * f + 9 * theta) * sin(theta) +
        0.03 * sin(6 * f - 4 * theta) * sin(theta)
      const r = 101 + 2 * sin(f * 4 - phi * 8) * sin(phi)
      points.push([
        r * sin(phi) * cos(f),
        r * cos(phi),
        r * sin(phi) * sin(f),
        rand(),
        rand(),
      ])
    }
  }
  const dust = Array.from({ length: 690 }, () => [
    rand() * tau,
    rand(),
    rand(),
    rand(),
  ])
  return (ctx, t, spin, pitch, burst, light) => {
    const angle = t * 0.27 + spin + burst * 0.23,
      ca = cos(angle),
      sa = sin(angle),
      cb = cos(pitch),
      sb = sin(pitch)
    const blend = light ? 'source-over' : 'lighter'
    ctx.save()
    ctx.globalCompositeOperation = blend
    ctx.globalAlpha = 0.9
    glow(ctx, -84, 0, 202, 144, '#7138ff')
    glow(ctx, 81, 0, 206, 157, '#008bba')
    // Draw the far arc first, then the planet, then the near arc.
    function ring(front, tilt, rx, ry, phase, primary) {
      ctx.save()
      ctx.rotate(tilt)
      const offset = front ? 0 : Math.PI
      const color = ctx.createLinearGradient(-rx, 0, rx, 0)
      color.addColorStop(0, light ? '#6c49ff' : '#8059ff')
      color.addColorStop(0.34, '#ed98ff')
      color.addColorStop(0.58, '#818bff')
      color.addColorStop(0.84, '#43ffc4')
      color.addColorStop(1, light ? '#078e88' : '#17c8ff')
      ctx.strokeStyle = color
      ctx.globalCompositeOperation = blend
      for (const d of primary ? [-20, -5, 0, 2.5, 10, 25] : [-5, 0, 22]) {
        ctx.beginPath()
        ctx.ellipse(0, 0, rx + d, ry + d * 0.23, 0, offset, offset + Math.PI)
        ctx.globalAlpha = (d === 0 ? 0.84 : 0.21) * (primary ? 1 : 0.65)
        ctx.lineWidth = d === 0 ? 1.05 : 0.62
        ctx.stroke()
        if (d === 0) {
          ctx.lineWidth = 4
          ctx.globalAlpha = 0.1
          ctx.stroke()
          ctx.lineWidth = 12
          ctx.globalAlpha = 0.045
          ctx.stroke()
        }
      }
      ctx.fillStyle = color
      for (const [p, r, s, b] of dust) {
        if (!primary && s < 0.7) continue
        const a = (p + t * 0.22 + spin * 0.32) % tau
        if (sin(a) > 0 !== front) continue
        const delta = (r - 0.5) * (10 + 57 * b * b)
        ctx.globalAlpha = (0.2 + s * 0.78) * (primary ? 1 : 0.68)
        ctx.fillRect(
          (rx + delta) * cos(a),
          (ry + delta * 0.23) * sin(a),
          s * 1.65 + 0.3,
          0.92,
        )
      }
      for (let i = 0; i < 4; i++) {
        const a = t * (0.39 + phase * 0.14) + phase + i * 1.57 + spin * 0.42
        if (sin(a) > 0 !== front) continue
        const u = rx * cos(a),
          v = ry * sin(a)
        ctx.globalAlpha = 0.97
        const col = u > 0 ? '#0deff8' : '#cb61ff'
        glow(ctx, u, v, 20, 10, col)
        glow(ctx, u, v, 29, 2, col)
        ctx.beginPath()
        ctx.arc(u, v, i % 2 ? 1.45 : 2.1, 0, tau)
        ctx.fillStyle = '#ffffff'
        ctx.fill()
      }
      ctx.restore()
    }
    function arcs(front) {
      ring(
        front,
        -0.225 + 0.04 * sin(t * 0.45) + pitch * 0.12,
        202 + burst * 34,
        56 + pitch * 12,
        0,
        true,
      )
      ring(
        front,
        0.31 - 0.05 * cos(t * 0.47) + pitch * 0.16,
        167 + burst * 24,
        50 - pitch * 10,
        2,
        false,
      )
    }
    arcs(false)
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = 1
    const fill = ctx.createRadialGradient(3, 5, 25, 0, 0, 102)
    fill.addColorStop(0, '#070d21')
    fill.addColorStop(0.56, '#0b0f28')
    fill.addColorStop(0.87, '#151346')
    fill.addColorStop(0.99, '#483ca1')
    fill.addColorStop(1, '#afa5ff')
    ctx.beginPath()
    ctx.arc(0, 0, 101, 0, tau)
    ctx.fillStyle = fill
    ctx.fill()
    ctx.save()
    ctx.clip()
    ctx.globalCompositeOperation = 'lighter'
    ctx.globalAlpha = 0.93
    glow(ctx, -87, -54, 123, 141, '#752af5')
    glow(ctx, 98, 38, 122, 145, '#019991')
    glow(ctx, 0, -112, 84, 49, '#3055e5')
    ctx.restore()
    ctx.save()
    ctx.rotate(-0.38 + 0.1 * sin(t * 0.41))
    ctx.globalCompositeOperation = 'lighter'
    const gradient = ctx.createLinearGradient(-101, 0, 101, 0)
    ;['#c88bff', '#9079ff', '#5f8aff', '#00ecd9', '#9dfffa'].forEach((v, i) =>
      gradient.addColorStop(i * 0.25, v),
    )
    ctx.fillStyle = gradient
    for (const [a, b, c, mag, noise] of points) {
      const x = ca * a + sa * c,
        depth = ca * c - sa * a,
        z = cb * depth + sb * b
      if (z < 0) continue
      const y = cb * b - sb * depth
      const edge = Math.max(0, 1 - z * 0.0099)
      const spread = 1 + (burst * burst * 0.46 + 0.048) * noise ** 6
      const size = 0.58 + mag * 1.15 + edge * 0.5
      ctx.globalAlpha = (0.12 + 0.76 * edge + 0.16 * mag) * (0.62 + 0.38 * mag)
      ctx.fillRect(x * spread, y * spread, size, size)
    }
    ctx.strokeStyle = gradient
    ctx.globalAlpha = 0.8
    ctx.lineWidth = 1.1
    ctx.beginPath()
    ctx.arc(0, 0, 101, 0, tau)
    ctx.stroke()
    ctx.restore()
    ctx.globalCompositeOperation = 'lighter'
    ctx.globalAlpha = 0.82
    glow(ctx, -77, -64, 37, 18, '#c67aff')
    glow(ctx, -77, -64, 77, 1.8, '#ffe9ff')
    glow(ctx, 89, 48, 54, 15, '#0af1fd')
    glow(ctx, 89, 48, 86, 2, '#91ffff')
    ctx.globalCompositeOperation = 'source-over'
    const shade = ctx.createRadialGradient(0, 0, 27, 0, 0, 83)
    shade.addColorStop(0, '#05071aea')
    shade.addColorStop(1, '#04051a00')
    ctx.fillStyle = shade
    ctx.globalAlpha = 1
    ctx.fillRect(-87, -87, 174, 174)
    ctx.save()
    ctx.translate(3 * sin(angle), -3 + pitch * 5)
    ctx.transform(
      1 - 0.04 * Math.abs(sin(angle)),
      0.045 * sin(angle),
      0,
      1,
      0,
      0,
    )
    ctx.drawImage(mark, -65, -65, 130, 130)
    ctx.restore()
    arcs(true)
    ctx.restore()
  }
}
