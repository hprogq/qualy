import { useEffect, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { Button } from '@qualy/ui/button'
import { Reveal } from '@qualy/ui/reveal'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { assessmentApi } from '../../api.ts'
import { allotted } from '@qualy/web-table/drawing'
import { spanWord } from '../../claims/words.ts'
import type { SessionEntry } from '../sitting.ts'
import { type Decided, DECISION_WORD, DECISIONS } from './decided.ts'
import * as m from '#messages'

// The end of a run: how many claims were dealt with and what was decided of
// them, as the ring the run went round.

const styles = stylex.create({
  screen: {
    display: 'grid',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    placeItems: { default: 'center', [breakpoints.phone]: 'start center' },
    paddingBlock: { default: 32, [breakpoints.phone]: 48 },
    paddingInline: 24,
    overflowY: 'auto',
  },
  body: { width: 'min(420px, 100%)', textAlign: 'center' },
  ring: {
    display: 'block',
    width: 156,
    height: 156,
    marginInline: 'auto',
    overflow: 'visible',
  },
  piece: { fill: 'none', strokeWidth: 15 },
  approve: { stroke: marks.settled },
  reject: { stroke: marks.past },
  supplement: { stroke: marks.due },
  escalate: { stroke: tokens.surfaceMutedForeground },
  many: {
    fill: tokens.foreground,
    fontSize: 30,
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
  },
  unit: { fill: tokens.mutedForeground, fontSize: 11 },
  title: {
    margin: 0,
    marginBlockStart: 22,
    fontSize: 20,
    lineHeight: '28px',
    fontWeight: 600,
    letterSpacing: '-0.015em',
    outline: 'none',
  },
  says: {
    margin: 0,
    marginBlockStart: 2,
    color: tokens.surfaceMutedForeground,
    textWrap: 'balance',
  },
  list: {
    margin: 0,
    marginBlockStart: 20,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    textAlign: 'start',
  },
  row: {
    display: 'flex',
    height: { default: 42, [breakpoints.phone]: 46 },
    alignItems: 'center',
    gap: 10,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  dot: { width: 9, height: 9, borderRadius: 2 },
  dotApprove: { backgroundColor: marks.settled },
  dotReject: { backgroundColor: marks.past },
  dotSupplement: { backgroundColor: marks.due },
  dotEscalate: { backgroundColor: tokens.surfaceMutedForeground },
  count: { margin: 0, marginInlineStart: 'auto', fontWeight: 600 },
  keys: {
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 10,
    marginBlockStart: 24,
    paddingInline: { default: 0, [breakpoints.phone]: `calc(${layout.pageGutter} - 16px)` },
  },
  key: {
    height: { default: 40, [breakpoints.phone]: 48 },
    flexGrow: { default: 0, [breakpoints.phone]: 1 },
  },
})

const DOT = {
  approve: styles.dotApprove,
  reject: styles.dotReject,
  supplement: styles.dotSupplement,
  escalate: styles.dotEscalate,
} as const satisfies Record<Decided, unknown>

/** the most pieces the ring has room for; past that each stands for a stretch */
const PIECES = 60
const RADIUS = 58

export function EndScreen({
  batchId,
  log,
  spent,
  onRecord,
  onBack,
}: {
  batchId: string
  /** what was decided in this sitting */
  log: readonly SessionEntry[]
  /** how long it took, in milliseconds */
  spent: number
  onRecord: () => void
  onBack: () => void
}) {
  const query = useApiQuery(assessmentApi)
  // how many claims wait for their participant, and how many still wait here
  const desk = useQuery({
    ...query.assessment.getReviewDesk.queryOptions({ params: { batchId } }),
    refetchInterval: 30_000,
  }).data
  const title = useRef<HTMLHeadingElement | null>(null)
  // the key that was pressed last is gone with the claim it belonged to
  useEffect(() => title.current?.focus({ preventScroll: true }), [])
  const tally = DECISIONS.map(
    (decision) => [decision, log.filter((one) => one.decision === decision).length] as const,
  ).filter(([, many]) => many > 0)
  const waiting = log.filter((one) => one.status === 'waiting').length
  const asked = desk?.asked ?? 0
  // what has not gone out yet is still counted there
  const left = Math.max(0, (desk?.waiting ?? 0) - waiting)
  const pieces = allotted(
    tally.map(([, many]) => many),
    Math.min(PIECES, log.length),
  ).flatMap((many, index) => Array.from({ length: many }, () => tally[index]![0]))
  const around = 2 * Math.PI * RADIUS
  const each = around / Math.max(1, pieces.length)
  return (
    <div
      data-testid="run-done"
      data-handled={log.length - waiting}
      data-unconfirmed={waiting}
      {...stylex.props(styles.screen)}
    >
      <Reveal className={stylex.props(styles.body).className}>
        <svg aria-hidden viewBox="0 0 140 140" {...stylex.props(styles.ring)}>
          {pieces.map((decision, index) => (
            <circle
              key={index}
              cx="70"
              cy="70"
              r={RADIUS}
              strokeDasharray={`${(pieces.length === 1 ? around : each * 0.7).toFixed(2)} ${around.toFixed(2)}`}
              transform={`rotate(${((index * 360) / pieces.length - 90).toFixed(1)} 70 70)`}
              {...stylex.props(styles.piece, styles[decision])}
            />
          ))}
          <text x="70" y="77" textAnchor="middle" {...stylex.props(styles.many)}>
            {log.length}
          </text>
          <text x="70" y="94" textAnchor="middle" {...stylex.props(styles.unit)}>
            {m.bench_endUnit()}
          </text>
        </svg>
        <h1 ref={title} tabIndex={-1} {...stylex.props(styles.title)}>
          {m.bench_endTitle()}
        </h1>
        <p {...stylex.props(styles.says)}>
          {asked === 0
            ? m.bench_endSpent({ spent: spanWord(spent) })
            : m.bench_endSpentAsked({ spent: spanWord(spent), count: asked })}
        </p>
        {left > 0 && <p {...stylex.props(styles.says)}>{m.bench_endLeft({ count: left })}</p>}
        <dl {...stylex.props(styles.list)}>
          {tally.map(([decision, many]) => (
            <div key={decision} data-tally={decision} {...stylex.props(styles.row)}>
              <span aria-hidden {...stylex.props(styles.dot, DOT[decision])} />
              <dt>{DECISION_WORD[decision]()}</dt>
              <dd {...stylex.props(styles.count)}>{m.bench_claims({ count: many })}</dd>
            </div>
          ))}
        </dl>
        <div {...stylex.props(styles.keys)}>
          <Button
            variant="outline"
            onClick={onRecord}
            className={stylex.props(styles.key).className}
          >
            {m.bench_endRecord()}
          </Button>
          <Button onClick={onBack} className={stylex.props(styles.key).className}>
            {m.bench_endBack()}
          </Button>
        </div>
      </Reveal>
    </div>
  )
}
