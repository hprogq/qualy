import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useNow } from '../batch/use-now.ts'
import { spanWord } from '../claims/words.ts'
import type { Ask } from './asks.ts'
import { takesTime } from './plan.ts'
import type { Stages } from './use-stages.ts'
import { useStageTimes } from './words.ts'
import * as m from '#messages'

const styles = stylex.create({
  facts: {
    display: 'flex',
    flexWrap: { default: 'wrap', [breakpoints.phone]: 'nowrap' },
    flexDirection: { default: 'row', [breakpoints.phone]: 'column' },
    columnGap: 44,
    rowGap: { default: 8, [breakpoints.phone]: 0 },
    margin: 0,
    marginBlockStart: 12,
    fontVariantNumeric: 'tabular-nums',
    // in the hand they are a card with a line each
    borderWidth: { default: 0, [breakpoints.phone]: 1 },
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: { default: 0, [breakpoints.phone]: 12 },
    backgroundColor: { default: 'transparent', [breakpoints.phone]: tokens.surface },
  },
  fact: {
    display: { default: 'block', [breakpoints.phone]: 'flex' },
    alignItems: 'center',
    minHeight: { default: 0, [breakpoints.phone]: 50 },
    paddingInline: { default: 0, [breakpoints.phone]: '14px 6px' },
    borderBlockStartWidth: { default: 0, [breakpoints.phone]: 1 },
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    ':first-child': { borderBlockStartWidth: 0 },
  },
  name: {
    width: { default: 'auto', [breakpoints.phone]: 76 },
    flexShrink: 0,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: '19px',
    color: tokens.mutedForeground,
  },
  value: {
    display: 'flex',
    minHeight: 28,
    flexGrow: 1,
    alignItems: 'center',
    gap: 8,
    margin: 0,
    fontWeight: { default: 600, [breakpoints.phone]: 500 },
  },
  none: { fontWeight: 400, color: tokens.mutedForeground },
  note: { fontSize: 13, fontWeight: 400, color: tokens.mutedForeground },
  key: {
    height: { default: 28, [breakpoints.phone]: 44 },
    marginInlineStart: { default: 0, [breakpoints.phone]: 'auto' },
    paddingInline: { default: 9, [breakpoints.phone]: 12 },
    borderRadius: 7,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    fontWeight: { default: 400, [breakpoints.phone]: 500 },
    borderWidth: { default: 1, [breakpoints.phone]: 0 },
    backgroundColor: { default: tokens.surface, [breakpoints.phone]: 'transparent' },
  },
})

/** when a stage begins and ends and how long that is, and how either is moved */
export function StageFacts({
  work,
  index,
  onAsk,
}: {
  work: Stages
  index: number
  onAsk: (ask: Ask) => void
}) {
  const { stages, shape, may } = work
  const { moment, until, long } = useStageTimes()
  const now = useNow()
  const stage = stages[index]!
  const next = stages[index + 1]
  const lasts = long(stage)
  const left = stage.standing === 'now' && stage.until !== null
  const turn = (dated: boolean, named: string, ask: Ask): ReactNode => (
    <Button
      variant="outline"
      aria-label={dated ? m.stages_change({ what: named }) : m.stages_set({ what: named })}
      onClick={() => onAsk(ask)}
      className={stylex.props(styles.key).className}
    >
      {dated ? m.stages_changeKey() : m.stages_setTime()}
    </Button>
  )
  return (
    <dl {...stylex.props(styles.facts)}>
      <div {...stylex.props(styles.fact)}>
        <dt {...stylex.props(styles.name)}>{m.stages_begins()}</dt>
        <dd {...stylex.props(styles.value, stage.at === null && styles.none)}>
          {stage.at === null ? m.stages_notSet() : moment(stage.at)}
          {may &&
            takesTime(stages, index) &&
            turn(stage.at !== null, m.stages_begins(), {
              kind: 'time',
              index,
              ending: false,
              dragged: null,
            })}
          {/* times are given in order: the first one without a time is the next to have one */}
          {may && stage.at === null && index !== shape.undated && (
            <span {...stylex.props(styles.note)}>
              {m.stages_afterFirst({ name: stages[shape.undated]!.name })}
            </span>
          )}
        </dd>
      </div>
      <div {...stylex.props(styles.fact)}>
        <dt {...stylex.props(styles.name)}>{m.stages_ends()}</dt>
        <dd {...stylex.props(styles.value, stage.until === null && styles.none)}>
          {stage.until !== null
            ? until(stage.until)
            : next === undefined && stage.at !== null
              ? m.stages_withRound()
              : m.stages_notSet()}
          {may &&
            next !== undefined &&
            stage.at !== null &&
            takesTime(stages, index + 1) &&
            turn(stage.until !== null, m.stages_ends(), {
              kind: 'time',
              index: index + 1,
              ending: true,
              dragged: null,
            })}
        </dd>
      </div>
      <div {...stylex.props(styles.fact)}>
        <dt {...stylex.props(styles.name)}>{left ? m.stages_left() : m.stages_lasts()}</dt>
        <dd {...stylex.props(styles.value, lasts === null && styles.none)}>
          {left ? spanWord(Math.max(0, stage.until! - now)) : (lasts ?? m.stages_notSet())}
        </dd>
      </div>
    </dl>
  )
}
