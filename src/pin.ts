// The rolling pin (擀面杖): a small jujube-wood pin, drawn 60 px thick and 600 px long, slightly tapered.
// Shaded as a cylinder lit from the top left, with a long highlight along its axis. Its grain sits on the
// surface and turns with it, one full turn per π·60 px of travel, so it rolls and does not slide.
import { PIN_LEN, PIN_R, rng } from './geom'

export interface PinDraw {
  x: number
  y: number
  /** the axis's angle (radians) */
  ang: number
  /** roll angle (radians): travel / PIN_R */
  roll: number
  /** height above the board (px); lifts the shadow and grows the pin a touch */
  lift: number
}

const HALF = PIN_LEN / 2
/** half-thickness at u px from the centre (a slight taper to the ends) */
const hAt = (u: number) => PIN_R * (1 - 0.13 * (u / HALF) ** 2)

function pinPath(): Path2D {
  const p = new Path2D()
  const N = 24
  const cap = 6
  const end = HALF - cap
  p.moveTo(-end, -hAt(end))
  for (let i = 1; i <= N; i++) {
    const u = -end + (2 * end * i) / N
    p.lineTo(u, -hAt(u))
  }
  // rounded ends (a turned pin's end, slightly domed)
  p.bezierCurveTo(end + cap * 1.05, -hAt(end), end + cap * 1.05, hAt(end), end, hAt(end))
  for (let i = N - 1; i >= 0; i--) {
    const u = -end + (2 * end * i) / N
    p.lineTo(u, hAt(u))
  }
  p.bezierCurveTo(-end - cap * 1.05, hAt(end), -end - cap * 1.05, -hAt(end), -end, -hAt(end))
  p.closePath()
  return p
}
const PATH = pinPath()

// the grain: lines round the cylinder at fixed angles (they turn with the pin), each wandering a little along
// the length; plus short flecks and two small knots
const R0 = rng(23)
const LINES = Array.from({ length: 22 }, () => ({ a: R0() * Math.PI * 2, w: 0.5 + R0() * 1.1, al: 0.18 + R0() * 0.3, f: 0.006 + R0() * 0.012, p: R0() * 6, amp: 0.03 + R0() * 0.07, dark: R0() < 0.75 }))
const FLECKS = Array.from({ length: 36 }, () => ({ a: R0() * Math.PI * 2, u: (R0() * 2 - 1) * (HALF - 12), len: 3 + R0() * 9, al: 0.15 + R0() * 0.3 }))
const KNOTS = [
  { a: 0.6, u: -52 },
  { a: 3.7, u: 41 },
]

// light from the top left and above (x right, y down, z toward the viewer)
const L = (() => {
  const v = [-0.5, -0.56, 0.72]
  const n = Math.hypot(v[0], v[1], v[2])
  return [v[0] / n, v[1] / n, v[2] / n]
})()
const H = (() => {
  const v = [L[0], L[1], L[2] + 1]
  const n = Math.hypot(v[0], v[1], v[2])
  return [v[0] / n, v[1] / n, v[2] / n]
})()

/** wood colours: pale reddish jujube */
const BASE = [204, 138, 98]

function shadeStops(ang: number) {
  // the across-axis direction in the board's plane
  const ex = -Math.sin(ang)
  const ey = Math.cos(ang)
  const stops: [number, string][] = []
  const N = 18
  for (let i = 0; i <= N; i++) {
    const s = -1 + (2 * i) / N // sin β, the position across the pin
    const cb = Math.sqrt(Math.max(0, 1 - s * s))
    const nx = s * ex
    const ny = s * ey
    const nz = cb
    const diff = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2])
    const spec = Math.pow(Math.max(0, nx * H[0] + ny * H[1] + nz * H[2]), 24)
    const amb = 0.5
    const k = amb + 0.62 * diff
    // the rim toward the board goes darker still (it is in the pin's own shadow)
    const rim = 1 - 0.3 * Math.pow(1 - cb, 4)
    const r = Math.min(255, BASE[0] * k * rim + 255 * spec * 0.55)
    const g = Math.min(255, BASE[1] * k * rim + 240 * spec * 0.5)
    const b = Math.min(255, BASE[2] * k * rim + 220 * spec * 0.45)
    stops.push([(s + 1) / 2, `rgb(${r | 0},${g | 0},${b | 0})`])
  }
  return stops
}

/** The pin's shadow on whatever is under it. `near` = the shadow over the dough (shorter: the dough is closer). */
export function drawPinShadow(c: CanvasRenderingContext2D, p: PinDraw, R: number, clip?: Path2D, evenodd = false, near = false) {
  const FAR = 4000
  const base = near ? 2.5 : 4.5
  const off = base + p.lift * 0.6
  c.save()
  if (clip) c.clip(clip, evenodd ? 'evenodd' : 'nonzero')
  c.translate(FAR, 0)
  c.translate(p.x, p.y)
  c.rotate(p.ang)
  c.shadowColor = `rgba(58,32,12,${Math.max(0.12, 0.34 - p.lift * 0.006)})`
  c.shadowBlur = (4 + p.lift * 0.5 + (near ? -1 : 0)) * R
  c.shadowOffsetX = (off * 0.85 - FAR) * R
  c.shadowOffsetY = off * R
  c.fillStyle = '#000'
  c.fill(PATH)
  c.restore()
}

export function drawPin(c: CanvasRenderingContext2D, p: PinDraw) {
  const s = 1 + p.lift * 0.0025
  c.save()
  c.translate(p.x, p.y)
  c.rotate(p.ang)
  c.scale(s, s)
  // body
  const g = c.createLinearGradient(0, -PIN_R, 0, PIN_R)
  for (const [o, col] of shadeStops(p.ang)) g.addColorStop(o, col)
  c.fillStyle = g
  c.fill(PATH)
  c.save()
  c.clip(PATH)
  // grain lines: only the half facing up is seen; foreshortened toward the edges
  c.lineCap = 'round'
  for (let i = 0; i < LINES.length; i++) {
    const ln = LINES[i]
    const a = ln.a + p.roll
    const ca = Math.cos(a)
    if (ca < 0.04) continue
    c.strokeStyle = ln.dark ? `rgba(120,58,34,${ln.al * Math.min(1, ca * 1.4)})` : `rgba(240,196,160,${ln.al * 0.7 * ca})`
    c.lineWidth = ln.w * (0.35 + 0.65 * ca)
    c.beginPath()
    for (let u = -HALF; u <= HALF; u += 10) {
      // the line wanders round the cylinder a little along the length
      const aa = a + ln.amp * Math.sin(u * ln.f + ln.p)
      const y = hAt(u) * Math.sin(aa)
      if (u === -HALF) c.moveTo(u, y)
      else c.lineTo(u, y)
    }
    c.stroke()
  }
  for (const f of FLECKS) {
    const a = f.a + p.roll
    const ca = Math.cos(a)
    if (ca < 0.1) continue
    const y = hAt(f.u) * Math.sin(a)
    c.strokeStyle = `rgba(110,50,30,${f.al * ca})`
    c.lineWidth = 0.9 * ca + 0.3
    c.beginPath()
    c.moveTo(f.u, y)
    c.lineTo(f.u + f.len, y + 0.3)
    c.stroke()
  }
  for (const k of KNOTS) {
    const a = k.a + p.roll
    const ca = Math.cos(a)
    if (ca < 0.15) continue
    const y = hAt(k.u) * Math.sin(a)
    c.fillStyle = `rgba(100,44,26,${0.45 * ca})`
    c.beginPath()
    c.ellipse(k.u, y, 3, 1.2 * ca + 0.3, 0, 0, Math.PI * 2)
    c.fill()
    c.strokeStyle = `rgba(110,52,30,${0.25 * ca})`
    c.lineWidth = 0.8
    c.beginPath()
    c.ellipse(k.u, y, 5.5, 2.2 * ca + 0.4, 0, 0, Math.PI * 2)
    c.stroke()
  }
  // a dusting of flour on the pin where it has been on the dough
  c.restore()
  // a soft sheen over all (oiled with use) and a crisp edge line on the shadow side
  c.strokeStyle = 'rgba(70,30,14,0.35)'
  c.lineWidth = 0.8
  c.stroke(PATH)
  c.restore()
}

/** The pin's outline in board coordinates (for hit tests and the flour bands). */
export const PIN_HALF = HALF
export const pinHalfAt = hAt
export const pinPathLocal = PATH
