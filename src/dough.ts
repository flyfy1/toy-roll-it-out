// The dough, drawn (spec section 4): four passes scaled by the thickness t, plus a translucent thin edge.
//   1. a soft drop shadow, offset 1.2 t px to the bottom right
//   2. the body: an edge sheet that lets the board show through when thin, and a feathered opaque core
//   3. rims: lighter inside the top-left edge, darker (#C9B58E) inside the bottom-right, 2 + 2 t px, blurred;
//      for a thick lump also an all-round falloff, which is what makes it a cushion and not a sticker
//   4. flour speckle, and the faint ridges the pin leaves (at right angles to the last stroke)
// No canvas filters (not in every Safari): every blur is a canvas shadow, which every browser draws.
// Shadow sizes are in device px, so they are passed `R` (device px per design px).
import { K, clamp, lerp, makeCanvas, rng, smooth } from './geom'

export interface Speck {
  a: number
  f: number
  s: number
  al: number
}

/** flour specks in the dough's own polar coordinates, so they spread with it */
export function makeSpecks(rnd: () => number, n = 240): Speck[] {
  const out: Speck[] = []
  for (let i = 0; i < n; i++) out.push({ a: rnd() * Math.PI * 2, f: Math.sqrt(rnd()) * 0.97, s: 0.3 + rnd() * rnd() * 1.3, al: 0.25 + rnd() * 0.55 })
  return out
}

export interface Ridge {
  /** the stroke's direction; the ridge runs at right angles to it */
  phi: number
  /** offsets along phi, as a fraction of the dough's mean radius */
  at: number[]
  /** 0..1 */
  a: number
}

export interface DoughDraw {
  /** radii in mm, evenly spaced from angle `rot` */
  r: ArrayLike<number>
  /** thickness, mm */
  t: number
  x: number
  y: number
  /** px per mm (K, smaller on the tray) */
  k?: number
  rot?: number
  /** squash along `flipAx` (1 = flat on the board, 0 = edge-on, mid flip) */
  flip?: number
  flipAx?: number
  /** the lump's height above the board while it is carried (px; widens the shadow) */
  lift?: number
  hole?: { x: number; y: number; xs: number[]; ys: number[] } | null
  specks?: Speck[]
  ridges?: Ridge[]
  /** 0..1, the floury underside showing */
  under?: number
  /** trailing part lifted onto the pin: keep only the side of this line toward `n` (design px) */
  cut?: { x: number; y: number; nx: number; ny: number } | null
}

const BODY = '#F3E9D2'
const BODY_RGB = '243,233,210'

let grain: CanvasPattern | null = null
let grainFor: CanvasRenderingContext2D | null = null
/** soft mottling of the dough surface (a tiny tiling texture made once) */
function surface(c: CanvasRenderingContext2D) {
  if (grain && grainFor === c) return grain
  const S = 96
  const cv = makeCanvas(S, S)
  const g = cv.getContext('2d')!
  const r = rng(77)
  for (let i = 0; i < 260; i++) {
    const x = r() * S
    const y = r() * S
    const rad = 1 + r() * 3.2
    const lt = r() < 0.55
    for (const dx of [-S, 0, S])
      for (const dy of [-S, 0, S]) {
        const gr = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, rad)
        gr.addColorStop(0, lt ? 'rgba(255,253,245,0.4)' : 'rgba(186,160,114,0.16)')
        gr.addColorStop(1, lt ? 'rgba(255,253,245,0)' : 'rgba(176,150,104,0)')
        g.fillStyle = gr
        g.fillRect(x + dx - rad, y + dy - rad, rad * 2, rad * 2)
      }
  }
  // tiny pores
  for (let i = 0; i < 90; i++) {
    g.fillStyle = `rgba(170,140,96,${0.08 + r() * 0.12})`
    g.beginPath()
    g.arc(r() * S, r() * S, 0.3 + r() * 0.5, 0, Math.PI * 2)
    g.fill()
  }
  grain = c.createPattern(cv, 'repeat')
  grainFor = c
  return grain!
}

/** the outline's points in design px */
export function outlinePts(d: DoughDraw, inset = 0): { xs: number[]; ys: number[] } {
  const n = d.r.length
  const k = d.k ?? K
  const rot = d.rot ?? 0
  const f = d.flip ?? 1
  const fa = d.flipAx ?? 0
  const ca = Math.cos(fa)
  const sa = Math.sin(fa)
  const wobAmp = (1 - smooth(1.0, 2.6, d.t)) * 0.9 * (k / K)
  const ws = d.specks?.[0]?.a ?? 0
  const xs: number[] = []
  const ys: number[] = []
  for (let i = 0; i < n; i++) {
    const a = rot + (2 * Math.PI * i) / n
    // a thin wrapper's rim is gently uneven (hand-rolled), a fraction of a px to about one px
    const wob = wobAmp * (0.6 * Math.sin(5 * a + ws) + 0.4 * Math.sin(13 * a + 2.3 * ws))
    const rr = Math.max(0.5, d.r[i] * k - inset + wob)
    let px = rr * Math.cos(a)
    let py = rr * Math.sin(a)
    if (f !== 1) {
      // squash along the flip axis direction (the wrapper turning over about the perpendicular line)
      const u = px * ca + py * sa
      const v = -px * sa + py * ca
      px = u * f * ca - v * sa
      py = u * f * sa + v * ca
    }
    xs.push(d.x + px)
    ys.push(d.y + py)
  }
  return { xs, ys }
}

function pathOf(xs: number[], ys: number[], hole?: DoughDraw['hole']): Path2D {
  const p = new Path2D()
  const n = xs.length
  const mx = (i: number) => (xs[i % n] + xs[(i + 1) % n]) / 2
  const my = (i: number) => (ys[i % n] + ys[(i + 1) % n]) / 2
  p.moveTo(mx(n - 1), my(n - 1))
  for (let i = 0; i < n; i++) p.quadraticCurveTo(xs[i], ys[i], mx(i), my(i))
  p.closePath()
  if (hole) {
    p.moveTo(hole.x + hole.xs[0], hole.y + hole.ys[0])
    for (let i = 1; i < hole.xs.length; i++) p.lineTo(hole.x + hole.xs[i], hole.y + hole.ys[i])
    p.closePath()
  }
  return p
}

export function doughPath(d: DoughDraw): Path2D {
  const { xs, ys } = outlinePts(d)
  return pathOf(xs, ys, d.hole)
}

/** A big rectangle with the path cut out (for inner shadows). */
function ring(p: Path2D, x: number, y: number, rad: number): Path2D {
  const q = new Path2D()
  q.rect(x - rad, y - rad, rad * 2, rad * 2)
  q.addPath(p)
  return q
}

/** An inner shadow of colour `col`: blur b and offset (dx, dy) in design px. */
function inner(c: CanvasRenderingContext2D, p: Path2D, d: DoughDraw, R: number, col: string, b: number, dx: number, dy: number, ext: number) {
  c.save()
  c.clip(p, 'evenodd')
  // the shadow of everything outside the outline, nudged inward; drawn from far away so only the shadow lands
  const FAR = 4000
  c.translate(FAR, 0)
  c.shadowColor = col
  c.shadowBlur = b * R
  c.shadowOffsetX = (dx - FAR) * R
  c.shadowOffsetY = dy * R
  c.fillStyle = '#000'
  c.fill(ring(p, d.x - FAR * 0, d.y, ext), 'evenodd')
  c.restore()
}

/** the half-plane on the `n` side of the line through (x, y) */
function cutClip(cut: NonNullable<DoughDraw['cut']>): Path2D {
  const { x, y, nx, ny } = cut
  const q = new Path2D()
  const tx = -ny
  const ty = nx
  q.moveTo(x + tx * 900, y + ty * 900)
  q.lineTo(x - tx * 900, y - ty * 900)
  q.lineTo(x - tx * 900 + nx * 900, y - ty * 900 + ny * 900)
  q.lineTo(x + tx * 900 + nx * 900, y + ty * 900 + ny * 900)
  q.closePath()
  return q
}

/** Pass 1 only: the shadow the dough throws on the board (drawn before anything that should sit above it). */
export function drawDoughShadow(c: CanvasRenderingContext2D, d: DoughDraw, R: number) {
  const t = d.t
  const lift = d.lift ?? 0
  const p = doughPath({ ...d, hole: null })
  const off = 1.2 * t + lift * 0.55
  const blur = 1.6 + 1.5 * t + lift * 0.8
  const al = clamp(0.2 + 0.07 * t - lift * 0.004, 0.12, 0.55)
  const FAR = 4000
  c.save()
  if (d.cut) c.clip(cutClip(d.cut))
  c.translate(FAR, 0)
  c.shadowColor = `rgba(70,40,14,${al})`
  c.shadowBlur = blur * R
  c.shadowOffsetX = (off - FAR) * R
  c.shadowOffsetY = off * 1.15 * R
  c.fillStyle = '#000'
  c.fill(p)
  c.restore()
  if (lift < 2) {
    if (d.cut) {
      c.restore()
      return
    }
    // contact: a tight dark line where it meets the board (stronger for a thick lump)
    c.save()
    c.translate(FAR, 0)
    c.shadowColor = `rgba(60,34,12,${0.14 + 0.05 * t})`
    c.shadowBlur = (0.8 + 0.25 * t) * R
    c.shadowOffsetX = (0.5 - FAR) * R
    c.shadowOffsetY = 0.7 * R
    c.fill(p)
    c.restore()
  }
}

/** Passes 2 to 4. */
export function drawDough(c: CanvasRenderingContext2D, d: DoughDraw, R: number) {
  const t = d.t
  const k = d.k ?? K
  const sc = k / K
  const { xs, ys } = outlinePts(d)
  const p = pathOf(xs, ys, d.hole)
  let mean = 0
  for (let i = 0; i < d.r.length; i++) mean += d.r[i]
  mean = (mean / d.r.length) * k
  const ext = mean * 3 + 60

  c.save()
  if (d.cut) {
    // the part of the dough already lifted onto the pin is not on the board
    c.clip(cutClip(d.cut))
  }

  // ---- 2. body ----
  // thin dough lets the board through at the very edge; a thick lump's edge is its side wall, opaque
  const thin = 1 - smooth(1.0, 3.2, t)
  const edgeA = lerp(1, 0.48, thin)
  const inset = (2.2 + 4.6 * thin) * Math.max(0.6, sc)
  c.fillStyle = `rgba(${BODY_RGB},${edgeA})`
  c.fill(p, 'evenodd')
  // then denser inward in 1 px steps (no blur needed), opaque from `inset` in
  if (edgeA < 1) {
    const steps = 6
    for (let k = 1; k <= steps; k++) {
      const core = outlinePts(d, (inset * k) / steps)
      c.fillStyle = k === steps ? BODY : `rgba(${BODY_RGB},0.3)`
      c.fill(pathOf(core.xs, core.ys, d.hole), 'evenodd')
    }
  }
  c.save()
  c.clip(p, 'evenodd')
  // light from the top left over the whole top surface; a thick lump domes, so its gradient is stronger
  {
    const dome = smooth(1.2, 4.5, t)
    const g = c.createRadialGradient(d.x - mean * 0.45, d.y - mean * 0.5, mean * 0.05, d.x, d.y, mean * 1.25)
    g.addColorStop(0, `rgba(255,251,240,${0.3 + 0.25 * dome})`)
    g.addColorStop(0.5, 'rgba(255,250,236,0)')
    g.addColorStop(1, `rgba(200,172,124,${0.06 + 0.2 * dome})`)
    c.fillStyle = g
    c.fillRect(d.x - ext, d.y - ext, ext * 2, ext * 2)
    // the surface itself: faint mottling and pores
    c.globalAlpha = 0.4 + 0.2 * dome
    c.fillStyle = surface(c)
    c.fillRect(d.x - ext, d.y - ext, ext * 2, ext * 2)
    c.globalAlpha = 1
  }
  // a wrapper is thicker in the middle and thin at the rim: a faint dome of light in the centre (the
  // translucent rim itself is the edge sheet above; a ring of shade here would be a circle on a map-shaped
  // wrapper, so the light just fades out)
  if (thin > 0.05) {
    const g = c.createRadialGradient(d.x - mean * 0.12, d.y - mean * 0.15, 0, d.x, d.y, mean * 0.8)
    g.addColorStop(0, `rgba(255,251,240,${0.34 * thin})`)
    g.addColorStop(0.5, `rgba(255,251,240,${0.12 * thin})`)
    g.addColorStop(1, 'rgba(255,251,240,0)')
    c.fillStyle = g
    c.fillRect(d.x - ext, d.y - ext, ext * 2, ext * 2)
  }
  // underside: whiter with flour
  if (d.under) {
    c.fillStyle = `rgba(255,255,255,${0.42 * d.under})`
    c.fillRect(d.x - ext, d.y - ext, ext * 2, ext * 2)
  }
  c.restore()

  // ---- 3. rims ----
  const rimW = (2 + 2 * t) * sc
  // all-round falloff: the side of a thick lump curving down to the board
  const fall = smooth(1.1, 4.5, t)
  if (fall > 0.01) {
    inner(c, p, d, R, `rgba(178,148,100,${0.85 * fall})`, rimW * 1.7, 0, 0, ext)
    inner(c, p, d, R, `rgba(160,128,82,${0.6 * fall})`, rimW * 0.6, 0, 0, ext)
  }
  inner(c, p, d, R, `rgba(${fall > 0.5 ? '186,160,112' : '201,181,142'},${0.25 + 0.75 * fall})`, rimW, -rimW * (0.5 + 0.25 * fall), -rimW * (0.55 + 0.25 * fall), ext)
  inner(c, p, d, R, `rgba(255,253,246,${0.15 + 0.85 * fall})`, rimW * 0.9, rimW * (0.4 + 0.2 * fall), rimW * (0.45 + 0.2 * fall), ext)
  // a crisp lit lip on the top-left edge of a thick lump (the cushion's shoulder catching the light)
  if (fall > 0.2) inner(c, p, d, R, `rgba(255,255,252,${0.6 * fall})`, 1.2 * sc, 0.9 * sc, 1 * sc, ext)

  // ---- 4. speckle and ridges ----
  c.save()
  c.clip(p, 'evenodd')
  if (d.ridges) {
    for (const rg of d.ridges) {
      if (rg.a <= 0.01) continue
      const ux = Math.cos(rg.phi)
      const uy = Math.sin(rg.phi)
      for (const f of rg.at) {
        const cx = d.x + ux * f * mean
        const cy = d.y + uy * f * mean
        const L = mean * 2.6
        // a soft, shallow trough across the stroke (a band of shade fading to a faint crest, no hard line)
        const W = 7 * sc
        const g = c.createLinearGradient(cx - ux * W, cy - uy * W, cx + ux * W, cy + uy * W)
        g.addColorStop(0, 'rgba(200,178,136,0)')
        g.addColorStop(0.4, `rgba(200,178,136,${0.13 * rg.a})`)
        g.addColorStop(0.62, `rgba(255,252,242,${0.16 * rg.a})`)
        g.addColorStop(1, 'rgba(255,252,242,0)')
        c.fillStyle = g
        c.beginPath()
        c.moveTo(cx - uy * L - ux * W, cy + ux * L - uy * W)
        c.lineTo(cx + uy * L - ux * W, cy - ux * L - uy * W)
        c.lineTo(cx + uy * L + ux * W, cy - ux * L + uy * W)
        c.lineTo(cx - uy * L + ux * W, cy + ux * L + uy * W)
        c.closePath()
        c.fill()
      }
    }
  }
  if (d.specks) {
    const n = d.r.length
    const rot = d.rot ?? 0
    const f = d.flip ?? 1
    const fa = d.flipAx ?? 0
    const ca = Math.cos(fa)
    const sa = Math.sin(fa)
    const spread = clamp(Math.sqrt(4.5 / t), 1, 2.2)
    for (const s of d.specks) {
      // radius along this angle, interpolated
      let a = s.a - rot
      a = ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)
      const fi = (a / (2 * Math.PI)) * n
      const i0 = Math.floor(fi) % n
      const u = fi - Math.floor(fi)
      const rr = (d.r[i0] * (1 - u) + d.r[(i0 + 1) % n] * u) * k * s.f
      let px = rr * Math.cos(s.a)
      let py = rr * Math.sin(s.a)
      if (f !== 1) {
        const uu = px * ca + py * sa
        const vv = -px * sa + py * ca
        px = uu * f * ca - vv * sa
        py = uu * f * sa + vv * ca
      }
      // specks thin out and spread as the dough grows; the underside carries more
      const al = s.al * (0.8 + 0.2 / spread) * (1 + (d.under ?? 0))
      c.fillStyle = `rgba(255,255,255,${Math.min(0.95, al)})`
      c.beginPath()
      c.ellipse(d.x + px, d.y + py, s.s * sc * spread * 0.8, s.s * sc * 0.8, s.a, 0, Math.PI * 2)
      c.fill()
    }
  }
  c.restore()
  // the hole's torn lip: a few dough threads and a shadowed far edge
  if (d.hole) {
    const h = d.hole
    c.save()
    c.strokeStyle = 'rgba(176,150,108,0.55)'
    c.lineWidth = 0.9
    c.beginPath()
    c.moveTo(h.x + h.xs[0], h.y + h.ys[0])
    for (let i = 1; i < h.xs.length; i++) c.lineTo(h.x + h.xs[i], h.y + h.ys[i])
    c.closePath()
    c.stroke()
    c.restore()
  }
  c.restore()
}

/** An irregular hole, 8 to 14 px across, just inside the edge at angle `a` (radius `rr` px from the centre). */
export function makeHole(rnd: () => number, x: number, y: number, a: number, rr: number) {
  const size = 8 + rnd() * 6
  const hx = x + Math.cos(a) * (rr - size * 0.9)
  const hy = y + Math.sin(a) * (rr - size * 0.9)
  const xs: number[] = []
  const ys: number[] = []
  const n = 11
  for (let i = 0; i < n; i++) {
    const b = (2 * Math.PI * i) / n
    // stretched along the edge, ragged
    const m = (size / 2) * (0.55 + rnd() * 0.6)
    const along = 1.35
    const ex = Math.cos(b) * m
    const ey = Math.sin(b) * m * along
    xs.push(ex * Math.cos(a) - ey * Math.sin(a))
    ys.push(ex * Math.sin(a) + ey * Math.cos(a))
  }
  return { x: hx, y: hy, xs, ys }
}
