// Roll It Out: the design space and small helpers. Seen from straight above; design px are CSS px on a
// 390 x 844 phone, the dough is modelled in mm and drawn at 2.6 px per mm. Light from the top left.

export const DESIGN_W = 390
export const DESIGN_H = 844
/** px per mm */
export const K = 2.6
/** the dough's fixed centre */
export const CX = 195
export const CY = 440
/** where the pin lies before the first stroke (centre; its axis is horizontal) */
export const PIN_REST = { x: 195, y: 596 }
/** a dumpling pin is short and slim (about 30 cm by 2.5 cm): 64% of the screen width, 30 px thick (lead's gate) */
export const PIN_R = 15
export const PIN_LEN = 250
/** the tray (盖帘): a round sorghum-stalk tray, about a third on screen at the top right */
export const TRAY = { x: 436, y: 112, r: 172 }
/** the row of waiting lumps down the left edge */
export const ROW = { x: 28, y0: 322, dy: 52, n: 5 }
/** the flour mound, bottom left */
export const MOUND = { x: 64, y: 742, r: 45 }
/** the enamel filling bowl, top left */
export const BOWL = { x: 66, y: 162, r: 52 }

export interface View {
  /** design px to CSS px */
  s: number
  ox: number
  oy: number
  w: number
  h: number
  dpr: number
  desktop: boolean
}

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

/** Small seeded RNG so baked textures are the same on every load. */
export function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let x = a
    x = Math.imul(x ^ (x >>> 15), x | 1)
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61)
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  return c
}

/** A smooth closed path through points (quadratic curves through the midpoints). */
export function smoothPath(p: Path2D | CanvasRenderingContext2D, xs: ArrayLike<number>, ys: ArrayLike<number>) {
  const n = xs.length
  const mx = (i: number) => (xs[i % n] + xs[(i + 1) % n]) / 2
  const my = (i: number) => (ys[i % n] + ys[(i + 1) % n]) / 2
  p.moveTo(mx(n - 1), my(n - 1))
  for (let i = 0; i < n; i++) p.quadraticCurveTo(xs[i], ys[i], mx(i), my(i))
  p.closePath()
}
