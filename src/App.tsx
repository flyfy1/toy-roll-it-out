// Roll It Out / 擀皮儿 (roll.integ.life): a floured board, a lump of dough and a rolling pin. Drag to roll;
// the direction of each stroke decides the wrapper's shape, and Mum names it.
import { useEffect, useRef, useState } from 'react'
import { MoreMenu } from './components/MoreMenu'
import { Hint } from './components/Hint'
import { applyMeta, t, tx } from './i18n'
import { startAnalytics, track } from './analytics'
import { live, trackLanding } from './share'
import { startGame } from './game'

const Q = new URLSearchParams(location.search)
const SHOT = Q.get('shot')
const OG = SHOT === 'og'

type Line = { text: string; id: number; ms: number }

/** light-board pills (roll is in the shared MoreMenu's LIGHT_TOYS) */
const PILL = 'inline-flex min-h-[40px] items-center rounded-full border border-[#4A3A2C]/12 bg-[#FFF9F0]/80 px-[14px] text-[15px] font-medium leading-none text-[#3A2A18]/90 shadow-[inset_0_1px_0_rgba(255,255,255,.7),0_4px_14px_rgba(74,58,44,.14)] backdrop-blur-md'

/** CSS px from the top for the hint: its default place (80 px from the bottom) is across the heap of flour; it goes
 *  right under the resting rolling pin, so a three-line hint still ends about where the flour starts */
const hintTopFor = (): number => {
  // the same fit as game.ts: design px (390 x 844) to CSS px; the pin rests at design y 596 and is 15 thick each way
  const W = window.innerWidth
  const H = window.innerHeight
  const s = W > H * 1.1 ? Math.min(H / 884, W / 590) : Math.min(W / 390, H / 844)
  return Math.round((H - 844 * s) / 2 + 622 * s)
}

export default function App() {
  const ref = useRef<HTMLCanvasElement>(null)
  const [cnt, setCnt] = useState({ n: 1, r: 100 })
  const [touched, setTouched] = useState(false)
  const [hintTop, setHintTop] = useState(hintTopFor)
  useEffect(() => {
    const on = () => setHintTop(hintTopFor())
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  const [line, setLine] = useState<Line | null>(null)
  const [card, setCard] = useState<string | null>(null)
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => {
    applyMeta('roll')
    if (!SHOT) {
      startAnalytics('roll')
      trackLanding()
    }
    const g = startGame(ref.current!, {
      onCount: (n, r) => setCnt({ n, r }),
      onReady: () => {
        if (SHOT === 'card') {
          void import('./card').then(async (m) => {
            const cd = await m.makeCard('roll', { snap: live.snap?.() ?? null, data: live.data?.() ?? { n: 1, r: 80, sh: 5, st: 12 } })
            setCard(cd.url)
            document.body.dataset.ready = '1'
          })
          return
        }
        document.body.dataset.ready = '1'
      },
      onFirst() {
        setTouched(true)
        track('play_start')
      },
      onLine(key, vars, ms) {
        if (!key) return setLine(null)
        const text = key.startsWith('roll_c_') ? tx('roll_mum', { line: tx(key, vars) }) : tx(key, vars)
        setLine({ text, id: performance.now(), ms })
        window.clearTimeout(timer.current)
        timer.current = window.setTimeout(() => setLine(null), ms)
      },
    })
    return () => g.dispose()
  }, [])

  return (
    <>
      <canvas ref={ref} />
      {OG && (
        <div className="pointer-events-none fixed inset-y-0 left-0 flex w-[42%] flex-col justify-center gap-3 pl-[5%] text-[#2E2418]">
          <div className="text-[68px] font-extrabold leading-none tracking-tight">{t('name_roll')}</div>
          <div className="max-w-[17ch] text-[26px] leading-snug text-[#2E2418]/80">{t('hint_roll')}</div>
          <div className="mt-2 font-mono text-[18px] text-[#8A2A1A]">roll.integ.life</div>
        </div>
      )}
      {card && <img src={card} alt="" className="fixed inset-0 z-30 m-auto max-h-full max-w-full bg-[#C99A5B] object-contain" />}
      {!OG && (
        <div className="pointer-events-none fixed inset-x-0 top-3 z-10 flex justify-center select-none">
          <span className={`${PILL} tabular-nums`}>{t('roll_count', { n: cnt.n, r: cnt.r })}</span>
        </div>
      )}
      {line && !OG && (
        <div key={line.id} style={{ animationDuration: `${line.ms}ms` }} className={`${SHOT ? '' : 'roll-line'} pointer-events-none fixed inset-x-0 top-[4.25rem] z-10 flex justify-center px-6 select-none`}>
          <span className="max-w-[340px] rounded-2xl bg-[#FFFDF6]/94 px-3.5 py-1.5 text-center text-[16px] font-medium tracking-wide text-[#2E2418] shadow-[0_4px_14px_rgba(46,36,24,.18)]">{line.text}</span>
        </div>
      )}
      {!SHOT && <Hint text={t('hint_roll')} hidden={touched} light top={hintTop} />}
      {!(SHOT && (Q.has('bare') || OG || SHOT === 'card')) && <MoreMenu current="roll" />}
    </>
  )
}
