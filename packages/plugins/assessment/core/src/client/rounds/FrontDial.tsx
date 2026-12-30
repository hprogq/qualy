import { useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useArrives } from '@qualy/ui/outline'
import { useCarried } from '@qualy/ui/use-carried'
import { useComing } from '@qualy/ui/use-coming'
import { useEnters } from '@qualy/ui/use-enters'
import { useWhen } from '@qualy/web-runtime/when'
import { BatchLocalTime } from '../batch/BatchZone.tsx'
import { LeftRing } from '../times/marks.tsx'
import { ringOf, standsAlready } from '../times/running-down.ts'
import type { Stand } from '../times/stand.ts'
import { dialSays } from './dial-says.ts'
import { drawn } from './front.styles.ts'
import { Ripples } from './Ripples.tsx'
import type { Round } from './round.ts'
import { rounds as at } from './rounds.stylex.ts'

// The ring in the middle of the page: what is left of the stage in hand, and
// what there is to say while none is. The same pieces as every ring of a
// round, and in its middle the one figure of the page.

const styles = stylex.create({
  dial: { position: 'relative', display: 'grid', flexShrink: 0, placeItems: 'center' },
  // the ring and what it says are one thing, and go from page to page as one
  whole: { position: 'relative', display: 'grid', placeItems: 'center' },
  // over the ring and not in it, whose pieces say nothing to whoever hears the page
  middle: {
    position: 'absolute',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    textAlign: 'center',
  },
  above: {
    display: 'flex',
    justifyContent: 'center',
    maxWidth: { default: 184, [at.mid]: 156, [at.low]: 132 },
    fontSize: { default: 15.5, [at.mid]: 14, [at.low]: 13.5 },
    lineHeight: { default: '24px', [at.mid]: '22px', [at.low]: '20px' },
    fontWeight: 500,
    whiteSpace: 'pre',
  },
  aboveHand: { maxWidth: 132, fontSize: 13.5, lineHeight: '20px' },
  // the name of a stage gives way, and what is said of it does not
  stage: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' },
  said: { flexShrink: 0 },
  figure: {
    display: 'flex',
    alignItems: 'baseline',
    justifyContent: 'center',
    gap: 6,
    marginBlockStart: 1,
    lineHeight: { default: '68px', [at.mid]: '58px', [at.low]: '50px' },
    fontWeight: 600,
    letterSpacing: '-0.045em',
  },
  figureHand: { gap: 4, lineHeight: '50px' },
  value: { fontSize: { default: 66, [at.mid]: 56, [at.low]: 48 } },
  valueHand: { fontSize: 48 },
  // minutes and seconds are more characters than a figure is
  clock: {
    fontSize: { default: 54, [at.mid]: 46, [at.low]: 40 },
    fontVariantNumeric: 'tabular-nums',
  },
  clockHand: { fontSize: 40 },
  // its line is no taller than it is, or the two on one base line would be more than a line
  unit: {
    fontSize: { default: 20, [at.mid]: 18, [at.low]: 16 },
    lineHeight: 1,
    letterSpacing: 0,
  },
  unitHand: { fontSize: 16 },
  below: {
    marginBlockStart: { default: 5, [at.low]: 3 },
    fontSize: { default: 14, [at.mid]: 13, [at.low]: 12.5 },
    lineHeight: { default: '22px', [at.mid]: '20px', [at.low]: '19px' },
    color: tokens.mutedForeground,
  },
  belowHand: { marginBlockStart: 3, fontSize: 12.5, lineHeight: '19px' },
  word: {
    fontSize: { default: 28, [at.mid]: 25, [at.low]: 22 },
    lineHeight: { default: '42px', [at.mid]: '38px', [at.low]: '32px' },
    fontWeight: 600,
    letterSpacing: '-0.02em',
  },
  wordHand: { fontSize: 22, lineHeight: '32px' },
  tick: {
    width: { default: 46, [at.mid]: 40, [at.low]: 34 },
    height: { default: 46, [at.mid]: 40, [at.low]: 34 },
    marginBlock: '2px 8px',
    fill: 'none',
    stroke: marks.settled,
  },
  tickHand: { width: 34, height: 34, marginBlock: '0 5px' },
})

/** how long a ring that comes from another page is over the edge of the sheet */
const CARRIED_MS = 300

export function FrontDial({
  round,
  stand,
  hand = false,
}: {
  round: Round
  stand: Stand
  /** as it is drawn on a phone */
  hand?: boolean
}) {
  const when = useWhen(round.timezone)
  const { above, figure, word, below, at: moment } = dialSays(round, stand, when)
  const enters = useEnters()
  // the ring of the outline stood there, faint, and this one fills it
  const arrives = useArrives()
  const coming = useComing()
  const whole = useRef<HTMLDivElement>(null)
  /** how long it is on its way before anything goes out from it */
  const waits = useRef(0)
  const last = useRef<Animation>(undefined)
  // Whoever comes out of this round has its ring with them. It has run down long
  // since, and what goes out from it waits until it is there. It comes over the
  // edge of the sheet, and is not cut off by it.
  useCarried(ringOf(round.id), whole, {
    onCarried: (moves) => {
      last.current = moves
      waits.current = CARRIED_MS
      standsAlready(whole.current)
      const sheet = whole.current?.closest<HTMLElement>('[data-slot="front-sheet"]')
      const circles =
        whole.current?.parentElement?.querySelector<SVGElement>('[data-slot="ripples"]')
      if (sheet == null || circles == null) return
      // the circles are the only thing on the sheet that would be seen beyond it
      sheet.style.overflow = 'visible'
      circles.style.visibility = 'hidden'
      const over = () => {
        if (last.current !== moves) return
        sheet.style.removeProperty('overflow')
        circles.style.removeProperty('visibility')
      }
      // over the sheet long before it lies still
      setTimeout(over, CARRIED_MS)
      moves.finished.then(over, over)
    },
  })
  return (
    <div data-testid="front-dial" {...stylex.props(styles.dial)}>
      <Ripples hand={hand} waits={() => waits.current} />
      <div ref={whole} {...stylex.props(styles.whole)}>
        <LeftRing
          size={288}
          weight={34}
          pieces={60}
          full={round.status === 'active' ? stand.full : null}
          due={stand.loud !== 'open'}
          still={round.status === 'archived' ? 'over' : stand.stage === null ? 'spent' : 'running'}
          comes={enters && (arrives ? 'faint' : 'full')}
          drawn={[drawn.ring, hand && drawn.hand]}
        />
        <div {...stylex.props(styles.middle, coming(0))}>
          {round.status === 'archived' && (
            <svg
              aria-hidden
              viewBox="0 0 24 24"
              strokeWidth={2.4}
              strokeLinecap="round"
              strokeLinejoin="round"
              {...stylex.props(styles.tick, hand && styles.tickHand)}
            >
              <path d="M5.5 12.6l4.3 4.3L18.5 7.4" />
            </svg>
          )}
          {above !== null && (
            <span {...stylex.props(styles.above, hand && styles.aboveHand)}>
              {above[0] !== '' && <span {...stylex.props(styles.said)}>{above[0]}</span>}
              {above[1] !== '' && <span {...stylex.props(styles.stage)}>{above[1]}</span>}
              {above[2] !== '' && <span {...stylex.props(styles.said)}>{above[2]}</span>}
            </span>
          )}
          {figure !== null && (
            <span {...stylex.props(styles.figure, hand && styles.figureHand)}>
              <span
                {...stylex.props(
                  figure.unit === null ? styles.clock : styles.value,
                  hand && (figure.unit === null ? styles.clockHand : styles.valueHand),
                )}
              >
                {figure.value}
              </span>
              {figure.unit !== null && (
                <span {...stylex.props(styles.unit, hand && styles.unitHand)}>{figure.unit}</span>
              )}
            </span>
          )}
          {word !== null && (
            <span {...stylex.props(styles.word, hand && styles.wordHand)}>{word}</span>
          )}
          {below !== null && (
            <span {...stylex.props(styles.below, hand && styles.belowHand)}>
              {moment === null ? (
                below
              ) : (
                <BatchLocalTime at={moment} zone={round.timezone}>
                  {below}
                </BatchLocalTime>
              )}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}
