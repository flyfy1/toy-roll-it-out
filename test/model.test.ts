// node --test test/  (Node 23+ strips the types). The stroke-pattern table of spec section 3 ("A stroke"),
// row by row: the class must match exactly; roundness, a_k and the longest radius within a loose band (the
// designer's throwaway script is gone, so the digits are reproduced, not copied). Also: constant volume,
// eleven 170 px strokes to 1 mm, and the ?o= outline round trip.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DONE_T, V, area, decodeOutline, encodeOutline, judge, newDough, roll, type Shape } from '../src/model.ts'

const D = Math.PI / 180
const U = -90 * D
const Dn = 90 * D
const L = 180 * D
const R = 0

type Row = { name: string; dir: (k: number) => number; len?: (k: number) => number; round: number; a: [number, number, number, number]; max: number; cls: Shape; strokes?: number }
// a: a_1..a_4 as in the spec where it gives them (a_1 is only given for the map rows; NaN = not checked)
const X = NaN
const ROWS: Row[] = [
  { name: 'up and down only', dir: (k) => (k % 2 ? Dn : U), round: 45, a: [X, 0.195, 0.01, 0.03], max: 61, cls: 'tongue', strokes: 11 },
  { name: 'up and down, two strokes sideways', dir: (k) => (k === 4 ? L : k === 5 ? R : k % 2 ? Dn : U), round: 64, a: [X, 0.109, 0.01, 0.03], max: 55, cls: 'insole', strokes: 11 },
  { name: 'up and down, every third stroke sideways', dir: (k) => (k % 3 === 2 ? (Math.floor(k / 3) % 2 ? R : L) : k % 3 === 1 ? Dn : U), round: 69, a: [X, 0.072, 0.0, 0.03], max: 52, cls: 'egg', strokes: 11 },
  { name: 'up, down, left, right in turn', dir: (k) => [U, Dn, L, R][k % 4], round: 81, a: [X, 0.025, 0.01, 0.034], max: 48, cls: 'square', strokes: 11 },
  { name: 'three directions 120 degrees apart', dir: (k) => U + k * 120 * D, round: 80, a: [X, 0.013, 0.042, 0.0], max: 48, cls: 'tri', strokes: 11 },
  { name: 'turning 45 degrees each stroke', dir: (k) => U + k * 45 * D, round: 85, a: [X, 0.02, 0.01, 0.0], max: 47, cls: 'round', strokes: 11 },
  { name: 'turning 67.5 degrees each stroke', dir: (k) => U + k * 67.5 * D, round: 91, a: [X, 0.008, 0.01, 0.0], max: 44, cls: 'round', strokes: 11 },
  { name: 'away from you only', dir: () => U, round: 33, a: [X, 0.191, 0.04, 0.03], max: 76, cls: 'tongue', strokes: 11 },
  { name: 'away and to the right only, in turn', dir: (k) => (k % 2 ? R : U), round: 54, a: [0.14, 0.003, 0.03, 0.03], max: 55, cls: 'map', strokes: 11 },
  { name: 'away, away-left, away-right in turn', dir: (k) => [U, -135 * D, -45 * D][k % 3], round: 49, a: [0.165, 0.095, 0.01, 0.01], max: 62, cls: 'map', strokes: 11 },
  { name: 'up, down, left, right, 220/60/200/90 px', dir: (k) => [U, Dn, L, R][k % 4], len: (k) => [220, 60, 200, 90][k % 4], round: 70, a: [0.068, 0.008, 0.01, 0.03], max: 50, cls: 'map' },
  { name: 'turning 45 degrees, 60 to 240 px', dir: (k) => U + k * 45 * D, len: (k) => [60, 240, 150, 90, 210, 120, 180][k % 7], round: 77, a: [0.041, 0.027, 0.01, 0.01], max: 49, cls: 'map' },
]

function seeded(seed: number) {
  let a = seed
  return () => ((a = (a * 16807) % 2147483647), a / 2147483647)
}

function run(row: Row, rnd?: () => number) {
  const d = newDough(rnd)
  let k = 0
  while (d.t > DONE_T && k < 60) roll(d, row.dir(k), row.len ? row.len(k) : 170), k++
  return { d, k, j: judge(d.r), max: Math.max(...d.r) }
}

for (const [label, rnd] of [['flat gain', undefined], ['seed 7', seeded(7)], ['seed 123', seeded(123)]] as const) {
  for (const row of ROWS) {
    test(`${label}: ${row.name} -> ${row.cls}`, () => {
      const { d, k, j, max } = run(row, rnd)
      assert.equal(j.cls, row.cls, `class (round ${j.round}, a ${j.a.map((x) => x.toFixed(3)).join(' ')})`)
      if (row.strokes) assert.equal(k, row.strokes, 'strokes to 1 mm')
      assert.ok(Math.abs(j.round - row.round) <= 7, `roundness ${j.round} vs ${row.round}`)
      assert.ok(Math.abs(max - row.max) <= 7, `longest radius ${max.toFixed(1)} vs ${row.max}`)
      j.a.forEach((v, i) => {
        if (!Number.isNaN(row.a[i])) assert.ok(Math.abs(v - row.a[i]) <= 0.025, `a_${i + 1} ${v.toFixed(3)} vs ${row.a[i]}`)
      })
      assert.ok(Math.abs(area(d.r) * d.t - V) / V < 1e-3, 'volume')
    })
  }
}

test('constant volume and 1 mm area', () => {
  const d = newDough()
  roll(d, U, 2000)
  assert.ok(Math.abs(area(d.r) * d.t - V) / V < 1e-3)
  assert.ok(Math.abs(V - 5655) < 1)
})

test('outline round trip', () => {
  const { d, j } = run(ROWS[9])
  const o = encodeOutline(d.r, j.round)
  assert.match(o, /^[4-9a-z]{16}\d{2}$/)
  const back = decodeOutline(o)!
  assert.equal(back.round, j.round)
  for (let i = 0; i < 64; i += 4) assert.ok(Math.abs(back.r[i] - d.r[i]) <= 1.2)
  assert.equal(decodeOutline('0123456789abcdef50'), null)
  assert.equal(decodeOutline('<script>'), null)
})
