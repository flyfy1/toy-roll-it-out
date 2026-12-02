// Roll It Out / 擀皮儿: a floured board, a lump of dough and a rolling pin. Drag anywhere and the pin rolls
// with the finger (relative drag); its axis turns to stay across the direction of travel. Over the dough, each
// px of travel thins it and spreads it toward where the pin is going (model.ts). About ten strokes make a
// wrapper; the direction of each stroke decides its shape, and Mum names it.
import { BOWL, CX, CY, DESIGN_H, DESIGN_W, K, MOUND, PIN_R, PIN_REST, ROW, TRAY, type View, clamp, makeCanvas } from './geom'
import { bakeBackground, bakeFlour, bakeSpecks, cleanPatch, drawChopsticks, drawLump, drawMound, makeWipeStrip, wipeFlour } from './board'
import { type DoughDraw, type Ridge, type Speck, doughPath, drawDough, drawDoughShadow, makeHole, makeSpecks } from './dough'
import { PIN_HALF, type PinDraw, drawPin, drawPinShadow, pinHalfAt } from './pin'
import { DONE_T, N, SHAPE_NO, STEP, TEAR_T, type Dough, type Shape, TH, decodeOutline, encodeOutline, judge, longest, newDough, roll } from './model'
import { landing, live, offer, peakEvery, sharePeak, stats } from './share'
import { act, track } from './analytics'
import { haptic, setupCanvas, runLoop } from './engine/juice'
import { sound } from './sound'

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
/** a gift wrapper (?o=) lies at the top of the board, smaller, with a paper tag */
const GIFT = { x: 200, y: 214, k: K * 0.42, rot: -0.12 }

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

const store = {
  get(k: string) {
    try {
      return Number(localStorage.getItem(k)) || 0
    } catch {
      return 0
    }
  },
  set(k: string, v: number) {
    try {
      localStorage.setItem(k, String(v))
    } catch {
      /* private mode */
    }
  },
}

/** A recipient's gift wrapper (?o=<16 radii><2 digits>), parsed here so the main bundle need not load cards.ts. */
export function giftOf(): { r: number[]; round: number } | null {
  if (!landing.recipient) return null
  return decodeOutline(new URLSearchParams(location.search).get('o') || '')
}

export function startGame(canvas: HTMLCanvasElement, hooks: GameHooks): GameApi {
  const view: View = { s: 1, ox: 0, oy: 0, w: 0, h: 0, dpr: 1, desktop: false }
  let R = 2
  let bg: HTMLCanvasElement | null = null
  let flour: HTMLCanvasElement | null = null
  /** tray wrappers and the gift: rebaked when they change */
  let props: HTMLCanvasElement | null = null
  let propsDirty = true
  /** the mound and the row of lumps: rebaked when they change (a poked lump, a new lump) */
  let row: HTMLCanvasElement | null = null
  let rowDirty = true
  const strip = makeWipeStrip()

  // ---------- state ----------
  let dough: Dough = newDough(Math.random)
  let specks = makeSpecks(Math.random)
  let ridges: Ridge[] = []
  let hole: DoughDraw['hole'] = null
  /** stuck to the pin: the stroke's direction, the travel wrapped on (px), and where the sheet left the board
   *  (`cs`: px from the dough's centre along the stroke; the board keeps the part ahead of it) */
  let stuck: { ux: number; uy: number; wrap: number; cs: number } | null = null
  let stickArmed = false
  let stuckThisLump = false
  const pin: PinDraw = { x: PIN_REST.x, y: PIN_REST.y, ang: 0, roll: 0, lift: 0 }
  let angTarget = 0
  let speed = 0
  let lastMoveAt = 0
  let stroke: Stroke | null = null
  let strokes = 0
  /** px of on-dough travel not yet fed to the model (it runs in exact STEP chunks) */
  let carry = 0
  let carryPhi = 0
  let hapticCarry = 0
  let touchedLump = false
  let lumpAt = 0
  const tray: Wrapper[] = []
  /** wrappers this visit */
  let made = 0
  let mode: 'roll' | 'lift' | 'fly' | 'press' = 'roll'
  let modeAt = 0
  let flying: Wrapper | null = null
  let flyFrom = { x: CX, y: CY }
  let dirty = true
  // ---------- the visit ----------
  let roundStreak = 0
  const said = { five: false, ten: false, thirty: false, snow: false }
  const firsts = new Set<Shape>()
  let sinceFlour = 0
  let flourRun = 0
  let sticks = 0
  let best = store.get('roll.best')
  let sentSession = -1
  let jigAt = -1e9
  /** a poked lump: its index in the row and when */
  let poke: { i: number; at: number } | null = null
  /** a pinch of flour in flight, then bursting */
  let pinch: { at: number; x0: number; y0: number; x1: number; y1: number; specks: { x: number; y: number; vx: number; vy: number; s: number; a: number }[] } | null = null
  // the gift wrapper (?o=), sliding off once the recipient's first wrapper is done
  const g0 = SHOT ? null : giftOf()
  let gift: { r: Float64Array; round: number; specks: Speck[]; out: number } | null = g0 ? { r: Float64Array.from(g0.r.map((x) => x)), round: g0.round, specks: makeSpecks(Math.random, 160), out: -1 } : null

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
    rowDirty = true
    dirty = true
  })

  const doughDraw = (): DoughDraw => ({ r: dough.r, t: dough.t, x: CX, y: CY, specks, ridges, hole, cut: stuck ? cutLine() : null })

  /** the line the sheet lifted off along: the board keeps the side ahead of it */
  const cutLine = () => ({ x: CX + stuck!.ux * stuck!.cs, y: CY + stuck!.uy * stuck!.cs, nx: stuck!.ux, ny: stuck!.uy })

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
  /** Is the pin across the dough? (its axis passes inside the outline, and its short span reaches it) */
  function onDough() {
    if (mode !== 'roll') return false
    const ex = -Math.sin(pin.ang)
    const ey = Math.cos(pin.ang)
    // signed distance from the dough's centre to the axis, measured across the axis
    const d = (pin.x - CX) * ex + (pin.y - CY) * ey
    const a = d >= 0 ? Math.atan2(ey, ex) : Math.atan2(-ey, -ex)
    if (Math.abs(d) >= reach(a) - 2) return false
    const u = (CX - pin.x) * Math.cos(pin.ang) + (CY - pin.y) * Math.sin(pin.ang)
    const ua = u >= 0 ? pin.ang + Math.PI : pin.ang
    return Math.abs(u) < PIN_HALF + reach(ua) * 0.7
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
    lastMoveAt = performance.now()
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
    const on = onDough()
    if (!SHOT) sound.rolling(speed, on)
    if (on) {
      stroke.on += moved
      if (!touchedLump) {
        touchedLump = true
        lumpAt = performance.now()
        if (!SHOT) sound.contact()
      }
      if (!SHOT) {
        hapticCarry += moved
        if (hapticCarry >= 24) {
          hapticCarry -= 24
          haptic(4)
        }
      }
      if (stuck) {
        stuck.wrap += moved
        // the sheet keeps lifting as the pin rolls on, up to a little short of the middle
        const s = (pin.x - CX) * stuck.ux + (pin.y - CY) * stuck.uy
        stuck.cs = Math.max(stuck.cs, Math.min(s, -6))
      } else {
        feed(Math.atan2(uy, ux), moved)
        if (stickArmed && stroke.on > 20) stick(stroke.ux, stroke.uy)
      }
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

  function stick(ux: number, uy: number) {
    stickArmed = false
    stuckThisLump = true
    const s = (pin.x - CX) * ux + (pin.y - CY) * uy
    stuck = { ux, uy, wrap: 0, cs: Math.min(s, -6) }
    if (SHOT) return
    sticks++
    sound.stick()
    haptic([6, 50, 6])
    track('stick', { n: sticks })
    hooks.onLine?.('roll_stick', {}, 3400)
  }

  function endStroke() {
    if (!stroke) return
    const s = stroke
    stroke = null
    if (s.on < 8) return
    strokes++
    if (!SHOT) {
      sound.strokeEnd()
      act('roll')
    }
    // the mark the pin leaves: two or three faint ridges across the stroke
    const n = 2 + (Math.random() < 0.5 ? 1 : 0)
    const at: number[] = []
    for (let i = 0; i < n; i++) at.push(-0.55 + (1.1 * (i + 0.2 + Math.random() * 0.6)) / n)
    ridges = [{ phi: Math.atan2(s.uy, s.ux), at, a: 1 }]
    ridgesAt = performance.now()
    hooks.onCount(made + 1, judge(dough.r).round)
    // the third wrapper of a visit, and any wrapper five or more since the last flour, sticks after stroke four
    if (!SHOT && strokes === 4 && !stuck && !stuckThisLump && (made + 1 === 3 || sinceFlour >= 5)) stickArmed = true
    if (dough.t <= DONE_T && !stuck) done()
  }
  let ridgesAt = 0

  function tear() {
    const i = longest(dough.r)
    hole = makeHole(Math.random, CX, CY, TH[i], dough.r[i] * K)
    stroke = null
    if (!SHOT) {
      sound.tear()
      haptic(20)
    }
    done()
  }

  function trayPlace(j: number) {
    // a fan down the tray's visible edge, oldest at the top, the newest lowest and on top
    const a = (226 - j * 9) * DEG
    return { x: TRAY.x + Math.cos(a) * 122, y: TRAY.y + Math.sin(a) * 122 }
  }

  let lastJudged: ReturnType<typeof judge> & { strokes: number } = { round: 100, a: [0, 0, 0, 0], cls: 'round', strokes: 0 }
  /** The wrapper is done: Mum's line, the peak and its numbers, then the lift and the flight to the tray. */
  function done(now = performance.now()) {
    const j = judge(dough.r, !!hole)
    made++
    lastJudged = { ...j, strokes }
    const w: Wrapper = { r: Float64Array.from(dough.r), t: dough.t, specks, hole, round: j.round, cls: j.cls, x: 0, y: 0, rot: (Math.random() - 0.5) * 0.6 }
    flying = w
    flyFrom = { x: CX, y: CY }
    mode = 'lift'
    modeAt = now
    stickArmed = false
    if (SHOT) return
    roundStreak = j.cls === 'round' ? roundStreak + 1 : 0
    sinceFlour++
    flourRun = 0
    // Mum's line; a milestone replaces it once per visit
    let key = `roll_c_${j.cls}`
    if (roundStreak >= 5 && !said.five) (said.five = true), (key = 'roll_five')
    else if (made === 10 && !said.ten) (said.ten = true), (key = 'roll_ten')
    else if (made === 30 && !said.thirty) (said.thirty = true), (key = 'roll_thirty')
    hooks.onLine?.(key, {}, 3400)
    // numbers kept on the device
    store.set('roll.n', store.get('roll.n') + 1)
    const bestBefore = best
    if (j.round > best && !hole) {
      best = j.round
      store.set('roll.best', best)
    }
    const secs = Math.round((now - (lumpAt || now)) / 1000)
    track('wrap_done', { n: made, shape: j.cls, round: j.round, strokes, s: secs })
    act('wrap')
    // the peak: the wrapper alone on the board, just before it lifts
    const data = { n: made, r: j.round, sh: SHAPE_NO[j.cls], st: strokes }
    stats.last = encodeOutline(dough.r, j.round)
    live.data = () => data
    const odd = (j.cls === 'tri' || j.cls === 'square' || j.cls === 'map' || j.cls === 'torn') && !firsts.has(j.cls)
    firsts.add(j.cls)
    const peak = { snap: snapshot(), data }
    if (made === 1 || odd || (j.round >= 85 && j.round > bestBefore && !hole)) sharePeak('roll', peak)
    else peakEvery('roll', made, peak)
    // the gift slides off once the recipient's own first wrapper is done
    if (gift && gift.out < 0) gift.out = now
  }

  function landWrapper(w: Wrapper) {
    if (tray.length >= TRAY_MAX) tray.shift()
    tray.push(w)
    tray.forEach((t, j) => Object.assign(t, trayPlace(j)))
    propsDirty = true
    if (!SHOT) sound.land()
  }

  function newLump() {
    dough = newDough(Math.random)
    specks = makeSpecks(Math.random)
    ridges = []
    hole = null
    stuck = null
    stickArmed = false
    stuckThisLump = false
    strokes = 0
    carry = 0
    touchedLump = false
    lumpAt = 0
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
        rowDirty = true
      }
    } else if (mode === 'press') {
      pin.lift = 26 * Math.max(0, 1 - el / 300)
      if (el >= 180 && !pressed) {
        pressed = true
        if (!SHOT) {
          sound.press()
          haptic(14)
        }
      }
      if (el >= 300) {
        mode = 'roll'
        pressed = false
        pin.lift = 0
        rowDirty = true
        hooks.onCount(made + 1, 100)
      }
    }
  }
  let pressed = false

  // ---------- drawing ----------
  function bakeProps(now: number) {
    if (!props || props.width !== canvas.width || props.height !== canvas.height) props = makeCanvas(canvas.width, canvas.height)
    const c = props.getContext('2d')!
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.clearRect(0, 0, props.width, props.height)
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
    if (gift) drawGift(c, now)
    propsDirty = !!gift && gift.out >= 0
  }
  function drawGift(c: CanvasRenderingContext2D, now: number) {
    if (!gift) return
    const u = gift.out < 0 ? 0 : clamp((now - gift.out) / 500, 0, 1)
    if (u >= 1) {
      gift = null
      return
    }
    const x = GIFT.x - u * u * 330
    const d: DoughDraw = { r: gift.r, t: 1, x, y: GIFT.y, k: GIFT.k, rot: GIFT.rot, specks: gift.specks }
    drawDoughShadow(c, d, R)
    drawDough(c, d, R)
    // the paper tag on a red thread: the sender's roundness
    const tx = x + 44
    const ty = GIFT.y + 40
    c.strokeStyle = '#B3261E'
    c.lineWidth = 1
    c.beginPath()
    c.moveTo(x + 22, GIFT.y + 22)
    c.quadraticCurveTo(tx - 10, ty - 14, tx - 12, ty - 6)
    c.stroke()
    c.save()
    c.translate(tx, ty)
    c.rotate(0.18)
    c.shadowColor = 'rgba(60,30,8,0.3)'
    c.shadowBlur = 3 * R
    c.shadowOffsetX = 1.5 * R
    c.shadowOffsetY = 2 * R
    c.fillStyle = '#FFFDF6'
    c.beginPath()
    c.moveTo(-14, -9)
    c.lineTo(22, -9)
    c.lineTo(22, 9)
    c.lineTo(-14, 9)
    c.lineTo(-20, 0)
    c.closePath()
    c.fill()
    c.shadowColor = 'transparent'
    c.fillStyle = '#C9B58E'
    c.beginPath()
    c.arc(-13, 0, 1.6, 0, Math.PI * 2)
    c.fill()
    c.fillStyle = '#B3261E'
    c.font = '700 11px ui-sans-serif, system-ui, sans-serif'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillText(`${gift.round}%`, 5, 0.5)
    c.restore()
  }
  function bakeRow(now: number) {
    if (!row || row.width !== canvas.width || row.height !== canvas.height) row = makeCanvas(canvas.width, canvas.height)
    const c = row.getContext('2d')!
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.clearRect(0, 0, row.width, row.height)
    c.setTransform(R, 0, 0, R, view.ox * view.dpr, view.oy * view.dpr)
    drawMound(c, R)
    if (mode !== 'press') {
      for (let i = 0; i < ROW.n; i++) {
        const dent = poke && poke.i === i ? clamp(1 - (now - poke.at) / 1500, 0, 1) : 0
        drawLump(c, R, i + made, ROW.x, ROW.y0 + i * ROW.dy, 0.25 * Math.sin(i * 2.1 + made), dent)
      }
    }
    if (poke && now - poke.at > 1500) poke = null
    rowDirty = !!poke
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
    // the sheet goes with the pin; draw it only while the pin is at the lift line
    const s = (pin.x - CX) * stuck.ux + (pin.y - CY) * stuck.uy
    if (Math.abs(s - stuck.cs) > 26) return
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
    u0 = Math.max(u0, -PIN_HALF + 8)
    u1 = Math.min(u1, PIN_HALF - 8)
    if (!(u1 - u0 > 30)) return
    c.save()
    c.translate(pin.x, pin.y)
    c.rotate(pin.ang)
    const h = (u: number) => pinHalfAt(u) + 2
    // the sheet on the pin: dough coloured, shaded like the cylinder, ragged at its two sides
    const path = new Path2D()
    const steps = 14
    path.moveTo(u0, -h(u0))
    for (let i = 1; i <= steps; i++) {
      const u = u0 + ((u1 - u0) * i) / steps
      path.lineTo(u, -h(u) + Math.sin(i * 2.3) * 0.6)
    }
    for (let i = 0; i <= 8; i++) path.lineTo(u1 + Math.sin(i * 1.7) * 1.8, -h(u1) + (2 * h(u1) * i) / 8)
    for (let i = steps; i >= 0; i--) {
      const u = u0 + ((u1 - u0) * i) / steps
      path.lineTo(u, h(u) + Math.sin(i * 1.9) * 0.6)
    }
    for (let i = 8; i >= 0; i--) path.lineTo(u0 + Math.sin(i * 2.1) * 1.8, -h(u0) + (2 * h(u0) * i) / 8)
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
    // the free end of the sheet, wound round: a line across the pin
    const endA = (stuck.wrap / PIN_R) % (Math.PI * 2)
    c.save()
    c.clip(path)
    for (const off of [0, 2.1]) {
      const a = endA + off
      if (Math.cos(a) < 0.1) continue
      c.strokeStyle = 'rgba(176,150,104,0.75)'
      c.lineWidth = 1.1
      c.beginPath()
      for (let i = 0; i <= steps; i++) {
        const u = u0 + ((u1 - u0) * i) / steps
        const y = pinHalfAt(u) * Math.sin(a) + Math.sin(i * 1.3 + off) * 0.8
        if (i) c.lineTo(u, y)
        else c.moveTo(u, y)
      }
      c.stroke()
    }
    for (let i = 0; i < 30; i++) {
      const u = u0 + (u1 - u0) * ((i * 0.618) % 1)
      const y = (((i * 0.377) % 1) * 2 - 1) * PIN_R * 0.9
      c.fillStyle = 'rgba(255,255,255,0.7)'
      c.fillRect(u, y, 1, 1)
    }
    c.restore()
    // the sheet still peeling up off the board on the trailing side: a taut flap from the pin down to the board
    const side = Math.sign(-(stuck.ux * ex + stuck.uy * ey)) || 1
    const y0 = h(0) * side
    const y1 = (h(0) + 13) * side
    const flap = new Path2D()
    flap.moveTo(u0 + 3, y0)
    flap.lineTo(u1 - 3, y0)
    flap.quadraticCurveTo(u1 - 9, (y0 + y1) / 2, u1 - 15, y1)
    flap.lineTo(u0 + 15, y1)
    flap.quadraticCurveTo(u0 + 9, (y0 + y1) / 2, u0 + 3, y0)
    flap.closePath()
    const fg = c.createLinearGradient(0, y0, 0, y1)
    fg.addColorStop(0, '#D9C8A2')
    fg.addColorStop(0.5, '#EFE3C8')
    fg.addColorStop(1, 'rgba(243,233,210,0.9)')
    c.save()
    c.shadowColor = 'rgba(70,40,14,0.35)'
    c.shadowBlur = 4 * R
    c.shadowOffsetY = 3 * R * side
    c.fillStyle = fg
    c.fill(flap)
    c.restore()
    c.strokeStyle = 'rgba(190,168,124,0.45)'
    c.lineWidth = 0.7
    for (let i = 1; i < 6; i++) {
      const u = u0 + 12 + ((u1 - u0 - 24) * i) / 6
      c.beginPath()
      c.moveTo(u, y0 + side)
      c.lineTo(u + (u - (u0 + u1) / 2) * 0.05, y1 - side * 2)
      c.stroke()
    }
    c.restore()
  }

  function drawPinch(c: CanvasRenderingContext2D, now: number) {
    if (!pinch) return
    const el = now - pinch.at
    if (el < 300) {
      // the pinch flies in an arc
      const u = el / 300
      const x = pinch.x0 + (pinch.x1 - pinch.x0) * u
      const y = pinch.y0 + (pinch.y1 - pinch.y0) * u - Math.sin(u * Math.PI) * 70
      c.fillStyle = 'rgba(255,255,253,0.95)'
      for (let i = 0; i < 9; i++) {
        c.beginPath()
        c.arc(x + Math.cos(i * 2.4) * 3 * (1 + u), y + Math.sin(i * 2.4) * 2.4 * (1 + u), 1.6, 0, Math.PI * 2)
        c.fill()
      }
      return
    }
    // the burst: specks spreading and settling
    const t = Math.min(1, (el - 300) / 450)
    const e = 1 - (1 - t) * (1 - t)
    for (const p of pinch.specks) {
      c.fillStyle = `rgba(255,255,253,${p.a * (0.6 + 0.4 * (1 - t))})`
      c.beginPath()
      c.arc(pinch.x1 + p.vx * e, pinch.y1 + p.vy * e, p.s * (1 + 0.6 * (1 - t)), 0, Math.PI * 2)
      c.fill()
    }
    if (t >= 1) {
      // settled: baked into the flour layer, and the ones on the dough into its speckle
      const pts = pinch.specks.map((p) => ({ x: pinch!.x1 + p.vx, y: pinch!.y1 + p.vy, s: p.s, a: p.a }))
      if (flour) bakeSpecks(flour, view, pts)
      for (const p of pts) {
        const a = Math.atan2(p.y - CY, p.x - CX)
        const d = Math.hypot(p.x - CX, p.y - CY)
        const rr = reach(a)
        if (d < rr * 0.97) specks.push({ a, f: d / rr, s: p.s * 0.8, al: p.a })
      }
      pinch = null
    }
  }

  function render(now: number) {
    const c = stage.ctx
    c.setTransform(1, 0, 0, 1, 0, 0)
    if (bg) c.drawImage(bg, 0, 0)
    if (flour) c.drawImage(flour, 0, 0)
    if (!hidePin) {
      if (propsDirty || !props) bakeProps(now)
      if (rowDirty || !row) bakeRow(now)
      c.drawImage(props!, 0, 0)
      c.drawImage(row!, 0, 0)
    }
    c.setTransform(R, 0, 0, R, view.ox * view.dpr, view.oy * view.dpr)
    if (!hidePin) drawChopsticks(c, R, clamp(1 - (now - jigAt) / 350, 0, 1), now)
    if (mode === 'press') {
      // the next lump hops from the row and is pressed flat: a 30 mm ball to the 40 mm disc
      const u = clamp((now - modeAt) / 300, 0, 1)
      for (let i = 1; i < ROW.n; i++) drawLump(c, R, i + made - 1, ROW.x, ROW.y0 + (i - u) * ROW.dy, 0.25 * Math.sin(i * 2.1 + made - 1))
      // the row refills from below
      drawLump(c, R, ROW.n + made - 1, ROW.x, ROW.y0 + (ROW.n + 1.5 - 1.5 * u) * ROW.dy, 0.25 * Math.sin(ROW.n * 2.1 + made - 1))
      const hop = Math.min(1, u / 0.6)
      const x = ROW.x + (CX - ROW.x) * hop
      const y = ROW.y0 + (CY - ROW.y0) * hop - (REDUCED ? 0 : Math.sin(hop * Math.PI) * 40)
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
      const y = flyFrom.y + (slot.y - flyFrom.y) * e - (REDUCED ? 0 : Math.sin(e * Math.PI) * 50)
      const k = K + (TRAY_K - K) * e
      const flip = REDUCED ? 1 : Math.abs(Math.cos(e * Math.PI))
      const d: DoughDraw = { r: flying.r, t: flying.t, x, y, k, rot: flying.rot * e, flip, flipAx: 0.3, specks: flying.specks, hole: null, under: REDUCED ? 0 : e > 0.5 ? 1 : 0, lift: Math.sin(e * Math.PI) * 40 }
      if (REDUCED) c.globalAlpha = 1 - e * 0.3
      drawDoughShadow(c, d, R)
      drawDough(c, d, R)
      c.globalAlpha = 1
    } else {
      const dd = doughDraw()
      if (ridges.length) {
        const a = clamp(1 - (now - ridgesAt) / 600, 0, 1)
        ridges[0].a = SHOT ? 0 : a
      }
      drawDoughShadow(c, dd, R)
      drawDough(c, dd, R)
    }
    // the pin: its shadow is shorter where it lies on the dough
    if (!hidePin) {
      if (mode === 'roll' || mode === 'lift') {
        const dp = doughPath(doughDraw())
        const outside = new Path2D()
        outside.rect(-2000, -2000, 4000, 4000)
        outside.addPath(dp)
        drawPinShadow(c, pin, R, outside, true)
        if (pin.lift < 4) drawPinShadow(c, pin, R, dp, false, true)
      } else drawPinShadow(c, pin, R)
      drawPin(c, pin)
      drawStuck(c)
      drawPinch(c, now)
    }
    dirty = false
  }

  // ---------- input ----------
  let pointer: { id: number; x: number; y: number; t: number } | null = null
  let first = true
  let downAt = { x: 0, y: 0, moved: 0 }
  const toDesign = (e: PointerEvent) => ({ x: (e.clientX - view.ox) / view.s, y: (e.clientY - view.oy) / view.s })
  const onDown = (e: PointerEvent) => {
    if (SHOT || pointer) return
    const p = toDesign(e)
    pointer = { id: e.pointerId, x: p.x, y: p.y, t: e.timeStamp }
    canvas.setPointerCapture?.(e.pointerId)
    sound.unlock()
    if (first) {
      first = false
      hooks.onFirst?.()
    }
    // taps on the props (flour mound, bowl, lumps) are handled on pointer up if the finger did not move
    downAt = { x: p.x, y: p.y, moved: 0 }
  }
  const onMove = (e: PointerEvent) => {
    if (!pointer || e.pointerId !== pointer.id) return
    const p = toDesign(e)
    const dt = Math.max(0.001, (e.timeStamp - pointer.t) / 1000)
    const dx = p.x - pointer.x
    const dy = p.y - pointer.y
    downAt.moved += Math.hypot(dx, dy)
    pointer = { id: e.pointerId, x: p.x, y: p.y, t: e.timeStamp }
    if (mode === 'roll') {
      movePin(dx, dy, dt)
      if (downAt.moved > 6) flourRun = 0
    }
  }
  const onUp = (e: PointerEvent) => {
    if (!pointer || e.pointerId !== pointer.id) return
    pointer = null
    endStroke()
    sound.rolling(0, false)
    if (downAt.moved < 6) tap(downAt.x, downAt.y)
  }
  const screenOf = (x: number, y: number): readonly [number, number] => [view.ox + x * view.s, view.oy + y * view.s]
  function tap(x: number, y: number) {
    const now = performance.now()
    if (Math.hypot(x - MOUND.x, y - MOUND.y) < MOUND.r + 8) {
      throwFlour(now)
      return
    }
    flourRun = 0
    if (Math.hypot(x - BOWL.x, y - BOWL.y) < BOWL.r + 4) {
      // the chopsticks rattle in the empty bowl; the second tap can show the bubble (roll -> chop)
      jigAt = now
      dirty = true
      sound.chopsticks()
      haptic(5)
      offer('roll', 'bowl', () => screenOf(BOWL.x + 10, BOWL.y + 30), 0)
      return
    }
    if (mode !== 'press' && Math.abs(x - ROW.x) < 30) {
      const i = Math.round((y - ROW.y0) / ROW.dy)
      if (i >= 0 && i < ROW.n && Math.abs(y - (ROW.y0 + i * ROW.dy)) < 26) {
        // a finger poke in a waiting lump, filling back in over 1.5 s; the second can show the bubble (roll -> squish)
        poke = { i, at: now }
        rowDirty = true
        sound.poke()
        haptic(6)
        const ly = ROW.y0 + i * ROW.dy
        offer('roll', 'ball', () => screenOf(ROW.x + 18, ly), 0)
      }
    }
  }
  function throwFlour(now: number) {
    // a pinch flies in an arc and bursts over the board: 60 specks that settle into the flour layer
    sinceFlour = 0
    flourRun++
    act('flour')
    sound.flour()
    haptic(8)
    const a = Math.random() * Math.PI * 2
    const d = Math.random() * 50
    const sp: NonNullable<typeof pinch>['specks'] = []
    for (let i = 0; i < 60; i++) {
      const b = Math.random() * Math.PI * 2
      const r = Math.sqrt(Math.random()) * 70
      sp.push({ x: 0, y: 0, vx: Math.cos(b) * r, vy: Math.sin(b) * r * 0.9, s: 0.5 + Math.random() * 1.1, a: 0.45 + Math.random() * 0.45 })
    }
    if (pinch && flour) bakeSpecks(flour, view, pinch.specks.map((p) => ({ x: pinch!.x1 + p.vx, y: pinch!.y1 + p.vy, s: p.s, a: p.a })))
    pinch = { at: now, x0: MOUND.x + 4, y0: MOUND.y - 8, x1: CX + Math.cos(a) * d, y1: CY + Math.sin(a) * d, specks: sp }
    // the dough drops flat and rolling goes on
    if (stuck) {
      stuck = null
      dirty = true
    }
    if (flourRun === 3 && !said.snow) {
      said.snow = true
      hooks.onLine?.('roll_snow', {}, 3400)
    }
  }
  canvas.addEventListener('pointerdown', onDown)
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onUp)

  // session_roll: on leaving, once per new count
  const onVis = () => {
    if (document.visibilityState !== 'hidden') {
      return
    }
    sound.rolling(0, false)
    if (made > 0 && made !== sentSession) {
      sentSession = made
      track('session_roll', { n: made, best })
    }
  }
  document.addEventListener('visibilitychange', onVis)

  let frozen = false
  let hidePin = false
  /** The peak's picture: the wrapper alone on the board just before it lifts, cropped to the card's wide window. */
  function snapshot() {
    hidePin = true
    // the stroke's fading ridges would freeze into a hard band across the picture
    const rg = ridges
    ridges = []
    render(performance.now())
    ridges = rg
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
    hidePin = false
    render(performance.now())
    return cv
  }
  live.snap = null

  /** dev: render times (ms), for the frame-cost check */
  const rts: number[] = []
  const stopLoop = runLoop((_dt, now) => {
    if (frozen) return
    stepMode(now)
    if (ridges.length && now - ridgesAt < 700) dirty = true
    if (now - jigAt < 400 || pinch || poke || propsDirty || rowDirty) dirty = true
    if (!pointer && speed > 0 && now - lastMoveAt > 80) {
      speed = 0
      sound.rolling(0, false)
    }
    if (dirty || mode !== 'roll') {
      const t0 = performance.now()
      render(now)
      if (import.meta.env.DEV && rts.length < 5000) rts.push(performance.now() - t0)
    }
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
    } else if (name === 'gift') {
      const o = decodeOutline(Q.get('o') || 'egfdcbbccdeffggf74')!
      gift = { r: Float64Array.from(o.r), round: o.round, specks: makeSpecks(Math.random, 160), out: -1 }
      hooks.onLine?.('roll_gift', { r: o.round }, 1e9)
    } else if (name === 'mid') {
      for (let k = 0; k < 5; k++) scriptStroke(k % 2 ? Dn : U, 170)
      pin.x = CX
      pin.y = CY + 18
      pin.ang = 0
    } else if (name === 'round' || name === 'map' || name === 'card' || name === 'tri') {
      const dirs = name === 'round' ? [0, 180, 60, 240, 120, 300].map((a) => U + a * DEG) : name === 'tri' ? [U, U + 120 * DEG, U + 240 * DEG] : [U, -135 * DEG, -45 * DEG]
      if (name === 'round' || name === 'tri') runScript(dirs)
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
      pin.x = CX
      pin.y = CY + 34
      pin.ang = 0
      stuck = { ux: 0, uy: -1, wrap: 150, cs: -34 }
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
      // the 1200 x 630 share picture: the board filling it, the dough on the right, the name on the left (App)
      if (view.w > view.h) {
        view.desktop = false
        view.s = view.h / 330
        view.ox = view.w * 0.71 - CX * view.s
        view.oy = view.h / 2 - (CY - 10) * view.s
        R = view.s * view.dpr
        bg = bakeBackground(view)
        flour = bakeFlour(view)
      }
      for (let k = 0; k < 6; k++) scriptStroke(U + k * 67.5 * DEG, 170)
      pin.x = CX + 10
      pin.y = CY + 70
      pin.ang = 8 * DEG
    }
    if (name !== 'round' && name !== 'map' && name !== 'card' && name !== 'tri') hooks.onCount(made + 1, judge(dough.r).round)
    stroke = null
    frozen = true
    propsDirty = true
    rowDirty = true
    if (name === 'card') {
      const snap = snapshot()
      live.snap = () => snap
    }
    render(performance.now())
    requestAnimationFrame(() => requestAnimationFrame(() => hooks.onReady()))
  }

  if (import.meta.env.DEV)
    (window as unknown as { __roll: unknown }).__roll = {
      get: () => ({ t: dough.t, strokes, made, mode, pin: { ...pin }, round: judge(dough.r), stuck: !!stuck, sinceFlour, gift: !!gift }),
      rts: () => rts.splice(0),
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
    if (gift) hooks.onLine?.('roll_gift', { r: gift.round }, 5200)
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
      document.removeEventListener('visibilitychange', onVis)
    },
  }
}
