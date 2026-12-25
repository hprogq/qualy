import * as stylex from '@stylexjs/stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '../batch/when.ts'
import { useWidthOf } from '../entry/workspace/layout.ts'
import { axisOf, type AxisStage, type AxisWord } from './axis.ts'
import * as m from '#messages'

// The round from its first day on, under the name of the stage it is in.

const styles = stylex.create({
  axis: {
    position: 'relative',
    height: 58,
    fontSize: 12.5,
    lineHeight: '18px',
    fontVariantNumeric: 'tabular-nums',
  },
  words: {
    position: 'absolute',
    height: 18,
    overflow: 'hidden',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  names: { insetBlockStart: 0 },
  days: { insetBlockStart: 40 },
  strong: { overflow: 'visible', fontWeight: 600, color: tokens.foreground },
  today: { overflow: 'visible', fontWeight: 500, color: tokens.foreground },
  pieces: {
    position: 'absolute',
    insetBlockStart: 21,
    insetInline: 0,
    display: 'flex',
    height: 16,
    alignItems: 'flex-end',
    gap: 3,
  },
  piece: {
    height: 10,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    borderRadius: 1.5,
    transitionProperty: 'background-color',
    transitionDuration: '150ms',
  },
  tall: { height: 16 },
  past: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 32%, transparent)` },
  now: { backgroundColor: tokens.foreground },
  ahead: { backgroundColor: marks.ahead },
  due: { backgroundColor: marks.due },
  otherDue: { backgroundColor: `color-mix(in oklab, ${marks.due} 38%, transparent)` },
})

const TONE = {
  past: 'past',
  now: 'now',
  ahead: 'ahead',
  due: 'due',
  'other-due': 'otherDue',
} as const

/** a piece and the gap after it take this much; fewer of them where there is less room */
const PIECE = 9.2
const GAP = 3

export function StageAxis({
  stages,
  current,
  now,
  dues,
  near,
  assumed,
}: {
  stages: readonly AxisStage[]
  current: number
  now: number
  dues: readonly number[]
  near: number | null
  /** how wide it is taken to be until it can be measured */
  assumed: number
}) {
  const [ref, measured] = useWidthOf()
  const { day } = useWhen()
  const width = measured === null || measured === 0 ? assumed : measured
  const count = Math.max(24, Math.round((width + GAP) / PIECE))
  const axis = axisOf({
    stages,
    current,
    now,
    dues,
    near,
    count,
    wide: (width + GAP) / count,
    today: m.deadline_today({ day: day(now) }),
    dayOf: day,
    undated: (name) => m.desk_undated({ name }),
  })
  const seat = (word: AxisWord) => ({
    left: `calc(${((word.from / count) * 100).toFixed(3)}% + ${((word.from / count) * GAP).toFixed(2)}px)`,
    width: `calc(${(((word.to - word.from) / count) * 100).toFixed(3)}% - ${String(GAP)}px)`,
  })
  return (
    <div
      ref={ref}
      role="img"
      aria-label={stages
        .map((stage) =>
          stage.from === null
            ? m.desk_undated({ name: stage.name })
            : m.desk_from({ name: stage.name, day: day(stage.from) }),
        )
        .join(m.settings_listJoin())}
      data-testid="stage-axis"
      {...stylex.props(styles.axis)}
    >
      {axis.names.map((word) => (
        <span
          key={`${String(word.from)}:${word.text}`}
          {...stylex.props(styles.words, styles.names, word.strong && styles.strong)}
          style={seat(word)}
        >
          {word.text}
        </span>
      ))}
      <div {...stylex.props(styles.pieces)}>
        {axis.pieces.map((piece, index) => (
          <span
            key={index}
            data-tone={piece.tone}
            {...stylex.props(styles.piece, piece.tall && styles.tall, styles[TONE[piece.tone]])}
          />
        ))}
      </div>
      {axis.days.map((word) => (
        <span
          key={`${String(word.from)}:${word.text}`}
          {...stylex.props(styles.words, styles.days, word.strong && styles.today)}
          style={seat(word)}
        >
          {word.text}
        </span>
      ))}
    </div>
  )
}
