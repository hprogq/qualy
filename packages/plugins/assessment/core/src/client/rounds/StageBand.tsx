import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { waveAt, Words } from '@qualy/ui/outline'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useComing } from '@qualy/ui/use-coming'
import { useEnters } from '@qualy/ui/use-enters'
import { useWhen, type When } from '@qualy/web-runtime/when'
import type { FlowStage } from '../batch/flow.ts'
import { useEndedDay } from './days.ts'
import { placesOf } from './places.ts'
import { endedAtOf, type Round, stagesIn } from './round.ts'
import { RoundTimes } from './RoundTimes.tsx'
import { paper } from './rounds.stylex.ts'
import * as m from '#messages'

// The stages of the round in front, across the foot of the sheet. The one in
// hand is part of the sheet: the paper comes down to it, as it comes out to
// the open page of a rail and down to the open one of a phone's bar.

/** how far the turns reach by which the sheet goes over into it */
const TURN = 15
const REDUCE = '@media (prefers-reduced-motion: reduce)'
const comesDown = stylex.keyframes({ from: { transform: 'scaleY(0)' } })
/** what stands at the foot comes with the lower part of what is over it */
const AFTER = 2

const styles = stylex.create({
  band: {
    position: 'relative',
    zIndex: 1,
    boxSizing: 'border-box',
    height: 92,
    flexShrink: 0,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: paper.edge,
    backgroundColor: tokens.surfaceInset,
  },
  places: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    maxWidth: 1320,
    height: 76,
    margin: 0,
    marginInline: 'auto',
    paddingInline: 24,
    listStyle: 'none',
  },
  place: {
    position: 'relative',
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  here: { zIndex: 1 },
  // One shape with the sheet over it: no edge towards that, a round one below,
  // and a curve on either side by which the two go over into one another.
  tab: {
    position: 'absolute',
    zIndex: -1,
    boxSizing: 'border-box',
    insetBlockStart: -1,
    insetBlockEnd: 0,
    insetInlineStart: '50%',
    width: 'min(208px, 100% + 20px)',
    translate: '-50% 0',
    borderWidth: '0 1px 1px',
    borderStyle: 'solid',
    borderColor: paper.edge,
    borderEndStartRadius: TURN,
    borderEndEndRadius: TURN,
    pointerEvents: 'none',
    backgroundColor: tokens.surface,
    '::before': {
      content: '""',
      position: 'absolute',
      insetBlockStart: 0,
      insetInlineEnd: '100%',
      width: TURN,
      height: TURN,
      backgroundImage: `radial-gradient(circle at 0 100%, transparent 13.7px, ${paper.edge} 14.2px, ${paper.edge} 14.8px, ${tokens.surface} 15.3px)`,
    },
    '::after': {
      content: '""',
      position: 'absolute',
      insetBlockStart: 0,
      insetInlineStart: '100%',
      width: TURN,
      height: TURN,
      backgroundImage: `radial-gradient(circle at 100% 100%, transparent 13.7px, ${paper.edge} 14.2px, ${paper.edge} 14.8px, ${tokens.surface} 15.3px)`,
    },
  },
  // the paper comes down to it
  tabComes: {
    transformOrigin: 'top',
    animationName: { default: comesDown, [REDUCE]: 'none' },
    animationDuration: '420ms',
    animationDelay: '140ms',
    animationTimingFunction: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
    animationFillMode: 'backwards',
  },
  words: {
    display: 'grid',
    minWidth: 0,
    maxWidth: '100%',
    justifyItems: 'center',
    paddingInline: 6,
    textAlign: 'center',
    fontSize: 14.5,
    lineHeight: '22px',
    fontWeight: 500,
    color: tokens.surfaceMutedForeground,
  },
  wordsHere: { fontWeight: 600, color: tokens.foreground },
  key: {
    margin: 0,
    paddingBlock: 4,
    paddingInline: 12,
    borderWidth: 0,
    borderRadius: 10,
    fontFamily: 'inherit',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  name: { display: 'flex', minWidth: 0, maxWidth: '100%', alignItems: 'center', gap: 8 },
  nameText: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  time: {
    maxWidth: '100%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    lineHeight: '20px',
    fontWeight: 400,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  piece: { width: 6, height: 12, flexShrink: 0, borderRadius: 1.5 },
  over: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 32%, transparent)` },
  now: { backgroundColor: tokens.foreground },
  ahead: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 15%, transparent)` },
  // several lie on top of one another
  pile: { display: 'grid', width: 8, flexShrink: 0, gap: 2 },
  layer: { height: 2.5, borderRadius: 1 },
})

const TONE = { ended: styles.over, current: styles.now, future: styles.ahead } as const

/** when a stage was, is or will be, in a few words under its name */
const timeOf = (
  round: Round,
  stages: readonly FlowStage[],
  index: number,
  when: When,
  ended: ReturnType<typeof useEndedDay>,
): string => {
  const stage = stages[index]!
  if (stage.status === 'current') return m.times_running()
  if (stage.status === 'future') {
    // one the round was ended before it came to never begins
    if (round.status === 'archived') return m.rounds_notHeld()
    return stage.at === null ? m.desk_noTime() : m.rounds_stageBegins({ day: when.near(stage.at) })
  }
  // the last one ended with the round
  const until =
    stages[index + 1]?.status === 'future' || stage.until === null
      ? (endedAtOf(round) ?? stage.until)
      : stage.until
  if (until === null) return m.times_ended()
  // the year of a round that is over is in the middle of the page
  return m.rounds_stageEnded({
    day: round.status === 'archived' ? ended.inYear(until - 1) : when.near(until - 1),
  })
}

export function StageBand({ round }: { round: Round }) {
  const when = useWhen(round.timezone)
  const ended = useEndedDay(round.timezone)
  const stages = stagesIn(round)
  const enters = useEnters()
  const coming = useComing()
  if (stages.length === 0) return <div {...stylex.props(styles.band)} />
  const words = (name: string, time: string | null, mark: ReactNode) => (
    <>
      <span {...stylex.props(styles.name)}>
        {mark}
        <span title={name} {...stylex.props(styles.nameText)}>
          {name}
        </span>
      </span>
      {time !== null && <span {...stylex.props(styles.time)}>{time}</span>}
    </>
  )
  return (
    <div data-testid="stage-band" {...stylex.props(styles.band)}>
      <ol aria-label={m.times_title()} {...stylex.props(styles.places)}>
        {placesOf(stages).map((place, turn) => {
          const comes = coming(AFTER + turn)
          if (place.kind === 'stage') {
            const stage = stages[place.index]!
            const here = stage.status === 'current'
            return (
              <li
                key={stage.id}
                data-status={stage.status}
                {...(here ? { 'aria-current': 'step' as const } : {})}
                {...stylex.props(styles.place, here && styles.here)}
              >
                {here && (
                  <span aria-hidden {...stylex.props(styles.tab, enters && styles.tabComes)} />
                )}
                <span {...stylex.props(styles.words, here && styles.wordsHere, comes)}>
                  {words(
                    stage.name,
                    timeOf(round, stages, place.index, when, ended),
                    <i aria-hidden {...stylex.props(styles.piece, TONE[stage.status])} />,
                  )}
                </span>
              </li>
            )
          }
          const behind = place.kind === 'behind'
          const count = place.to - place.from + 1
          const edge = stages[behind ? place.to : place.from]!
          const at = behind ? edge.until : edge.at
          return (
            <li key={place.kind} data-gathered={count} {...stylex.props(styles.place)}>
              <RoundTimes round={round}>
                {(key) => (
                  <button type="button" {...key} {...stylex.props(styles.words, styles.key, comes)}>
                    {words(
                      (behind ? m.times_behind : m.times_more)({ count }),
                      at === null
                        ? behind
                          ? null
                          : m.desk_noTime()
                        : behind
                          ? m.rounds_stageEnded({
                              day:
                                round.status === 'archived'
                                  ? ended.inYear(at - 1)
                                  : when.near(at - 1),
                            })
                          : m.rounds_stageBegins({ day: when.near(at) }),
                      <span aria-hidden {...stylex.props(styles.pile)}>
                        {[0, 1, 2].map((layer) => (
                          <i
                            key={layer}
                            {...stylex.props(styles.layer, behind ? styles.over : styles.ahead)}
                          />
                        ))}
                      </span>,
                    )}
                  </button>
                )}
              </RoundTimes>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

/** the foot of the page before its stages are known */
export function StageBandOutline() {
  return (
    <div {...stylex.props(styles.band)}>
      <div {...stylex.props(styles.places)}>
        {[64, 52, 76, 58, 40].map((wide, at) => (
          <span key={wide} {...stylex.props(styles.place)}>
            <span {...stylex.props(styles.words, waveAt(at + 2))}>
              <Words w={wide} h={11} />
              <Words w={82} h={9} xstyle={styles.time} />
            </span>
          </span>
        ))}
      </div>
    </div>
  )
}
