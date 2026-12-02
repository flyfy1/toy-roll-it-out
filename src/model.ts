// Roll It Out: the dough model (spec section 3). Pure and deterministic; no DOM. Millimetres throughout,
// except the pin's travel, which is in CSS px at 390 x 844 (the spec's thinning rate is per px).
// The outline is 64 radii from a fixed centre, the volume never changes, and each px of a stroke thins the
// dough and shares the new area out among the radii by the stroke's direction.

export const N = 64
/** a pressed disc 40 mm across and 4.5 mm thick */
export const R0 = 20
export const T0 = 4.5
export const V = Math.PI * R0 * R0 * T0
/** px per mm on a 390 x 844 screen */
export const PX = 2.6
/** the model advances in chunks of this many px of travel (the softening runs once per chunk). 3 px reproduces
 *  the spec's stroke table class for class (test/model.test.ts); the game feeds it exact 3 px chunks too. */
export const STEP = 3
export const DONE_T = 1.0
export const TEAR_T = 0.75

export const TH: Float64Array = (() => {
  const a = new Float64Array(N)
  for (let i = 0; i < N; i++) a[i] = (2 * Math.PI * i) / N
  return a
})()

export interface Dough {
  r: Float64Array
  /** the per-dough gain round the outline, 0.96 to 1.04, three slow lobes */
  n: Float64Array
  t: number
}

/** A fresh disc. `rnd` (0..1) seeds the gain's phase and mix; without it the gain is 1 everywhere. */
export function newDough(rnd?: () => number): Dough {
  const r = new Float64Array(N).fill(R0)
  const n = new Float64Array(N).fill(1)
  if (rnd) {
    const p3 = rnd() * Math.PI * 2
    const p2 = rnd() * Math.PI * 2
    const m = 0.6 + 0.3 * rnd()
    for (let i = 0; i < N; i++) n[i] = 1 + 0.04 * (m * Math.sin(3 * TH[i] + p3) + (1 - m) * Math.sin(2 * TH[i] + p2))
  }
  return { r, n, t: T0 }
}

export function area(r: ArrayLike<number>): number {
  let s = 0
  for (let i = 0; i < N; i++) s += r[i] * r[i]
  return (s * Math.PI) / N
}

const w = new Float64Array(N)
const tmp = new Float64Array(N)

/** Roll `dd` px in direction `phi` (radians, screen axes: y down). Returns the thickness after. */
export function roll(d: Dough, phi: number, dd: number, step = STEP): number {
  while (dd > 1e-9) {
    const s = Math.min(step, dd)
    dd -= s
    chunk(d, phi, s)
  }
  return d.t
}

function chunk(d: Dough, phi: number, dd: number) {
  const { r, n } = d
  // 1. thickness: fast at first, slow near 1 mm (and never below 0.6)
  d.t *= 1 - 0.0013 * (1 - 0.6 / d.t) * dd
  // 2. the area it must now cover
  const A = V / d.t
  // 3. share the growth: mostly toward where the pin is going, some behind
  for (let i = 0; i < N; i++) {
    const c = Math.cos(TH[i] - phi)
    const c2 = c * c
    const v = n[i] * (0.15 + 0.85 * c2 * c2)
    w[i] = c >= 0 ? v : 0.35 * v
  }
  let lo = 0
  let hi = 0.05
  const at = (k: number) => {
    let s = 0
    for (let i = 0; i < N; i++) {
      const x = r[i] + k * w[i]
      s += x * x
    }
    return (s * Math.PI) / N
  }
  while (at(hi) < A) hi *= 2
  for (let j = 0; j < 20; j++) {
    const m = (lo + hi) / 2
    if (at(m) < A) lo = m
    else hi = m
  }
  const k = (lo + hi) / 2
  for (let i = 0; i < N; i++) r[i] += k * w[i]
  // 4. soften
  for (let i = 0; i < N; i++) tmp[i] = r[i] + 0.02 * ((r[(i + N - 1) % N] + r[(i + 1) % N]) / 2 - r[i])
  r.set(tmp)
}

export type Shape = 'round' | 'egg' | 'insole' | 'tongue' | 'tri' | 'square' | 'map' | 'torn'
/** the card's class numbers 1 to 8 (spec section 9) */
export const SHAPE_NO: Record<Shape, number> = { torn: 1, round: 2, tongue: 3, insole: 4, map: 5, egg: 6, tri: 7, square: 8 }

export function harmonic(r: ArrayLike<number>, k: number): number {
  let re = 0
  let im = 0
  let s = 0
  for (let i = 0; i < N; i++) {
    re += r[i] * Math.cos(k * TH[i])
    im -= r[i] * Math.sin(k * TH[i])
    s += r[i]
  }
  return Math.hypot(re, im) / s
}

export function roundness(r: ArrayLike<number>): number {
  let lo = Infinity
  let hi = 0
  for (let i = 0; i < N; i++) {
    lo = Math.min(lo, r[i])
    hi = Math.max(hi, r[i])
  }
  return (100 * lo) / hi
}

export function longest(r: ArrayLike<number>): number {
  let hi = 0
  let at = 0
  for (let i = 0; i < N; i++)
    if (r[i] > hi) {
      hi = r[i]
      at = i
    }
  return at
}

export interface Judged {
  round: number
  a: [number, number, number, number]
  cls: Shape
}

export function judge(r: ArrayLike<number>, torn = false): Judged {
  const round = roundness(r)
  const a: [number, number, number, number] = [harmonic(r, 1), harmonic(r, 2), harmonic(r, 3), harmonic(r, 4)]
  const cls: Shape = torn
    ? 'torn'
    : round >= 85
      ? 'round'
      : a[1] >= 0.167
        ? 'tongue'
        : a[1] >= 0.1
          ? 'insole'
          : a[0] >= 0.05
            ? 'map'
            : a[1] >= 0.045
              ? 'egg'
              : a[2] >= 0.033 // spec 0.035; lowered at the lead's gate so 120-degree strokes read as tri in play
                ? 'tri'
                : a[3] >= 0.03
                  ? 'square'
                  : 'map'
  return { round: Math.round(round), a, cls }
}

/** The gift link's outline: 16 radii, each round(r / 2.3) as one base-36 digit (4..35), plus two digits of roundness. */
export function encodeOutline(r: ArrayLike<number>, round: number): string {
  let s = ''
  for (let j = 0; j < 16; j++) s += Math.max(4, Math.min(35, Math.round(r[j * 4] / 2.3))).toString(36)
  return s + String(Math.max(0, Math.min(99, Math.round(round)))).padStart(2, '0')
}

export function decodeOutline(o: string): { r: number[]; round: number } | null {
  if (!/^[4-9a-z]{16}\d{2}$/.test(o)) return null
  const r16 = [...o.slice(0, 16)].map((c) => parseInt(c, 36) * 2.3)
  // a smooth closed curve through the 16 samples (periodic Catmull-Rom), back to 64 radii
  const r: number[] = []
  for (let i = 0; i < N; i++) {
    const j = Math.floor(i / 4)
    const u = (i % 4) / 4
    const p0 = r16[(j + 15) % 16]
    const p1 = r16[j]
    const p2 = r16[(j + 1) % 16]
    const p3 = r16[(j + 2) % 16]
    r.push(0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u * u * u))
  }
  return { r, round: Number(o.slice(16)) }
}
