import * as stylex from '@stylexjs/stylex'
import { ArrowRightIcon, CalendarRangeIcon } from 'lucide-react'
import { entrance } from '@qualy/ui/entrance'
import { Bone, OutlineRing } from '@qualy/ui/outline'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { FlowStage } from '../batch/flow.ts'
import { ActList, StageList } from '../times/Lists.tsx'
import { kept } from '../times/kept.styles.ts'
import { Modes } from '../times/Modes.tsx'
import { openTimes } from '../times/open.ts'
import { scaleOf } from '../times/scale.ts'
import type { Stand } from '../times/stand.ts'
import { StandDial } from './StandDial.tsx'
import * as m from '#messages'

// The time, down one side of the front page: what is left of the stage in
// force, and either the stages with when each begins, or the acts with the days
// they are open.

/** as many pieces as the strips of the column have room for */
const PIECES = 34

const styles = stylex.create({
  side: {
    paddingBlock: 24,
    paddingInline: 22,
    borderRadius: tokens.radiusLg,
    backgroundColor: tokens.surfaceInset,
    boxShadow: `inset 0 0 0 1px ${tokens.divider}`,
  },
  dial: {
    display: 'grid',
    justifyItems: 'center',
    gap: 8,
    paddingBlockEnd: 20,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  lists: { marginBlockStart: 14 },
  all: {
    display: 'flex',
    width: '100%',
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    marginBlockStart: 16,
    borderRadius: tokens.radiusMd,
    fontSize: 13.5,
    fontWeight: 500,
    outline: 'none',
    backgroundColor: tokens.surface,
    boxShadow: {
      default: `inset 0 0 0 1px ${tokens.border}`,
      ':hover': `inset 0 0 0 1px color-mix(in oklab, ${tokens.foreground} 28%, transparent)`,
      ':focus-visible': `0 0 0 2px ${tokens.focusRing}`,
    },
  },
  glyph: { width: 15, height: 15 },
  arrow: { width: 14, height: 14, color: tokens.mutedForeground },
  bones: { display: 'grid', gap: 18, justifyItems: 'center' },
  rows: { display: 'grid', width: '100%', gap: 16 },
})

export function TimeSide({
  stages,
  stand,
  comes,
}: {
  stages: readonly FlowStage[]
  stand: Stand
  /** the page is come to: all of it but the ring, which has an entrance of its own */
  comes: boolean
}) {
  const turn = (at: number) => comes && entrance.rises(at, '70ms')
  if (stages.length === 0) return null
  const scale = scaleOf(stages, stand.now, PIECES)
  return (
    <section aria-label={m.times_title()} data-testid="time-side" {...stylex.props(styles.side)}>
      {stand.stage !== null && (
        <div {...stylex.props(styles.dial)}>
          <StandDial stand={stand} size={156} comes={comes} />
          <span {...stylex.props(turn(3))}>
            {stand.ends ?? (stand.index < stages.length - 1 ? m.desk_noEnd() : null)}
          </span>
        </div>
      )}
      <div {...stylex.props(turn(2))}>
        <Modes />
      </div>
      <div {...stylex.props(styles.lists, turn(3))}>
        <div {...stylex.props(kept.stage)}>
          <StageList stages={stages} stand={stand} />
        </div>
        <div {...stylex.props(kept.act)}>
          <ActList stages={stages} scale={scale} now={stand.now} />
        </div>
      </div>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => openTimes()}
        {...stylex.props(styles.all, turn(4))}
      >
        <CalendarRangeIcon aria-hidden {...stylex.props(styles.glyph)} />
        {m.times_all()}
        <ArrowRightIcon aria-hidden {...stylex.props(styles.arrow)} />
      </button>
    </section>
  )
}

export function TimeSideOutline() {
  return (
    <div {...stylex.props(styles.side)}>
      <div {...stylex.props(styles.bones)}>
        <OutlineRing size={156} thick={18} />
        <Bone w={128} />
        <Bone w="100%" h={30} />
        <div {...stylex.props(styles.rows)}>
          {[62, 48, 70, 54, 60].map((wide, row) => (
            <Bone key={row} w={`${String(wide)}%`} />
          ))}
        </div>
      </div>
    </div>
  )
}
