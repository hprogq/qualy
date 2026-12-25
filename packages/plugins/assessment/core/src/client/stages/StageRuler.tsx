import { useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Tooltip, TooltipContent, TooltipTrigger } from '@qualy/ui/tooltip'
import { useNow } from '../batch/use-now.ts'
import { useWidthOf } from '../use-width-of.ts'
import type { Stage } from './plan.ts'
import { rulerOf } from './ruler.ts'
import { STANDING_WORDS, useStageTimes } from './words.ts'
import * as m from '#messages'

// Where one stage stands among the others: all of them in one line, each as
// wide as it lasts, with the days they begin on under it.

/** what its room is taken to be until it can be measured, at a desk and in the hand */
const ASSUMED = { desk: 860, hand: 326 } as const
const HEIGHT = 28

const styles = stylex.create({
  ruler: {
    position: 'relative',
    height: 50,
    marginBlockStart: { default: 2, [breakpoints.phone]: 12 },
    fontVariantNumeric: 'tabular-nums',
  },
  part: {
    position: 'absolute',
    insetBlockStart: 0,
    boxSizing: 'border-box',
    height: HEIGHT,
    paddingBlock: 0,
    paddingInlineEnd: 4,
    borderRadius: 7,
    overflow: 'hidden',
    textAlign: 'start',
    fontSize: 13,
    lineHeight: `${String(HEIGHT)}px`,
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 7%, ${tokens.surface})`,
    cursor: 'pointer',
    outline: 'none',
    filter: { default: null, ':hover': 'brightness(0.96)' },
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  at: (from: string, wide: string) => ({ left: from, width: wide }),
  inset: (by: number) => ({ paddingInlineStart: by }),
  hot: { color: tokens.foreground, fontWeight: 600 },
  over: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 24%, ${tokens.surface})` },
  now: {
    backgroundColor: `color-mix(in oklab, ${tokens.success} 55%, ${tokens.surface})`,
    color: tokens.successForeground,
  },
  later: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 17%, ${tokens.surface})` },
  undated: {},
  needle: {
    position: 'absolute',
    insetBlockStart: -4,
    width: 1.5,
    height: HEIGHT + 8,
    backgroundColor: tokens.foreground,
    pointerEvents: 'none',
  },
  day: {
    position: 'absolute',
    insetBlockStart: 31,
    fontSize: 12.5,
    lineHeight: '18px',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  dayHot: { color: tokens.foreground },
  tip: {
    display: 'block',
    textAlign: 'start',
    fontSize: 13,
    lineHeight: '20px',
    wordBreak: 'keep-all',
  },
  strong: { fontWeight: 600 },
  aside: { opacity: 0.74 },
})

const pc = (share: number) => `${share.toFixed(3)}%`

export function StageRuler({
  stages,
  hot,
  hand = false,
  onOpen,
}: {
  stages: readonly Stage[]
  /** the one it is about; -1 where it is about none of them */
  hot: number
  /** it stands on the page of a phone */
  hand?: boolean
  /** how another one is opened from here; absent where the line only shows where things stand */
  onOpen?: ((id: string) => void) | undefined
}) {
  const [measure, measured] = useWidthOf()
  const { dayAlone, span, long } = useStageTimes()
  const now = useNow()
  const width = measured === null || measured === 0 ? ASSUMED[hand ? 'hand' : 'desk'] : measured
  const ruler = useMemo(
    () => rulerOf(stages, hot, now, width, dayAlone),
    // the day of a moment is the same however often it is asked
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stages, hot, now, width],
  )
  if (ruler.parts.length === 0) return null
  return (
    <div
      ref={measure}
      role="group"
      aria-label={m.stages_ruler()}
      data-testid="stage-ruler"
      {...stylex.props(styles.ruler)}
    >
      {ruler.parts.map(({ index, from, to, named, inset }) => {
        const stage = stages[index]!
        const lasts = long(stage)
        const face = stylex.props(
          styles.part,
          index === hot && styles.hot,
          index === hot && styles[stage.standing],
          styles.at(pc(from), `calc(${pc(to - from)} - 3px)`),
          styles.inset(inset),
        )
        return (
          <Tooltip key={stage.id}>
            <TooltipTrigger asChild>
              {onOpen === undefined ? (
                <span {...face}>{named && stage.name}</span>
              ) : (
                <button
                  type="button"
                  aria-label={m.stages_barLabel({
                    name: stage.name,
                    standing: STANDING_WORDS[stage.standing](),
                  })}
                  aria-current={index === hot ? 'true' : undefined}
                  onClick={() => onOpen(stage.id)}
                  {...face}
                >
                  {named && stage.name}
                </button>
              )}
            </TooltipTrigger>
            <TooltipContent side="top" multiline>
              <span {...stylex.props(styles.tip, styles.strong)}>{stage.name}</span>
              <span {...stylex.props(styles.tip)}>{span(stage)}</span>
              {lasts !== null && <span {...stylex.props(styles.tip, styles.aside)}>{lasts}</span>}
            </TooltipContent>
          </Tooltip>
        )
      })}
      {ruler.now !== null && (
        <span aria-hidden {...stylex.props(styles.needle, styles.at(pc(ruler.now), '1.5px'))} />
      )}
      {ruler.dated.map(({ index, text, left }) => (
        <span
          key={index}
          {...stylex.props(
            styles.day,
            (index === hot || index === hot + 1) && styles.dayHot,
            styles.at(`${left.toFixed(1)}px`, 'auto'),
          )}
        >
          {text}
        </span>
      ))}
    </div>
  )
}
