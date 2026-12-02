// Roll It Out / 擀皮儿: a floured board, a lump of dough and a rolling pin. Drag anywhere and the pin rolls
// with the finger (relative drag); its axis turns to stay across the direction of travel. Over the dough, each
// px of travel thins it and spreads it toward where the pin is going (model.ts). About ten strokes make a
// wrapper; the direction of each stroke decides its shape, and Mum names it.
import { BOWL, CX, CY, DESIGN_H, DESIGN_W, K, MOUND, PIN_R, PIN_REST, ROW, TRAY, type View, clamp, makeCanvas } from './geom'
import { bakeBackground, bakeFlour, cleanPatch, drawLump, drawMound, makeWipeStrip, wipeFlour } from './board'
import { type DoughDraw, type Ridge, type Speck, doughPath, drawDough, drawDoughShadow, makeHole, makeSpecks } from './dough'
import { PIN_HALF, type PinDraw, drawPin, drawPinShadow, pinHalfAt } from './pin'
import { DONE_T, N, SHAPE_NO, STEP, TEAR_T, type Dough, type Shape, TH, encodeOutline, judge, longest, newDough, roll } from './model'
import { live, stats } from './share'
import { setupCanvas, runLoop } from './engine/juice'

const Q = new URLSearchParams(location.search)
const SHOT = Q.get('shot')

// ?seed=<n> makes every random choice repeatable (dev, and the gate stills)
if (Q.has('seed') && (import.meta.env.DEV || SHOT)) {
  let a = Number(Q.get('seed')) >>> 0 || 1
  Math.random = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const REDUCED = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
const DEG = Math.PI / 180
/** a stroke reverses when the finger heads back against it by this much (cosine) after a few px */
const REVERSE = -0.35
/** the tray's scale for finished wrappers */
const TRAY_K = K * 0.32
const TRAY_MAX = 12

export interface GameHooks {
  onCount(n: number, round: number): void
  onReady(): void
  onFirst?(): void
  /** a line to show (a strings.ts key and its values) for `ms` */
  onLine?(key: string, vars: Record<string, string | number>, ms: number): void
}

export interface GameApi {
  dispose(): void
}

interface Wrapper {
  r: Float64Array
  t: number
  specks: Speck[]
  hole: DoughDraw['hole']
  round: number
  cls: Shape
  /** its place on the tray */
  x: number
  y: number
  rot: number
}

interface Stroke {
  /** unit direction */
  ux: number
  uy: number
  /** px of travel over the dough in this stroke */
  on: number
  /** px of travel in this stroke */
  len: number
}

export function startGame(canvas: HTMLCanvasElement, hooks: GameHooks): GameApi {
  const view: View = { s: 1, ox: 0, oy: 0, w: 0, h: 0, dpr: 1, desktop: false }
  let R = 2
  let bg: HTMLCanvasElement | null = null
  let flour: HTMLCanvasElement | null = null
  let props: HTMLCanvasElement | null = null
  let propsDirty = true
  const strip = makeWipeStrip()

  // ---------- state ----------
  let dough: Dough = newDough(Math.random)
  let specks = makeSpecks(Math.random)
  let ridges: Ridge[] = []
  let hole: DoughDraw['hole'] = null
  /** stuck to the pin: the stroke's direction and how much has wrapped on (px) */
  let stuck: { ux: number; uy: number; wrap: number } | null = null
  const pin: PinDraw = { x: PIN_REST.x, y: PIN_REST.y, ang: 0, roll: 0, lift: 0 }
  let angTarget = 0
  let speed = 0
  let stroke: Stroke | null = null
  let strokes = 0
  /** px of on-dough travel not yet fed to the model (it runs in exact STEP chunks) */
  let carry = 0
  let carryPhi = 0
  const tray: Wrapper[] = []
  let made = 0
  /** a lump in flight from the row, or a wrapper in flight to the tray */
  let mode: 'roll' | 'lift' | 'fly' | 'press' = 'roll'
  let modeAt = 0
  let flying: Wrapper | null = null
  let flyFrom = { x: CX, y: CY }
  let dirty = true

  const { stage, dispose: disposeCanvas } = setupCanvas(canvas, (s) => {
    view.w = s.w
    view.h = s.h
    view.dpr = s.dpr
    view.desktop = s.w > s.h * 1.1
    if (view.desktop) {
      view.s = Math.min(s.h / (DESIGN_H + 40), s.w / (DESIGN_W + 200))
      view.ox = (s.w - DESIGN_W * view.s) / 2
      view.oy = (s.h - DESIGN_H * view.s) / 2
    } else {
      view.s = Math.min(s.w / DESIGN_W, s.h / DESIGN_H)
      view.ox = (s.w - DESIGN_W * view.s) / 2
      view.oy = (s.h - DESIGN_H * view.s) / 2
    }
    R = view.s * view.dpr
    bg = bakeBackground(view)
    const old = flour
    flour = bakeFlour(view)
    if (old && old.width === flour.width && old.height === flour.height) {
      const fc = flour.getContext('2d')!
      fc.setTransform(1, 0, 0, 1, 0, 0)
      fc.clearRect(0, 0, flour.width, flour.height)
      fc.drawImage(old, 0, 0)
    }
    propsDirty = true
    dirty = true
  })

  const doughDraw = (): DoughDraw => ({ r: dough.r, t: dough.t, x: CX, y: CY, specks, ridges, hole, cut: stuck ? cutLine() : null })

  /** the line the dough lifts off along when stuck: through the pin's contact, keeping the side ahead */
  const cutLine = () => ({ x: pin.x, y: pin.y, nx: stuck!.ux, ny: stuck!.uy })

  // ---------- the pin over the dough ----------
  /** The dough's reach (px) from its centre along direction a (radians). */
  function reach(a: number) {
    const n = N
    let u = (a / (2 * Math.PI)) * n
    u = ((u % n) + n) % n
    const i0 = Math.floor(u)
    const f = u - i0
    return (dough.r[i0] * (1 - f) + dough.r[(i0 + 1) % n] * f) * K
  }
  /** Is the pin's axis across the dough? (the axis line passes inside the outline) */
  function onDough() {
    if (mode !== 'roll') return false
    const ex = -Math.sin(pin.ang)
    const ey = Math.cos(pin.ang)
    // signed distance from the dough's centre to the axis, measured across the axis
    const d = (pin.x - CX) * ex + (pin.y - CY) * ey
    const a = d >= 0 ? Math.atan2(ey, ex) : Math.atan2(-ey, -ex)
    return Math.abs(d) < reach(a) - 2
  }

  /** The pin moves by (dx, dy) design px over dt seconds (finger or script). */
  function movePin(dx: number, dy: number, dt: number) {
    const dist = Math.hypot(dx, dy)
    // keep the centre within 160 px of the dough's centre
    let nx = pin.x + dx
    let ny = pin.y + dy
    const ox = nx - CX
    const oy = ny - CY
    const od = Math.hypot(ox, oy)
    if (od > 160) {
      nx = CX + (ox / od) * 160
      ny = CY + (oy / od) * 160
    }
    dx = nx - pin.x
    dy = ny - pin.y
    const moved = Math.hypot(dx, dy)
    speed = speed * 0.7 + (dt > 0 ? dist / dt : 0) * 0.3
    if (moved < 1e-6) return
    const ux = dx / moved
    const uy = dy / moved
    // the axis turns to lie across the travel, smoothed over 120 ms, and holds below 40 px/s
    if (speed >= 40) {
      angTarget = Math.atan2(uy, ux) + Math.PI / 2
      let diff = angTarget - pin.ang
      diff = ((((diff + Math.PI / 2) % Math.PI) + Math.PI) % Math.PI) - Math.PI / 2
      pin.ang += diff * (1 - Math.exp(-Math.max(dt, 0.004) / 0.12))
    }
    // the stroke: starts with movement, ends on a reversal (or the finger lifting)
    if (stroke) {
      const c = ux * stroke.ux + uy * stroke.uy
      if (stroke.len > 6 && c < REVERSE) endStroke()
    }
    if (!stroke) stroke = { ux, uy, on: 0, len: 0 }
    else {
      // follow a gently curving stroke's direction
      const k = Math.min(1, moved / 30)
      const sx = stroke.ux * (1 - k) + ux * k
      const sy = stroke.uy * (1 - k) + uy * k
      const sl = Math.hypot(sx, sy) || 1
      stroke.ux = sx / sl
      stroke.uy = sy / sl
    }
    stroke.len += moved
    // roll: the grain turns with the travel across the axis
    const ex = -Math.sin(pin.ang)
    const ey = Math.cos(pin.ang)
    pin.roll += (dx * ex + dy * ey) / PIN_R
    const was = { x: pin.x, y: pin.y }
    pin.x = nx
    pin.y = ny
    if (flour) wipeFlour(flour, view, strip, was.x, was.y, pin.x, pin.y, pin.ang, 0.13)
    if (onDough()) {
      stroke.on += moved
      if (stuck) stuck.wrap += moved
      else feed(Math.atan2(uy, ux), moved)
    }
    dirty = true
  }

  /** feed on-dough travel to the model in exact STEP chunks (as the unit test does) */
  function feed(phi: number, d: number) {
    carryPhi = phi
    carry += d
    while (carry >= STEP) {
      carry -= STEP
      roll(dough, carryPhi, STEP)
    }
    if (dough.t < TEAR_T && !hole) tear()
  }

  function endStroke() {
    if (!stroke) return
    const s = stroke
    stroke = null
    if (s.on < 8) return
    strokes++
    // the mark the pin leaves: two or three faint ridges across the stroke
    const n = 2 + (Math.random() < 0.5 ? 1 : 0)
    const at: number[] = []
    for (let i = 0; i < n; i++) at.push(-0.55 + (1.1 * (i + 0.2 + Math.random() * 0.6)) / n)
    ridges = [{ phi: Math.atan2(s.uy, s.ux), at, a: 1 }]
    ridgesAt = performance.now()
    hooks.onCount(made + 1, judge(dough.r).round)
    if (dough.t <= DONE_T && !stuck) done()
  }
  let ridgesAt = 0

  function tear() {
    const i = longest(dough.r)
    hole = makeHole(Math.random, CX, CY, TH[i], dough.r[i] * K)
    stroke = null
    done()
  }

  function trayPlace(j: number) {
    // a fan down the tray's visible edge, oldest at the top, the newest lowest and on top
    const a = (226 - j * 9) * DEG
    return { x: TRAY.x + Math.cos(a) * 122, y: TRAY.y + Math.sin(a) * 122 }
  }

  function done(now = performance.now()) {
    const j = judge(dough.r, !!hole)
    made++
    const w: Wrapper = { r: Float64Array.from(dough.r), t: dough.t, specks, hole, round: j.round, cls: j.cls, x: 0, y: 0, rot: (Math.random() - 0.5) * 0.6 }
    flying = w
    flyFrom = { x: CX, y: CY }
    mode = 'lift'
    modeAt = now
    lastJudged = { ...j, strokes }
    hooks.onLine?.(`roll_c_${j.cls}`, {}, 3200)
  }
  let lastJudged: ReturnType<typeof judge> & { strokes: number } = { round: 100, a: [0, 0, 0, 0], cls: 'round', strokes: 0 }

  function landWrapper(w: Wrapper) {
    if (tray.length >= TRAY_MAX) tray.shift()
    tray.push(w)
    tray.forEach((t, j) => Object.assign(t, trayPlace(j)))
    propsDirty = true
  }

  function newLump() {
    dough = newDough(Math.random)
    specks = makeSpecks(Math.random)
    ridges = []
    hole = null
    stuck = null
    strokes = 0
    carry = 0
  }

  function stepMode(now: number) {
    if (mode === 'roll') return
    const el = now - modeAt
    dirty = true
    if (mode === 'lift') {
      pin.lift = Math.min(1, el / 200) * 26
      if (el >= 200) {
        mode = 'fly'
        modeAt = now
        if (flour) cleanPatch(flour, view, doughPath(doughDraw()), 0.28)
      }
    } else if (mode === 'fly') {
      if (el >= (REDUCED ? 300 : 400)) {
        landWrapper(flying!)
        flying = null
        mode = 'press'
        modeAt = now
        newLump()
      }
    } else if (mode === 'press') {
      pin.lift = 26 * Math.max(0, 1 - el / 300)
      if (el >= 300) {
        mode = 'roll'
        pin.lift = 0
        propsDirty = true
        hooks.onCount(made + 1, 100)
      }
    }
  }

  // ---------- drawing ----------
  function bakeProps() {
    props = makeCanvas(view.w * view.dpr, view.h * view.dpr)
    const c = props.getContext('2d')!
    c.setTransform(R, 0, 0, R, view.ox * view.dpr, view.oy * view.dpr)
    // wrappers on the tray, oldest first, each keeping its own outline
    c.save()
    c.beginPath()
    c.arc(TRAY.x, TRAY.y, TRAY.r - 7, 0, Math.PI * 2)
    c.clip()
    for (const w of tray) {
      const d: DoughDraw = { r: w.r, t: w.t, x: w.x, y: w.y, k: TRAY_K, rot: w.rot, specks: w.specks, hole: w.hole ? scaleHole(w.hole, w) : null, under: 0.3 }
      drawDoughShadow(c, { ...d, t: 2.2 }, R)
      drawDough(c, d, R)
    }
    c.restore()
    drawMound(c, R)
    if (mode !== 'press') for (let i = 0; i < ROW.n; i++) drawLump(c, R, i + made, ROW.x, ROW.y0 + i * ROW.dy, 0.25 * Math.sin(i * 2.1 + made))
    propsDirty = false
  }
  /** a hole made at full size, moved and scaled to the wrapper's place on the tray */
  function scaleHole(h: NonNullable<DoughDraw['hole']>, w: Wrapper) {
    const f = TRAY_K / K
    const c = Math.cos(w.rot)
    const s = Math.sin(w.rot)
    const hx = (h.x - CX) * f
    const hy = (h.y - CY) * f
    return { x: w.x + hx * c - hy * s, y: w.y + hx * s + hy * c, xs: h.xs.map((x, i) => (x * c - h.ys[i] * s) * f), ys: h.xs.map((x, i) => (x * s + h.ys[i] * c) * f) }
  }

  function drawStuck(c: CanvasRenderingContext2D) {
    if (!stuck) return
    // the span of the axis that crosses the dough: the sheet wrapped round the pin there
    const ax = Math.cos(pin.ang)
    const ay = Math.sin(pin.ang)
    const ex = -ay
    const ey = ax
    let u0 = Infinity
    let u1 = -Infinity
    const n = N
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      const px = CX + dough.r[i] * K * Math.cos(TH[i]) - pin.x
      const py = CY + dough.r[i] * K * Math.sin(TH[i]) - pin.y
      const qx = CX + dough.r[j] * K * Math.cos(TH[j]) - pin.x
      const qy = CY + dough.r[j] * K * Math.sin(TH[j]) - pin.y
      const dp = px * ex + py * ey
      const dq = qx * ex + qy * ey
      if ((dp <= 0 && dq > 0) || (dp > 0 && dq <= 0)) {
        const f = dp / (dp - dq)
        const u = (px + (qx - px) * f) * ax + (py + (qy - py) * f) * ay
        u0 = Math.min(u0, u)
        u1 = Math.max(u1, u)
      }
    }
    if (!(u1 > u0)) return
    c.save()
    c.translate(pin.x, pin.y)
    c.rotate(pin.ang)
    const h = (u: number) => pinHalfAt(u) + 3
    // the sheet on the pin: dough coloured, shaded like the cylinder, ragged at its two sides
    const path = new Path2D()
    const steps = 14
    path.moveTo(u0, -h(u0))
    for (let i = 1; i <= steps; i++) {
      const u = u0 + ((u1 - u0) * i) / steps
      path.lineTo(u, -h(u) + Math.sin(i * 2.3) * 0.8)
    }
    for (let i = 0; i <= 8; i++) path.lineTo(u1 + Math.sin(i * 1.7) * 2.2, -h(u1) + (2 * h(u1) * i) / 8)
    for (let i = steps; i >= 0; i--) {
      const u = u0 + ((u1 - u0) * i) / steps
      path.lineTo(u, h(u) + Math.sin(i * 1.9) * 0.8)
    }
    for (let i = 8; i >= 0; i--) path.lineTo(u0 + Math.sin(i * 2.1) * 2.2, -h(u0) + (2 * h(u0) * i) / 8)
    path.closePath()
    const g = c.createLinearGradient(0, -PIN_R, 0, PIN_R)
    g.addColorStop(0, '#C9B58E')
    g.addColorStop(0.18, '#F0E4C8')
    g.addColorStop(0.36, '#FFFBF0')
    g.addColorStop(0.62, '#EEE1C2')
    g.addColorStop(0.9, '#C6AF84')
    g.addColorStop(1, '#A88E62')
    c.save()
    c.shadowColor = 'rgba(80,50,20,0.35)'
    c.shadowBlur = 3 * R
    c.shadowOffsetY = 1.5 * R
    c.fillStyle = g
    c.fill(path)
    c.restore()
    // the free end of the sheet, wound round: a line across the pin with a lip
    const endA = (stuck.wrap / PIN_R) % (Math.PI * 2)
    for (const off of [0, 2.1]) {
      const a = endA + off
      if (Math.cos(a) < 0.1) continue
      c.save()
      c.clip(path)
      c.strokeStyle = 'rgba(176,150,104,0.75)'
      c.lineWidth = 1.4
      c.beginPath()
      for (let i = 0; i <= steps; i++) {
        const u = u0 + ((u1 - u0) * i) / steps
        const y = pinHalfAt(u) * Math.sin(a) + Math.sin(i * 1.3 + off) * 1.2
        if (i) c.lineTo(u, y)
        else c.moveTo(u, y)
      }
      c.stroke()
      c.restore()
    }
    // flour specks on the wrapped sheet
    c.save()
    c.clip(path)
    for (let i = 0; i < 40; i++) {
      const u = u0 + (u1 - u0) * ((i * 0.618) % 1)
      const y = (((i * 0.377) % 1) * 2 - 1) * PIN_R * 0.9
      c.fillStyle = 'rgba(255,255,255,0.7)'
      c.fillRect(u, y, 1.1, 1.1)
    }
    c.restore()
    // the sheet still peeling up off the board on the trailing side: a taut flap from the pin down to the board
    const side = Math.sign(-(stuck.ux * ex + stuck.uy * ey)) || 1
    const y0 = h(0) * side
    const y1 = (h(0) + 16) * side
    const flap = new Path2D()
    flap.moveTo(u0 + 3, y0)
    flap.lineTo(u1 - 3, y0)
    flap.quadraticCurveTo(u1 - 10, (y0 + y1) / 2, u1 - 18, y1)
    flap.lineTo(u0 + 18, y1)
    flap.quadraticCurveTo(u0 + 10, (y0 + y1) / 2, u0 + 3, y0)
    flap.closePath()
    const fg = c.createLinearGradient(0, y0, 0, y1)
    fg.addColorStop(0, '#D9C8A2')
    fg.addColorStop(0.5, '#EFE3C8')
    fg.addColorStop(1, 'rgba(243,233,210,0.9)')
    c.save()
    c.shadowColor = 'rgba(70,40,14,0.35)'
    c.shadowBlur = 5 * R
    c.shadowOffsetY = 4 * R * side
    c.fillStyle = fg
    c.fill(flap)
    c.restore()
    // stretch lines in the flap
    c.strokeStyle = 'rgba(190,168,124,0.45)'
    c.lineWidth = 0.8
    for (let i = 1; i < 6; i++) {
      const u = u0 + 14 + ((u1 - u0 - 28) * i) / 6
      c.beginPath()
      c.moveTo(u, y0 + side)
      c.lineTo(u + (u - (u0 + u1) / 2) * 0.05, y1 - side * 2)
      c.stroke()
    }
    c.restore()
  }

  function render(now: number) {
    const c = stage.ctx
    c.setTransform(1, 0, 0, 1, 0, 0)
    if (bg) c.drawImage(bg, 0, 0)
    if (flour) c.drawImage(flour, 0, 0)
    if (propsDirty || !props) bakeProps()
    if (!hidePin) c.drawImage(props!, 0, 0)
    c.setTransform(R, 0, 0, R, view.ox * view.dpr, view.oy * view.dpr)
    if (mode === 'press') {
      // the next lump hops from the row and is pressed flat: a 30 mm ball to the 40 mm disc
      const u = clamp((now - modeAt) / 300, 0, 1)
      for (let i = 1; i < ROW.n; i++) drawLump(c, R, i + made - 1, ROW.x, ROW.y0 + (i - u) * ROW.dy, 0.25 * Math.sin(i * 2.1 + made - 1))
      const hop = Math.min(1, u / 0.6)
      const x = ROW.x + (CX - ROW.x) * hop
      const y = ROW.y0 + (CY - ROW.y0) * hop - Math.sin(hop * Math.PI) * 40
      const press = clamp((u - 0.6) / 0.4, 0, 1)
      const rr = 15 + 5 * press
      const d: DoughDraw = { r: new Float64Array(N).fill(rr), t: 11 - 6.5 * press, x, y, specks, lift: (1 - press) * Math.sin(hop * Math.PI) * 30 }
      drawDoughShadow(c, d, R)
      drawDough(c, d, R)
    } else if (mode === 'fly' && flying) {
      const u = clamp((now - modeAt) / (REDUCED ? 300 : 400), 0, 1)
      const e = u * u * (3 - 2 * u)
      const slot = trayPlace(Math.min(tray.length, TRAY_MAX - 1))
      const x = flyFrom.x + (slot.x - flyFrom.x) * e
      const y = flyFrom.y + (slot.y - flyFrom.y) * e - Math.sin(e * Math.PI) * 50
      const k = K + (TRAY_K - K) * e
      const flip = REDUCED ? 1 : Math.abs(Math.cos(e * Math.PI))
      const d: DoughDraw = { r: flying.r, t: flying.t, x, y, k, rot: flying.rot * e, flip, flipAx: 0.3, specks: flying.specks, under: REDUCED ? 0 : e > 0.5 ? 1 : 0, lift: Math.sin(e * Math.PI) * 40 }
      if (REDUCED) c.globalAlpha = 1 - e * 0.3
      drawDoughShadow(c, d, R)
      drawDough(c, d, R)
      c.globalAlpha = 1
    } else {
      const dd = doughDraw()
      if (ridges.length) {
        const a = clamp(1 - (now - ridgesAt) / 600, 0, 1)
        ridges[0].a = SHOT ? 1 : a
      }
      drawDoughShadow(c, dd, R)
      drawDough(c, dd, R)
    }
    // the pin: its shadow is shorter where it lies on the dough
    if (mode === 'roll' || mode === 'lift') {
      const dp = doughPath(doughDraw())
      const outside = new Path2D()
      outside.rect(-2000, -2000, 4000, 4000)
      outside.addPath(dp)
      drawPinShadow(c, pin, R, outside, true)
      if (pin.lift < 4) drawPinShadow(c, pin, R, dp, false, true)
    } else drawPinShadow(c, pin, R)
    if (!hidePin) {
      drawPin(c, pin)
      drawStuck(c)
    }
    dirty = false
  }

  // ---------- input ----------
  let pointer: { id: number; x: number; y: number; t: number } | null = null
  let first = true
  const toDesign = (e: PointerEvent) => ({ x: (e.clientX - view.ox) / view.s, y: (e.clientY - view.oy) / view.s })
  const onDown = (e: PointerEvent) => {
    if (SHOT || pointer) return
    const p = toDesign(e)
    pointer = { id: e.pointerId, x: p.x, y: p.y, t: e.timeStamp }
    canvas.setPointerCapture?.(e.pointerId)
    if (first) {
      first = false
      hooks.onFirst?.()
    }
    // taps on the props (flour mound, bowl, lumps) are handled on pointer up if the finger did not move
    downAt = { x: p.x, y: p.y, moved: 0 }
  }
  let downAt = { x: 0, y: 0, moved: 0 }
  const onMove = (e: PointerEvent) => {
    if (!pointer || e.pointerId !== pointer.id) return
    const p = toDesign(e)
    const dt = Math.max(0.001, (e.timeStamp - pointer.t) / 1000)
    const dx = p.x - pointer.x
    const dy = p.y - pointer.y
    downAt.moved += Math.hypot(dx, dy)
    pointer = { id: e.pointerId, x: p.x, y: p.y, t: e.timeStamp }
    if (mode === 'roll') movePin(dx, dy, dt)
  }
  const onUp = (e: PointerEvent) => {
    if (!pointer || e.pointerId !== pointer.id) return
    pointer = null
    endStroke()
    if (downAt.moved < 6) tap(downAt.x, downAt.y)
  }
  function tap(x: number, y: number) {
    if (Math.hypot(x - MOUND.x, y - MOUND.y) < MOUND.r + 6) {
      // phase 2: the pinch of flour; for now the mound unsticks the dough
      if (stuck) {
        stuck = null
        dirty = true
      }
    }
    void BOWL
  }
  canvas.addEventListener('pointerdown', onDown)
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onUp)

  let frozen = false
  let hidePin = false
  /** The peak's picture: the wrapper alone on the board just before it lifts, a square round the dough's centre. */
  function snapshot() {
    hidePin = true
    const was = { ...pin }
    pin.x = -900
    render(performance.now())
    // the card's picture window is wide (about 1.9 : 1): the crop is that shape, tall enough for the whole wrapper
    let bx0 = Infinity
    let bx1 = -Infinity
    let by0 = Infinity
    let by1 = -Infinity
    for (let i = 0; i < N; i++) {
      const x = CX + dough.r[i] * K * Math.cos(TH[i])
      const y = CY + dough.r[i] * K * Math.sin(TH[i])
      bx0 = Math.min(bx0, x)
      bx1 = Math.max(bx1, x)
      by0 = Math.min(by0, y)
      by1 = Math.max(by1, y)
    }
    const hh = by1 - by0 + 30
    const ww = Math.max(bx1 - bx0 + 30, hh * 1.9)
    const d = view.dpr
    // device px: the crop, and the part of it that is on the canvas; past the canvas's sides the bare board is
    // mirrored (its grain runs across, so the seam does not show)
    const sx = Math.round((view.ox + ((bx0 + bx1) / 2 - ww / 2) * view.s) * d)
    const sy = Math.round((view.oy + ((by0 + by1) / 2 - hh / 2) * view.s) * d)
    const sw = Math.round(ww * view.s * d)
    const sh = Math.round(hh * view.s * d)
    const cv = makeCanvas(sw, sh)
    const g = cv.getContext('2d')!
    const W = canvas.width
    const a = Math.max(0, sx)
    const b = Math.min(W, sx + sw)
    g.drawImage(canvas, a, sy, b - a, sh, a - sx, 0, b - a, sh)
    if (sx < 0) {
      const l = Math.min(-sx, b - a)
      g.save()
      g.translate(-sx, 0)
      g.scale(-1, 1)
      g.drawImage(canvas, 0, sy, l, sh, 0, 0, l, sh)
      g.restore()
    }
    if (sx + sw > W) {
      const r = Math.min(sx + sw - W, b - a)
      g.save()
      g.translate(W - sx, 0)
      g.scale(-1, 1)
      g.drawImage(canvas, W - r, sy, r, sh, -r, 0, r, sh)
      g.restore()
    }
    Object.assign(pin, was)
    hidePin = false
    render(performance.now())
    return cv
  }
  const stopLoop = runLoop((_dt, now) => {
    if (frozen) return
    stepMode(now)
    if (ridges.length && now - ridgesAt < 700) dirty = true
    if (dirty || mode !== 'roll') render(now)
  })

  // ---------- scripted stills (?shot=) ----------
  /** One stroke by the real code path: put the pin down at the start, roll `len` px in direction `phi`, lift. */
  function scriptStroke(phi: number, len: number, through = true) {
    const ux = Math.cos(phi)
    const uy = Math.sin(phi)
    // centred on the dough (a stroke through it), or starting at the centre (away only, the pin lifted back)
    const back = through ? len / 2 : len * 0.15
    pin.x = CX - ux * back
    pin.y = CY - uy * back
    pin.ang = phi + Math.PI / 2
    stroke = null
    speed = 400
    const stepPx = 4
    for (let d = 0; d < len; d += stepPx) movePin(ux * stepPx, uy * stepPx, 0.01)
    endStroke()
  }
  function runScript(dirs: number[], len = 170) {
    for (let k = 0; k < 40 && mode === 'roll'; k++) scriptStroke(dirs[k % dirs.length], len)
  }
  function settle() {
    // finish any wrapper sequence at once
    if (mode !== 'roll') {
      if (flying) landWrapper(flying)
      flying = null
      newLump()
      mode = 'roll'
    }
  }
  /** the wrapper alone on the board just before it lifts (the done sequence frozen at its start) */
  function freezeDone() {
    mode = 'roll'
    flying = null
    hooks.onCount(made, lastJudged.round)
    const data = { n: made, r: lastJudged.round, sh: SHAPE_NO[lastJudged.cls], st: lastJudged.strokes }
    live.data = () => data
    stats.last = encodeOutline(dough.r, lastJudged.round)
  }

  const U = -90 * DEG
  const Dn = 90 * DEG
  const L = 180 * DEG
  const Rt = 0
  async function runShot(name: string) {
    if (name === 'lump') {
      // a fresh disc and the pin beside it
    } else if (name === 'mid') {
      for (let k = 0; k < 5; k++) scriptStroke(k % 2 ? Dn : U, 170)
      pin.x = CX
      pin.y = CY + 18
      pin.ang = 0
    } else if (name === 'round' || name === 'map' || name === 'card') {
      const dirs = name === 'round' ? [0, 180, 60, 240, 120, 300].map((a) => U + a * DEG) : [U, -135 * DEG, -45 * DEG]
      if (name === 'round') runScript(dirs)
      else for (let k = 0; k < 40 && mode === 'roll'; k++) scriptStroke(dirs[k % 3], 170, false)
      freezeDone()
      // the pin lifted off, lying below
      pin.x = CX + 20
      pin.y = CY + 150
      pin.ang = -8 * DEG
      pin.lift = 22
      ridges = []
      hooks.onLine?.(name === 'card' ? '' : `roll_c_${lastJudged.cls}`, {}, 1e9)
    } else if (name === 'stick') {
      for (let k = 0; k < 4; k++) scriptStroke(k % 2 ? Dn : U, 170)
      // the fifth stroke, upward: the trailing edge lifts onto the pin
      stuck = { ux: 0, uy: -1, wrap: 0 }
      scriptStroke(U, 60)
      pin.x = CX
      pin.y = CY + 34
      pin.ang = 0
      stuck.wrap = 150
      hooks.onLine?.('roll_stick', {}, 1e9)
    } else if (name === 'tray') {
      const pats: { dirs: number[]; len?: number; away?: boolean }[] = [
        { dirs: [U, Dn] },
        { dirs: [0, 1, 2, 3, 4, 5, 6, 7].map((k) => U + k * 67.5 * DEG) },
        { dirs: [U, Dn, L, Rt] },
        { dirs: [U, -135 * DEG, -45 * DEG], away: true },
        { dirs: [U, U + 120 * DEG, U + 240 * DEG] },
        { dirs: [U, Dn, L] },
        { dirs: [0, 1, 2, 3, 4, 5, 6, 7].map((k) => U + k * 45 * DEG) },
        { dirs: [U, Rt], away: true },
        { dirs: [U, Dn, U, Dn, L, Rt] },
        { dirs: [0, 1, 2, 3, 4, 5, 6, 7].map((k) => U + k * 67.5 * DEG) },
        { dirs: [U], away: true },
        { dirs: [0, 1, 2, 3, 4, 5, 6, 7].map((k) => 20 * DEG + k * 67.5 * DEG) },
      ]
      for (const p of pats) {
        for (let k = 0; k < 40 && mode === 'roll'; k++) scriptStroke(p.dirs[k % p.dirs.length], p.len ?? 170, !p.away)
        settle()
      }
      pin.x = PIN_REST.x
      pin.y = PIN_REST.y
      pin.ang = 0
      pin.roll = 0.7
      hooks.onLine?.('', {}, 1)
    } else if (name === 'og') {
      for (let k = 0; k < 6; k++) scriptStroke(U + k * 67.5 * DEG, 170)
      pin.x = CX
      pin.y = CY + 40
      pin.ang = 10 * DEG
    }
    if (name !== 'round' && name !== 'map' && name !== 'card') hooks.onCount(made + 1, judge(dough.r).round)
    stroke = null
    frozen = true
    propsDirty = true
    if (name === 'card') {
      const snap = snapshot()
      live.snap = () => snap
    }
    render(performance.now())
    requestAnimationFrame(() => requestAnimationFrame(() => hooks.onReady()))
  }

  if (import.meta.env.DEV)
    (window as unknown as { __roll: unknown }).__roll = {
      get: () => ({ t: dough.t, strokes, made, mode, pin: { ...pin }, round: judge(dough.r) }),
      /** a stroke pattern (degrees, lengths in px) through the game's own stroke path, on a fresh lump; `away`: the pin lifted back each time */
      pattern(deg: number[], lens: number[], away = false) {
        newLump()
        mode = 'roll'
        let k = 0
        while (k < 60 && dough.t > DONE_T) {
          stroke = null
          scriptStroke(deg[k % deg.length] * DEG, lens[k % lens.length], !away)
          k++
          if (mode !== 'roll') break
        }
        const j = { ...lastJudged, strokes: k }
        newLump()
        mode = 'roll'
        return j
      },
    }
  if (SHOT) void runShot(SHOT)
  else {
    hooks.onCount(1, 100)
    requestAnimationFrame(() => hooks.onReady())
  }

  return {
    dispose() {
      stopLoop()
      disposeCanvas()
      canvas.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    },
  }
}

export { PIN_HALF }
