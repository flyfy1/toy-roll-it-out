// The kitchen table on New Year's Eve, from straight above (spec section 4): the pastry board with its long
// grain and old knife marks, the flour layer on its own canvas, the sorghum-stalk tray, the enamel filling bowl
// with chopsticks, the flour mound with a finger dent, and the row of dough lumps. Baked once per resize.
import { BOWL, DESIGN_H, DESIGN_W, MOUND, PIN_LEN, TRAY, type View, clamp, makeCanvas, rng, smooth } from './geom'
import { type DoughDraw, drawDough, drawDoughShadow } from './dough'

/** The board's rectangle in design px. On a phone it fills the screen; on a desktop it sits on the table. */
export function boardRect(v: View) {
  if (!v.desktop) return { x0: -v.ox / v.s - 2, y0: -v.oy / v.s - 2, x1: (v.w - v.ox) / v.s + 2, y1: (v.h - v.oy) / v.s + 2 }
  return { x0: -22, y0: -8, x1: DESIGN_W + 22, y1: DESIGN_H + 8 }
}

function setT(c: CanvasRenderingContext2D, v: View) {
  const k = v.s * v.dpr
  c.setTransform(k, 0, 0, k, v.ox * v.dpr, v.oy * v.dpr)
}

/** Everything that never moves: table, board, tray, bowl, mound. */
export function bakeBackground(v: View): HTMLCanvasElement {
  const img = makeCanvas(v.w * v.dpr, v.h * v.dpr)
  const c = img.getContext('2d')!
  const R = v.s * v.dpr
  setT(c, v)
  const vx0 = -v.ox / v.s - 2
  const vy0 = -v.oy / v.s - 2
  const vx1 = (v.w - v.ox) / v.s + 2
  const vy1 = (v.h - v.oy) / v.s + 2
  const b = boardRect(v)
  if (v.desktop) {
    // the table: a red New Year oilcloth, a little worn
    c.fillStyle = '#7A1F1A'
    c.fillRect(vx0, vy0, vx1 - vx0, vy1 - vy0)
    const r = rng(5)
    for (let i = 0; i < 26; i++) {
      const x = vx0 + r() * (vx1 - vx0)
      const y = vy0 + r() * (vy1 - vy0)
      const rad = 40 + r() * 160
      const g = c.createRadialGradient(x, y, 0, x, y, rad)
      g.addColorStop(0, r() < 0.5 ? 'rgba(150,40,32,0.25)' : 'rgba(60,10,8,0.25)')
      g.addColorStop(1, 'rgba(0,0,0,0)')
      c.fillStyle = g
      c.fillRect(x - rad, y - rad, rad * 2, rad * 2)
    }
    // a faint printed lattice (回纹) in the cloth
    c.strokeStyle = 'rgba(230,170,90,0.07)'
    c.lineWidth = 1.2
    for (let x = Math.floor(vx0 / 46) * 46; x < vx1; x += 46)
      for (let y = Math.floor(vy0 / 46) * 46; y < vy1; y += 46) {
        c.strokeRect(x + 8, y + 8, 30, 30)
        c.strokeRect(x + 15, y + 15, 16, 16)
      }
    // warm lamp from the top left
    const lg = c.createRadialGradient(vx0 + (vx1 - vx0) * 0.3, vy0, 0, vx0 + (vx1 - vx0) * 0.3, vy0, (vx1 - vx0) * 0.8)
    lg.addColorStop(0, 'rgba(255,210,150,0.16)')
    lg.addColorStop(1, 'rgba(0,0,0,0.25)')
    c.fillStyle = lg
    c.fillRect(vx0, vy0, vx1 - vx0, vy1 - vy0)
    // the board's shadow and its edge
    c.save()
    c.shadowColor = 'rgba(30,6,4,0.55)'
    c.shadowBlur = 18 * R
    c.shadowOffsetX = 8 * R
    c.shadowOffsetY = 12 * R
    c.fillStyle = '#9C6E38'
    c.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0 + 5)
    c.restore()
  }
  c.save()
  c.beginPath()
  c.rect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0)
  c.clip()
  wood(c, b)
  c.restore()
  if (v.desktop) {
    // the board's front edge (end grain), seen a little because of the light
    c.fillStyle = 'rgba(110,70,30,0.9)'
    c.fillRect(b.x0, b.y1, b.x1 - b.x0, 5)
    c.fillStyle = 'rgba(255,230,180,0.35)'
    c.fillRect(b.x0, b.y0, b.x1 - b.x0, 1)
    c.fillRect(b.x0, b.y0, 1, b.y1 - b.y0)
  }
  c.save()
  c.beginPath()
  c.rect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0)
  c.clip()
  drawFlour(c, 4, 0.45)
  c.restore()
  tray(c, R)
  bowl(c, R)
  return img
}

function wood(c: CanvasRenderingContext2D, b: { x0: number; y0: number; x1: number; y1: number }) {
  const r = rng(11)
  const W = b.x1 - b.x0
  const Hh = b.y1 - b.y0
  c.fillStyle = '#C99A5B'
  c.fillRect(b.x0, b.y0, W, Hh)
  // broad growth bands running across
  let y = b.y0 - 20
  while (y < b.y1 + 20) {
    const h = 8 + r() * 34
    const g = c.createLinearGradient(0, y, 0, y + h)
    const dark = r() < 0.5
    const a = 0.04 + r() * 0.08
    g.addColorStop(0, 'rgba(0,0,0,0)')
    g.addColorStop(0.5, dark ? `rgba(150,96,40,${a})` : `rgba(232,196,140,${a})`)
    g.addColorStop(1, 'rgba(0,0,0,0)')
    c.fillStyle = g
    c.fillRect(b.x0, y, W, h)
    y += h * 0.7
  }
  // the fine grain: long, gently wandering lines
  const lines = Math.floor(Hh / 2.2)
  for (let i = 0; i < lines; i++) {
    const y0 = b.y0 + (i + r()) * (Hh / lines)
    const a1 = 0.6 + r() * 2.2
    const f1 = 0.004 + r() * 0.01
    const p1 = r() * 6.3
    const a2 = r() * 0.8
    const f2 = 0.02 + r() * 0.04
    const p2 = r() * 6.3
    const dark = r() < 0.72
    c.strokeStyle = dark ? `rgba(128,80,32,${0.05 + r() * 0.16})` : `rgba(240,210,160,${0.05 + r() * 0.12})`
    c.lineWidth = 0.4 + r() * r() * 1.6
    c.beginPath()
    const xs = b.x0 - 10
    // some lines fade in and out along the length
    const start = r() < 0.4 ? xs + r() * W * 0.6 : xs
    const end = r() < 0.4 ? start + 60 + r() * W : b.x1 + 10
    for (let x = start; x <= end; x += 8) {
      const yy = y0 + a1 * Math.sin(x * f1 + p1) + a2 * Math.sin(x * f2 + p2)
      if (x === start) c.moveTo(x, yy)
      else c.lineTo(x, yy)
    }
    c.stroke()
  }
  // a cathedral figure or two (the arcs of the grain round a knot), faint
  for (let k = 0; k < 2; k++) {
    const cx = b.x0 + W * (0.25 + 0.5 * r())
    const cy = b.y0 + Hh * (k ? 0.82 : 0.2)
    for (let j = 0; j < 7; j++) {
      c.strokeStyle = `rgba(130,82,34,${0.06 + 0.04 * r()})`
      c.lineWidth = 0.8
      c.beginPath()
      c.ellipse(cx, cy, 30 + j * 13, 4 + j * 2.6, 0, Math.PI * 0.98, Math.PI * 2.02)
      c.stroke()
    }
  }
  // the seam between the two planks
  for (const sy of [b.y0 + Hh * 0.255, b.y0 + Hh * 0.74]) {
    c.fillStyle = 'rgba(96,58,22,0.28)'
    c.fillRect(b.x0, sy, W, 0.9)
    c.fillStyle = 'rgba(255,236,200,0.18)'
    c.fillRect(b.x0, sy + 1, W, 0.8)
  }
  // old knife marks, mostly short, at odd angles
  for (let i = 0; i < 26; i++) {
    const x = b.x0 + r() * W
    const yy = b.y0 + r() * Hh
    const a = (r() - 0.5) * 1.4 + (r() < 0.5 ? 0 : Math.PI / 2)
    const len = 6 + r() * r() * 34
    const dx = Math.cos(a) * len
    const dy = Math.sin(a) * len
    c.strokeStyle = `rgba(110,66,24,${0.12 + r() * 0.16})`
    c.lineWidth = 0.6
    c.beginPath()
    c.moveTo(x, yy)
    c.lineTo(x + dx, yy + dy)
    c.stroke()
    c.strokeStyle = `rgba(250,226,186,${0.1 + r() * 0.12})`
    c.beginPath()
    c.moveTo(x + 0.7, yy + 0.7)
    c.lineTo(x + dx + 0.7, yy + dy + 0.7)
    c.stroke()
  }
  // worn smooth in the middle where the rolling happens; light from the top left; a little darker at the far corners
  const mid = c.createRadialGradient(195, 440, 10, 195, 440, 230)
  mid.addColorStop(0, 'rgba(236,206,150,0.16)')
  mid.addColorStop(1, 'rgba(236,206,150,0)')
  c.fillStyle = mid
  c.fillRect(b.x0, b.y0, W, Hh)
  const lt = c.createRadialGradient(b.x0 + 40, b.y0 + 60, 20, b.x0 + 40, b.y0 + 60, Math.hypot(W, Hh))
  lt.addColorStop(0, 'rgba(255,236,196,0.2)')
  lt.addColorStop(0.5, 'rgba(255,236,196,0)')
  lt.addColorStop(1, 'rgba(70,36,8,0.28)')
  c.fillStyle = lt
  c.fillRect(b.x0, b.y0, W, Hh)
}

/** The tray (盖帘): sorghum stalks side by side, a second layer across under them, sewn, a bound rim. */
function tray(c: CanvasRenderingContext2D, R: number) {
  const { x, y, r } = TRAY
  const rr = rng(17)
  c.save()
  c.shadowColor = 'rgba(60,30,8,0.45)'
  c.shadowBlur = 10 * R
  c.shadowOffsetX = 5 * R
  c.shadowOffsetY = 7 * R
  c.fillStyle = '#D8BB78'
  c.beginPath()
  c.arc(x, y, r, 0, Math.PI * 2)
  c.fill()
  c.restore()
  c.save()
  c.beginPath()
  c.arc(x, y, r - 7, 0, Math.PI * 2)
  c.clip()
  // stalks, running top to bottom, each a pale straw cylinder with nodes
  const w = 7.2
  for (let sx = x - r; sx < x + r; sx += w) {
    const tone = 0.9 + rr() * 0.16
    const g = c.createLinearGradient(sx, 0, sx + w, 0)
    g.addColorStop(0, `rgb(${(196 * tone) | 0},${(160 * tone) | 0},${(92 * tone) | 0})`)
    g.addColorStop(0.35, `rgb(${Math.min(255, 246 * tone) | 0},${Math.min(255, 222 * tone) | 0},${(150 * tone) | 0})`)
    g.addColorStop(1, `rgb(${(170 * tone) | 0},${(132 * tone) | 0},${(70 * tone) | 0})`)
    c.fillStyle = g
    c.fillRect(sx, y - r, w - 0.4, 2 * r)
    // nodes
    let ny = y - r + rr() * 50
    while (ny < y + r) {
      c.fillStyle = 'rgba(140,100,40,0.45)'
      c.fillRect(sx + 0.3, ny, w - 1, 1.6)
      c.fillStyle = 'rgba(255,240,200,0.4)'
      c.fillRect(sx + 0.3, ny + 1.6, w - 1, 0.8)
      ny += 40 + rr() * 40
    }
  }
  // the stitching: rows of thread across the stalks
  for (let k = -3; k <= 3; k++) {
    const sy = y + k * 46
    for (let sx = x - r; sx < x + r; sx += w * 2) {
      c.strokeStyle = 'rgba(120,96,60,0.6)'
      c.lineWidth = 1.1
      c.beginPath()
      c.moveTo(sx + 1, sy - 1.2)
      c.lineTo(sx + w * 2 - 1, sy + 1.2)
      c.stroke()
    }
  }
  // a faint dusting of flour on the tray
  for (let i = 0; i < 260; i++) {
    const a = rr() * Math.PI * 2
    const d = Math.sqrt(rr()) * r
    c.fillStyle = `rgba(255,255,250,${0.15 + rr() * 0.4})`
    c.fillRect(x + Math.cos(a) * d, y + Math.sin(a) * d, 0.8 + rr(), 0.8 + rr())
  }
  c.restore()
  // the bound rim
  c.lineWidth = 9
  const rg = c.createRadialGradient(x, y, r - 9, x, y, r)
  rg.addColorStop(0, '#A9823F')
  rg.addColorStop(0.5, '#E2C482')
  rg.addColorStop(1, '#9A7434')
  c.strokeStyle = rg
  c.beginPath()
  c.arc(x, y, r - 4.5, 0, Math.PI * 2)
  c.stroke()
  // binding wraps on the rim
  for (let a = 0; a < Math.PI * 2; a += 0.07) {
    c.strokeStyle = 'rgba(110,80,36,0.55)'
    c.lineWidth = 0.9
    c.beginPath()
    c.moveTo(x + Math.cos(a) * (r - 9), y + Math.sin(a) * (r - 9))
    c.lineTo(x + Math.cos(a + 0.03) * r, y + Math.sin(a + 0.03) * r)
    c.stroke()
  }
}

/** The enamel bowl from above: white enamel, a blue rim, a red 奖 on its wall, a smear of filling, chopsticks. */
function bowl(c: CanvasRenderingContext2D, R: number) {
  const { x, y, r } = BOWL
  c.save()
  c.shadowColor = 'rgba(60,30,8,0.42)'
  c.shadowBlur = 9 * R
  c.shadowOffsetX = 5 * R
  c.shadowOffsetY = 7 * R
  c.fillStyle = '#F4F1EA'
  c.beginPath()
  c.arc(x, y, r, 0, Math.PI * 2)
  c.fill()
  c.restore()
  // the rim: rolled enamel lip with a blue edge
  c.lineWidth = 3.2
  c.strokeStyle = '#2C4F8C'
  c.beginPath()
  c.arc(x, y, r - 1.6, 0, Math.PI * 2)
  c.stroke()
  // the inside: concave, so the wall near the light is in shade and the far wall is lit
  const g = c.createRadialGradient(x + r * 0.22, y + r * 0.26, r * 0.1, x, y, r - 3)
  g.addColorStop(0, '#FBFAF6')
  g.addColorStop(0.55, '#F1EEE6')
  g.addColorStop(0.85, '#DAD5CA')
  g.addColorStop(1, '#C8C2B4')
  c.fillStyle = g
  c.beginPath()
  c.arc(x, y, r - 3.2, 0, Math.PI * 2)
  c.fill()
  // shade on the inner wall at the top left
  c.save()
  c.beginPath()
  c.arc(x, y, r - 3.2, 0, Math.PI * 2)
  c.clip()
  const sh = c.createLinearGradient(x - r, y - r, x + r * 0.2, y + r * 0.2)
  sh.addColorStop(0, 'rgba(90,80,64,0.32)')
  sh.addColorStop(0.45, 'rgba(90,80,64,0)')
  c.fillStyle = sh
  c.fillRect(x - r, y - r, 2 * r, 2 * r)
  // the bottom ring
  c.strokeStyle = 'rgba(150,140,124,0.35)'
  c.lineWidth = 1
  c.beginPath()
  c.arc(x + 2, y + 2, r * 0.48, 0, Math.PI * 2)
  c.stroke()
  // red 奖 on the wall (a factory prize bowl), foreshortened
  c.save()
  c.translate(x + r * 0.5, y - r * 0.5)
  c.rotate(0.62)
  c.scale(1, 0.72)
  c.fillStyle = 'rgba(196,36,30,0.82)'
  c.font = '700 15px "PingFang SC","Noto Sans SC","Microsoft YaHei",sans-serif'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillText('奖', 0, 0)
  c.restore()
  // the smear: what is left of the filling (pork and chive), wiped with a spoon
  const rr = rng(41)
  c.save()
  c.translate(x - 4, y + 6)
  c.rotate(-0.5)
  for (let i = 0; i < 40; i++) {
    const u = (rr() - 0.5) * 34
    const v = (rr() - 0.5) * 9 * (1 - Math.abs(u) / 20)
    const rad = 1 + rr() * 3.2
    c.fillStyle = rr() < 0.25 ? `rgba(64,104,40,${0.35 + rr() * 0.3})` : `rgba(150,96,72,${0.18 + rr() * 0.25})`
    c.beginPath()
    c.ellipse(u, v, rad * 1.6, rad, 0, 0, Math.PI * 2)
    c.fill()
  }
  c.restore()
  c.restore()
  // gloss on the rim
  c.strokeStyle = 'rgba(255,255,255,0.7)'
  c.lineWidth = 1.2
  c.beginPath()
  c.arc(x, y, r - 1, Math.PI * 1.05, Math.PI * 1.55)
  c.stroke()
}

/** The chopsticks across the bowl, drawn live so a tap can rattle them (`jig` 0..1, decaying). */
export function drawChopsticks(c: CanvasRenderingContext2D, R: number, jig = 0, t = 0) {
  const { x, y, r } = BOWL
  let k = 0
  for (const [dx, dy, a] of [
    [0, -6, 0.42],
    [3, 5, 0.36],
  ] as const) {
    const w = jig * Math.sin(t * 0.09 + k * 2.1)
    k++
    c.save()
    c.translate(x + dx + w * 1.5, y + dy - w)
    c.rotate(a + w * 0.05)
    c.save()
    c.shadowColor = 'rgba(40,20,6,0.4)'
    c.shadowBlur = 3 * R
    c.shadowOffsetX = 3 * R
    c.shadowOffsetY = 4 * R
    const len = r * 2.5
    const cg = c.createLinearGradient(0, -2.6, 0, 2.6)
    cg.addColorStop(0, '#6E3A1C')
    cg.addColorStop(0.35, '#B4743E')
    cg.addColorStop(1, '#5A2C14')
    c.fillStyle = cg
    c.beginPath()
    c.moveTo(-len * 0.45, -2.8)
    c.lineTo(len * 0.55, -1.6)
    c.lineTo(len * 0.55, 1.6)
    c.lineTo(-len * 0.45, 2.8)
    c.closePath()
    c.fill()
    c.restore()
    c.restore()
  }
}

// ---------------- the flour layer ----------------

/** A fresh flour layer: uneven white at 0.25 to 0.5 alpha, thicker near the mound. */
export function bakeFlour(v: View, seed = 3): HTMLCanvasElement {
  const img = makeCanvas(v.w * v.dpr, v.h * v.dpr)
  const c = img.getContext('2d')!
  setT(c, v)
  const b = boardRect(v)
  c.beginPath()
  c.rect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0)
  c.clip()
  drawFlour(c, seed, 0.62)
  return img
}

/** The flour itself (`gain` scales its alpha): part is baked under the wipeable layer so the pin never scrubs the board bare. */
function drawFlour(c: CanvasRenderingContext2D, seed: number, gain: number) {
  const r = rng(seed)
  const blot = (x: number, y: number, rad: number, a0: number) => {
    const a = a0 * gain
    const g = c.createRadialGradient(x, y, 0, x, y, rad)
    g.addColorStop(0, `rgba(255,255,252,${a})`)
    g.addColorStop(0.6, `rgba(255,255,252,${a * 0.45})`)
    g.addColorStop(1, 'rgba(255,255,252,0)')
    c.fillStyle = g
    c.fillRect(x - rad, y - rad, rad * 2, rad * 2)
  }
  // the working area: a wide, uneven haze where flour was thrown before
  blot(195, 450, 230, 0.3)
  for (let i = 0; i < 70; i++) {
    const a = r() * Math.PI * 2
    const d = Math.sqrt(r()) * 210
    blot(195 + Math.cos(a) * d, 450 + Math.sin(a) * d * 1.2, 18 + r() * 60, 0.08 + r() * 0.16)
  }
  // thicker round the mound, and a drift toward the middle
  blot(MOUND.x + 6, MOUND.y - 4, 120, 0.32)
  for (let i = 0; i < 30; i++) {
    const a = r() * Math.PI * 2
    const d = Math.sqrt(r()) * 110
    blot(MOUND.x + Math.cos(a) * d, MOUND.y + Math.sin(a) * d * 0.8, 10 + r() * 30, 0.1 + r() * 0.2)
  }
  // the grains, densest where the haze is
  const n = 5200
  for (let i = 0; i < n; i++) {
    let x: number
    let y: number
    if (r() < 0.62) {
      const a = r() * Math.PI * 2
      const d = Math.sqrt(r()) * 220
      x = 195 + Math.cos(a) * d
      y = 450 + Math.sin(a) * d * 1.25
    } else if (r() < 0.6) {
      const a = r() * Math.PI * 2
      const d = r() * 115
      x = MOUND.x + Math.cos(a) * d
      y = MOUND.y + Math.sin(a) * d * 0.8
    } else {
      x = -20 + r() * (DESIGN_W + 40)
      y = r() * DESIGN_H
    }
    const s = 0.35 + r() * r() * 1.4
    c.fillStyle = `rgba(255,255,253,${(0.25 + r() * 0.55) * Math.min(1, gain * 1.4)})`
    c.fillRect(x, y, s, s)
  }
}

/** A strip of uneven contact along the pin's length (alpha varies along x): the pin wipes the flour in streaks. */
export function makeWipeStrip(): HTMLCanvasElement {
  const W = 600
  const cv = makeCanvas(W, 2)
  const c = cv.getContext('2d')!
  const r = rng(9)
  for (let x = 0; x < W; x++) {
    // a few broad cleaner lanes plus fine streaks
    const lane = 0.5 + 0.5 * Math.sin(x * 0.045 + 1.3) * Math.sin(x * 0.013 + 0.4)
    // the pin's rounded, tapered ends press lighter: the wipe fades out over the last tenth at each end
    const end = smooth(0, 0.11, Math.min(x, W - 1 - x) / W)
    const a = clamp(0.08 + 0.92 * smooth(0.45, 0.7, lane) + (r() - 0.5) * 0.25, 0, 1) * end
    c.fillStyle = `rgba(0,0,0,${a})`
    c.fillRect(x, 0, 1, 2)
  }
  return cv
}

/** Wipe the flour where the pin swept from (x0, y0) to (x1, y1) with its axis at `ang`. */
export function wipeFlour(fl: HTMLCanvasElement, v: View, strip: HTMLCanvasElement, x0: number, y0: number, x1: number, y1: number, ang: number, amount: number) {
  const c = fl.getContext('2d')!
  setT(c, v)
  const dx = x1 - x0
  const dy = y1 - y0
  const ex = -Math.sin(ang)
  const ey = Math.cos(ang)
  const along = dx * ex + dy * ey
  c.save()
  c.globalCompositeOperation = 'destination-out'
  c.globalAlpha = clamp(amount, 0, 1)
  c.translate(x0, y0)
  c.rotate(ang)
  // stretched over the distance moved (each spot is wiped once per pass)
  const top = Math.min(0, along) - 0.5
  const h = Math.abs(along) + 1
  c.drawImage(strip, -PIN_LEN / 2, top, PIN_LEN, h)
  c.restore()
}

/** The lifted wrapper leaves a slightly cleaner patch. */
export function cleanPatch(fl: HTMLCanvasElement, v: View, p: Path2D, a = 0.3) {
  const c = fl.getContext('2d')!
  setT(c, v)
  c.save()
  c.globalCompositeOperation = 'destination-out'
  c.globalAlpha = a
  c.fillStyle = '#000'
  c.fill(p)
  c.restore()
}

/** Settled specks from a pinch of flour, baked into the layer. */
export function bakeSpecks(fl: HTMLCanvasElement, v: View, pts: { x: number; y: number; s: number; a: number }[]) {
  const c = fl.getContext('2d')!
  setT(c, v)
  for (const p of pts) {
    c.fillStyle = `rgba(255,255,253,${p.a})`
    c.beginPath()
    c.arc(p.x, p.y, p.s, 0, Math.PI * 2)
    c.fill()
  }
}

// ---------------- the mound and the lumps (drawn live) ----------------

/** The flour mound with a finger dent. `poke` 0..1 deepens the dent briefly after a tap. */
export function drawMound(c: CanvasRenderingContext2D, R: number, poke = 0) {
  const { x, y, r } = MOUND
  const rr = rng(29)
  c.save()
  c.shadowColor = 'rgba(80,50,20,0.28)'
  c.shadowBlur = 8 * R
  c.shadowOffsetX = 4 * R
  c.shadowOffsetY = 5 * R
  const g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.08, x, y, r)
  g.addColorStop(0, '#FFFFFF')
  g.addColorStop(0.5, '#F7F5EF')
  g.addColorStop(0.85, '#E4DED2')
  g.addColorStop(1, 'rgba(228,222,210,0.0)')
  c.fillStyle = g
  c.beginPath()
  // an uneven heap
  const n = 28
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2
    const m = r * (0.92 + 0.08 * Math.sin(a * 3 + 1) + 0.04 * Math.sin(a * 7))
    const px = x + Math.cos(a) * m
    const py = y + Math.sin(a) * m * 0.9
    if (i === 0) c.moveTo(px, py)
    else c.lineTo(px, py)
  }
  c.fill()
  c.restore()
  // powdery fringe and grains
  for (let i = 0; i < 160; i++) {
    const a = rr() * Math.PI * 2
    const d = r * (0.6 + rr() * 0.55)
    c.fillStyle = `rgba(255,255,255,${0.3 + rr() * 0.5})`
    c.fillRect(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.9, 0.8 + rr() * 1.2, 0.8 + rr() * 1.2)
  }
  // shading on the heap's slopes
  const sh = c.createLinearGradient(x - r, y - r, x + r, y + r)
  sh.addColorStop(0, 'rgba(255,255,255,0)')
  sh.addColorStop(0.6, 'rgba(200,190,170,0)')
  sh.addColorStop(1, 'rgba(170,156,130,0.35)')
  c.fillStyle = sh
  c.beginPath()
  c.ellipse(x, y, r * 0.95, r * 0.86, 0, 0, Math.PI * 2)
  c.fill()
  // the finger dent: concave, so dark on the lit (top-left) inner wall and bright on the far one
  const dx = x + 6
  const dy = y - 4
  const dr = 9 + 2 * poke
  const dg = c.createRadialGradient(dx + dr * 0.35, dy + dr * 0.35, 0, dx, dy, dr)
  dg.addColorStop(0, 'rgba(255,255,255,0.55)')
  dg.addColorStop(0.55, 'rgba(250,248,242,0.3)')
  dg.addColorStop(1, 'rgba(236,230,218,0)')
  const sg = c.createRadialGradient(dx - 2.5, dy - 2.5, 0, dx - 1, dy - 1, dr)
  sg.addColorStop(0, 'rgba(170,154,128,0.42)')
  sg.addColorStop(0.7, 'rgba(170,154,128,0.18)')
  sg.addColorStop(1, 'rgba(170,154,128,0)')
  c.fillStyle = sg
  c.beginPath()
  c.ellipse(dx - 1, dy - 1, dr, dr * 0.9, 0, 0, Math.PI * 2)
  c.fill()
  c.fillStyle = dg
  c.beginPath()
  c.ellipse(dx + 2.5, dy + 2.5, dr * 0.7, dr * 0.62, 0, 0, Math.PI * 2)
  c.fill()
}

const LUMP_R: number[][] = (() => {
  const r = rng(51)
  return Array.from({ length: 6 }, () => {
    const p1 = r() * 6.3
    const p2 = r() * 6.3
    return Array.from({ length: 24 }, (_, i) => {
      const a = (i / 24) * Math.PI * 2
      // a piece cut off a log: a rounded oblong, a little irregular
      return 9.4 * (1 + 0.1 * Math.cos(2 * a) + 0.04 * Math.sin(3 * a + p1) + 0.03 * Math.sin(5 * a + p2))
    })
  })
})()

/** A waiting lump (剂子), cut face up. `dent` 0..1 is a finger poke filling back in. */
export function lumpDraw(i: number, x: number, y: number, rot: number): DoughDraw {
  return { r: LUMP_R[i % LUMP_R.length], t: 6.5, x, y, rot }
}

export function drawLump(c: CanvasRenderingContext2D, R: number, i: number, x: number, y: number, rot: number, dent = 0) {
  const d = lumpDraw(i, x, y, rot)
  drawDoughShadow(c, d, R)
  drawDough(c, d, R)
  // the cut face: flatter, smoother, a touch more yellow, with a crisp lit edge on the far side
  c.save()
  c.translate(x, y)
  c.rotate(rot)
  const fx = 1.5
  const fy = -1
  const g = c.createRadialGradient(fx - 4, fy - 4, 1, fx, fy, 16)
  g.addColorStop(0, 'rgba(250,242,222,0.95)')
  g.addColorStop(1, 'rgba(236,222,190,0.9)')
  c.fillStyle = g
  c.beginPath()
  c.ellipse(fx, fy, 15.5, 12.5, 0, 0, Math.PI * 2)
  c.fill()
  c.strokeStyle = 'rgba(200,178,136,0.7)'
  c.lineWidth = 1
  c.beginPath()
  c.ellipse(fx, fy, 15.5, 12.5, 0, Math.PI * 0.05, Math.PI * 0.95)
  c.stroke()
  c.strokeStyle = 'rgba(255,255,250,0.9)'
  c.beginPath()
  c.ellipse(fx, fy, 15.5, 12.5, 0, Math.PI * 1.05, Math.PI * 1.95)
  c.stroke()
  // the knife's drag lines across the cut face
  c.strokeStyle = 'rgba(206,188,150,0.4)'
  c.lineWidth = 0.6
  for (let k = -1; k <= 1; k += 2) {
    c.beginPath()
    c.moveTo(fx - 12, fy + k * 4 + 1)
    c.lineTo(fx + 12, fy + k * 4 - 1)
    c.stroke()
  }
  if (dent > 0.01) {
    const dg = c.createRadialGradient(fx + 2, fy + 2, 0, fx, fy, 7)
    dg.addColorStop(0, `rgba(196,174,130,${0.55 * dent})`)
    dg.addColorStop(1, 'rgba(196,174,130,0)')
    c.fillStyle = dg
    c.beginPath()
    c.arc(fx, fy, 7, 0, Math.PI * 2)
    c.fill()
  }
  c.restore()
}
