// Roll It Out's sound (spec section 6), all synthesised. The rolling is one continuous low-passed noise whose
// gain follows the pin's speed (at most 0.12); the rest are short one-shots through the shared AudioEngine.
import { audio } from './engine/AudioEngine'

const quiet = () => document.hidden
const jit = () => 0.96 + Math.random() * 0.08

let rollNode: { g: GainNode; f: BiquadFilterNode } | null = null

function rollChain() {
  const ctx = audio.ctx
  if (!ctx) return null
  if (rollNode) return rollNode
  const len = ctx.sampleRate * 2
  const buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const d = buf.getChannelData(0)
  // brown-ish noise: the low rumble of wood on a board
  let last = 0
  for (let i = 0; i < len; i++) {
    last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02
    d[i] = last * 3.5
  }
  const src = ctx.createBufferSource()
  src.buffer = buf
  src.loop = true
  const f = ctx.createBiquadFilter()
  f.type = 'lowpass'
  f.frequency.value = 220
  f.Q.value = 0.7
  const g = ctx.createGain()
  g.gain.value = 0
  src.connect(f).connect(g).connect(ctx.destination)
  src.start()
  rollNode = { g, f }
  return rollNode
}

export const sound = {
  unlock() {
    audio.unlock()
    rollChain()
  },
  /** the pin rolling: speed in px/s, on the dough or not */
  rolling(speed: number, onDough: boolean) {
    const n = rollChain()
    if (!n) return
    const t = audio.ctx!.currentTime
    const g = quiet() ? 0 : Math.min(0.12, speed / 900 * 0.12)
    n.g.gain.setTargetAtTime(g, t, 0.04)
    n.f.frequency.setTargetAtTime(onDough ? 150 : 220, t, 0.05)
  },
  /** the pin's end touching the board at the end of a stroke */
  strokeEnd() {
    if (quiet()) return
    audio.tone({ freq: 160 * jit(), type: 'sine', dur: 0.04, gain: 0.12, attack: 0.003 })
    audio.noise({ dur: 0.008, gain: 0.04, filter: 'highpass', freq: 2500, q: 0.7, attack: 0.001 })
  },
  /** first contact with a new lump: a breath */
  contact() {
    if (quiet()) return
    audio.noise({ dur: 0.06, gain: 0.05, filter: 'bandpass', freq: 500, q: 1.2, attack: 0.01 })
  },
  tear() {
    if (quiet()) return
    audio.noise({ dur: 0.07, gain: 0.12, filter: 'bandpass', freq: 1800, q: 1.6, attack: 0.002 })
  },
  land() {
    if (quiet()) return
    audio.noise({ dur: 0.05, gain: 0.08, filter: 'lowpass', freq: 600, q: 0.7, attack: 0.004 })
  },
  press() {
    if (quiet()) return
    audio.tone({ freq: 90, type: 'sine', dur: 0.08, gain: 0.28, attack: 0.004 })
    audio.noise({ dur: 0.04, gain: 0.06, filter: 'lowpass', freq: 300, q: 0.7, attack: 0.003 })
  },
  flour() {
    if (quiet()) return
    audio.noise({ dur: 0.18, gain: 0.05, filter: 'highpass', freq: 3000, q: 0.7, attack: 0.02 })
  },
  stick() {
    if (quiet()) return
    audio.tone({ freq: 1200, type: 'sine', dur: 0.01, gain: 0.07, attack: 0.001 })
    audio.tone({ freq: 1150, type: 'sine', dur: 0.01, gain: 0.06, attack: 0.001, delay: 0.06 })
  },
  /** the chopsticks rattling in the empty bowl: a two-note tick */
  chopsticks() {
    if (quiet()) return
    audio.tone({ freq: 2300 * jit(), type: 'triangle', dur: 0.02, gain: 0.08, attack: 0.001 })
    audio.tone({ freq: 1900 * jit(), type: 'triangle', dur: 0.02, gain: 0.07, attack: 0.001, delay: 0.07 })
  },
  /** a finger poking a lump */
  poke() {
    if (quiet()) return
    audio.tone({ freq: 140, freqEnd: 100, type: 'sine', dur: 0.05, gain: 0.14, attack: 0.004 })
  },
}
