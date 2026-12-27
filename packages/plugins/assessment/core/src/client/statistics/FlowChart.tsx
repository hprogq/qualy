import { memo, useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { entrance } from '@qualy/ui/entrance'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useEnters } from '@qualy/ui/use-enters'
import { useWhen } from '@qualy/web-runtime/when'
import type { FlowDto, ReviewsDto } from './dto.ts'
import { tones } from './marks.stylex.ts'
import { pieceFor, piecesOf } from './pieces.ts'
import * as m from '#messages'

// How far the reviews have got: a column for each stretch of time, made of
// what was concluded by then at its foot, what a reviewer had above it, and
// what waited for its owner on top. The pale ones are still to come, at the
// pace of the last three days.

const styles = stylex.create({
  chart: { position: 'relative', marginBlockStart: 14, fontSize: 12.5, lineHeight: '18px' },
  names: { position: 'relative', height: 20 },
  name: { position: 'absolute', whiteSpace: 'nowrap', color: tokens.mutedForeground },
  here: { fontWeight: 600, color: tokens.foreground },
  at: (left: string) => ({ insetInlineStart: left }),
  field: { position: 'relative', height: 196 },
  fieldPhone: { height: 125 },
  edge: {
    position: 'absolute',
    insetBlock: 0,
    width: 1,
    marginInlineStart: -2,
    backgroundColor: tokens.divider,
  },
  columns: {
    position: 'absolute',
    inset: 0,
    display: 'flex',
    alignItems: 'flex-end',
    gap: 3,
  },
  columnsPhone: { gap: 1.5 },
  column: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexBasis: 0,
    alignSelf: 'stretch',
    flexDirection: 'column-reverse',
    gap: 2,
    filter: { default: null, ':hover': 'brightness(0.86)' },
  },
  piece: { flexShrink: 0, borderRadius: 1.5 },
  tall: (px: number) => ({ height: px }),
  passed: { backgroundColor: tones.passed },
  refused: { backgroundColor: tones.grey4 },
  reviewing: { backgroundColor: tones.ink },
  waiting: { backgroundColor: tones.near },
  passedAhead: { backgroundColor: tones.passedAhead },
  refusedAhead: { backgroundColor: tones.grey1 },
  reviewingAhead: { backgroundColor: tones.grey2 },
  waitingAhead: { backgroundColor: tones.nearAhead },
  days: {
    position: 'relative',
    height: 24,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
  },
  day: { position: 'absolute', top: 4, whiteSpace: 'nowrap', color: tokens.mutedForeground },
  read: {
    marginBlockStart: 4,
    fontSize: 12.5,
    lineHeight: '18px',
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  legend: { display: 'inline-flex', flexWrap: 'wrap', columnGap: 18, rowGap: 2 },
  key: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    fontSize: 12.5,
    color: tokens.mutedForeground,
  },
  swatch: { width: 10, height: 7, borderRadius: 1.5 },
})

const KINDS = ['passed', 'refused', 'reviewing', 'waiting'] as const
const NOW = {
  passed: styles.passed,
  refused: styles.refused,
  reviewing: styles.reviewing,
  waiting: styles.waiting,
}
const AHEAD = {
  passed: styles.passedAhead,
  refused: styles.refusedAhead,
  reviewing: styles.reviewingAhead,
  waiting: styles.waitingAhead,
}

export function FlowLegend() {
  const names = {
    passed: m.statistics_passed(),
    refused: m.statistics_refused(),
    reviewing: m.statistics_reviewing(),
    waiting: m.statistics_waiting(),
  }
  return (
    <span {...stylex.props(styles.legend)}>
      {KINDS.map((kind) => (
        <span key={kind} {...stylex.props(styles.key)}>
          <span aria-hidden {...stylex.props(styles.swatch, NOW[kind])} />
          {names[kind]}
        </span>
      ))}
    </span>
  )
}

/** how wide a name is, as a part of a chart about this wide */
const partOf = (text: string, room: number): number =>
  ([...text].reduce((sum, one) => sum + (one > '⺀' ? 12.5 : 7.4), 0) + 14) / room

interface Mark {
  readonly key: string
  readonly name: string
  readonly at: number
  readonly here: boolean
}

/** the ones there is room for, whichever comes first in the list having it before the others */
const placed = (marks: readonly Mark[], room: number): readonly Mark[] => {
  const taken: (readonly [number, number])[] = []
  return marks.filter(({ name, at }) => {
    const end = at + partOf(name, room)
    if (at < 0 || end > 1.03 || taken.some(([from, to]) => at < to && end > from)) return false
    taken.push([at, end])
    return true
  })
}

export function FlowChart({
  flow,
  stages,
  now,
  compact,
}: {
  flow: FlowDto
  stages: ReviewsDto['stages']
  /** the moment it is told at */
  now: number
  compact: boolean
}) {
  const when = useWhen()
  const enters = useEnters()
  const [seen, setSeen] = useState<number | null>(null)
  const all = useMemo(() => [...flow.columns, ...flow.ahead], [flow])
  const until = flow.from + all.length * flow.width
  const along = (at: number) => (at - flow.from) / (until - flow.from)
  const most = Math.max(
    1,
    ...all.map((column) => KINDS.reduce((sum, kind) => sum + column[kind], 0)),
  )
  const each = pieceFor(most, compact ? 14 : 21)
  const tall = Math.max(
    5,
    Math.min(14, Math.floor((compact ? 120 : 188) / Math.max(1, most / each)) - 2),
  )
  const room = compact ? 358 : 760
  // a stage that began before anything was handed in has its name at the start
  const inside = stages.filter(({ at }, index) => {
    const next = stages[index + 1]
    return at < until && (at >= flow.from || (next !== undefined && next.at > flow.from))
  })
  const edges = inside.map((stage) => ({ ...stage, left: Math.max(0, along(stage.at)) }))
  const names = placed(
    // the one the round is in is told whatever else has to give way
    edges
      .map(({ name, at, left, here }) => ({ key: `${String(at)} ${name}`, name, at: left, here }))
      .toSorted((a, b) => Number(b.here) - Number(a.here)),
    room,
  )
  const end = flow.columns.at(-1)!.at
  const current = Math.abs(end - now) < flow.width
  const today = m.statistics_today({ day: when.day(now) })
  const days = placed(
    [
      ...(current
        ? [
            {
              key: 'today',
              name: today,
              at: Math.min((flow.columns.length - 1) / all.length, 1 - partOf(today, room) + 0.02),
              here: true,
            },
          ]
        : []),
      { key: 'first', name: when.day(flow.from), at: 0, here: false },
      ...edges
        .filter(({ left }) => left > 0)
        .map(({ at, left }) => ({ key: String(at), name: when.day(at), at: left, here: false })),
      ...(current
        ? []
        : [
            {
              key: 'last',
              name: when.day(end),
              at: 1 - partOf(when.day(end), room) + 0.02,
              here: false,
            },
          ]),
    ],
    room,
  )
  const column = seen === null ? undefined : all[seen]
  const eachSays = m.statistics_eachClaims({ count: each })
  return (
    <div>
      <div {...stylex.props(styles.chart)}>
        <div aria-hidden {...stylex.props(styles.names)}>
          {names.map(({ key, name, at, here }) => (
            <span
              key={key}
              {...stylex.props(
                styles.name,
                here && styles.here,
                styles.at(`${(at * 100).toFixed(2)}%`),
              )}
            >
              {name}
            </span>
          ))}
        </div>
        <div {...stylex.props(styles.field, compact && styles.fieldPhone)}>
          {edges.map(({ at, name, left }) => (
            <span
              key={`${String(at)} ${name}`}
              aria-hidden
              {...stylex.props(styles.edge, styles.at(`${(left * 100).toFixed(2)}%`))}
            />
          ))}
          <div
            role="img"
            aria-label={m.statistics_flowSays({
              passed: flow.now.passed,
              refused: flow.now.refused,
              reviewing: flow.now.reviewing,
              waiting: flow.now.waiting,
            })}
            onPointerLeave={() => setSeen(null)}
            {...stylex.props(styles.columns, compact && styles.columnsPhone)}
          >
            {all.map((one, index) => (
              <Column
                key={one.at}
                index={index}
                of={enters ? all.length : 0}
                passed={one.passed}
                refused={one.refused}
                reviewing={one.reviewing}
                waiting={one.waiting}
                ahead={index >= flow.columns.length}
                each={each}
                tall={tall}
                onSee={setSeen}
              />
            ))}
          </div>
        </div>
        <div aria-hidden {...stylex.props(styles.days)}>
          {days.map(({ key, name, at, here }) => (
            <span
              key={key}
              {...stylex.props(
                styles.day,
                here && styles.here,
                styles.at(`${(at * 100).toFixed(2)}%`),
              )}
            >
              {name}
            </span>
          ))}
        </div>
      </div>
      <div {...stylex.props(styles.read)}>
        {column === undefined
          ? flow.ahead.length > 0
            ? m.statistics_flowEachAhead({ each: eachSays })
            : eachSays
          : m.statistics_flowColumn({
              at: when.moment(column.at),
              ahead: seen! >= flow.columns.length ? 'yes' : 'no',
              done: Math.round(column.passed + column.refused),
              reviewing: Math.round(column.reviewing),
              waiting: Math.round(column.waiting),
            })}
      </div>
    </div>
  )
}

const Column = memo(function Column({
  index,
  of,
  ahead,
  each,
  tall,
  onSee,
  ...parts
}: Record<(typeof KINDS)[number], number> & {
  index: number
  /** how many there are, as they grow one after another; none where they are simply there */
  of: number
  ahead: boolean
  each: number
  tall: number
  onSee: (index: number) => void
}) {
  const tone = ahead ? AHEAD : NOW
  return (
    <div
      onPointerEnter={() => onSee(index)}
      {...stylex.props(styles.column, of > 0 && entrance.grows(index, of))}
    >
      {KINDS.flatMap((kind) =>
        piecesOf(parts[kind], each).map((share, at) => (
          <span
            key={`${kind} ${String(at)}`}
            {...stylex.props(styles.piece, tone[kind], styles.tall(Math.max(1.5, share * tall)))}
          />
        )),
      )}
    </div>
  )
})
