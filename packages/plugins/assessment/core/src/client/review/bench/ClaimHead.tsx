import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useList } from '@qualy/web-i18n'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '@qualy/web-runtime/when'
import { ClaimName } from '../../claims/ClaimName.tsx'
import { ClaimRing } from '../../claims/ClaimRing.tsx'
import type { ClaimState } from '../../claims/model.ts'
import { spanWord } from '../../claims/words.ts'
import type { HistoryDto } from '../../claims/sheet/trail.ts'
import type { ReviewWindow } from '../review-window.ts'
import type { ReviewDto } from '../dto.ts'
import { courseOf, revisitOf, stageWord, standingAt } from './route.ts'
import * as m from '#messages'

// Which claim it is: what it is called, whose it is, how far it has come and
// how long it has stood here.

const styles = stylex.create({
  head: {
    display: 'flex',
    flexShrink: 0,
    flexWrap: { default: 'wrap', [breakpoints.phone]: 'nowrap' },
    alignItems: 'center',
    columnGap: { default: 18, [breakpoints.phone]: 13 },
    rowGap: 10,
    paddingBlockStart: { default: 14, [breakpoints.phone]: 4 },
    paddingBlockEnd: { default: 14, [breakpoints.phone]: 2 },
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: { default: 1, [breakpoints.phone]: 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  names: {
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: { default: 320, [breakpoints.phone]: '0%' },
  },
  // in the hand the name has a line to itself, and the tags the one under it
  line: {
    display: 'flex',
    minWidth: 0,
    flexWrap: { default: 'nowrap', [breakpoints.phone]: 'wrap' },
    alignItems: 'center',
    columnGap: { default: 10, [breakpoints.phone]: 6 },
    rowGap: 4,
  },
  title: {
    minWidth: 0,
    flexBasis: { default: 'auto', [breakpoints.phone]: '100%' },
    margin: 0,
    fontSize: { default: 20, [breakpoints.phone]: 18 },
    lineHeight: { default: '28px', [breakpoints.phone]: '26px' },
    fontWeight: 600,
    letterSpacing: '-0.015em',
    outline: 'none',
  },
  tag: {
    flexShrink: 0,
    paddingInline: 7,
    borderRadius: 6,
    fontSize: 12,
    lineHeight: '21px',
    fontWeight: 500,
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
    backgroundColor: tokens.surfaceMuted,
  },
  tagWarm: {
    color: tokens.warningForeground,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 20%, transparent)`,
  },
  turn: {
    position: 'relative',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    backgroundColor: {
      default: tokens.surfaceMuted,
      ':hover': `color-mix(in oklab, ${tokens.foreground} 12%, transparent)`,
    },
    cursor: 'pointer',
    // small as a tag, and as large as a finger to whoever reaches for it
    '::after': {
      content: '""',
      position: 'absolute',
      insetInline: -6,
      insetBlock: { default: -4, [breakpoints.phone]: -12 },
    },
  },
  whose: {
    display: 'flex',
    flexWrap: { default: 'wrap', [breakpoints.phone]: 'nowrap' },
    columnGap: 14,
    fontSize: 14,
    lineHeight: '22px',
  },
  state: {
    display: { default: 'inline', [breakpoints.phone]: 'none' },
    fontWeight: 500,
  },
  due: { color: tokens.warningForeground },
  who: { flexShrink: 0, fontWeight: 500 },
  quiet: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  number: { display: { default: 'inline', [breakpoints.phone]: 'none' } },
  facts: {
    display: { default: 'flex', [breakpoints.phone]: 'none' },
    flexShrink: 0,
    flexWrap: 'wrap',
    columnGap: 32,
    rowGap: 8,
    margin: 0,
  },
  factsUnder: {
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    columnGap: 12,
    rowGap: 8,
    margin: 0,
    paddingBlock: 14,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  factName: { fontSize: 12.5, lineHeight: '18px', color: tokens.mutedForeground },
  factSays: {
    margin: 0,
    fontSize: 15,
    lineHeight: '24px',
    fontWeight: 600,
    whiteSpace: 'nowrap',
    fontVariantNumeric: 'tabular-nums',
  },
})

const DAY = 86_400_000

/** the figures at its end: when it was handed in, how long it has waited, and until when it may be judged */
const useClaimFacts = (
  review: ReviewDto,
  history: HistoryDto | undefined,
  window: ReviewWindow,
  now: number,
) => {
  const when = useWhen()
  const at = (iso: string) => Date.parse(iso)
  const fact = (name: string, says: string, soon = false) => ({ name, says, soon })
  const open = review.supplements.find((ask) => ask.status === 'open')
  if (open !== undefined)
    return [
      fact(m.bench_factAsked(), when.moment(at(open.requestedAt))),
      ...(open.dueAt === null
        ? [fact(m.queue_waited(), spanWord(now - at(open.requestedAt)))]
        : [
            fact(
              m.bench_factLeft(),
              at(open.dueAt) <= now ? m.queue_overdue() : spanWord(at(open.dueAt) - now),
              at(open.dueAt) - now < DAY,
            ),
            fact(m.bench_factDue(), when.until(at(open.dueAt))),
          ]),
    ]
  if (review.state === 'completed')
    return [
      fact(m.queue_filed(), when.moment(at(review.submittedAt))),
      ...(review.completedAt === null
        ? []
        : [fact(m.bench_factDecided(), when.moment(at(review.completedAt)))]),
    ]
  const waiting = history?.rounds.find((round) => round.roundNo === review.roundNo)?.waitingSince
  return [
    ...(review.context === null
      ? []
      : [
          fact(
            m.bench_range(),
            m.table_between({
              least: review.context.worth.materialRange.start,
              most: review.context.worth.materialRange.end,
            }),
          ),
        ]),
    fact(m.queue_filed(), when.moment(at(review.submittedAt))),
    fact(m.queue_waited(), spanWord(now - at(waiting ?? review.submittedAt))),
    ...(window.kind === 'closes' && window.at > now
      ? [fact(m.bench_factCloses(), when.until(window.at), window.at - now < DAY)]
      : []),
  ]
}

function Facts({ facts }: { facts: ReturnType<typeof useClaimFacts> }) {
  return facts.map((fact) => (
    <div key={fact.name}>
      <dt {...stylex.props(styles.factName)}>{fact.name}</dt>
      <dd {...stylex.props(styles.factSays, fact.soon && styles.due)}>{fact.says}</dd>
    </div>
  ))
}

/** the same figures where the head has no room for them, over the course they belong to */
export function ClaimFacts({
  review,
  history,
  window,
  now,
}: {
  review: ReviewDto
  history: HistoryDto | undefined
  window: ReviewWindow
  now: number
}) {
  return (
    <dl {...stylex.props(styles.factsUnder)}>
      <Facts facts={useClaimFacts(review, history, window, now)} />
    </dl>
  )
}

/** how the round stands, as the ring and the word beside it say it */
const useStanding = (review: ReviewDto): { readonly state: ClaimState; readonly says: string } => {
  const listed = useList()
  if (review.state === 'awaiting_supplement') return { state: 'todo', says: m.bench_stateAsked() }
  if (review.state === 'completed')
    return review.outcome === 'approved'
      ? { state: 'settled', says: m.bench_statePassed() }
      : review.outcome === 'rejected'
        ? { state: 'refused', says: m.bench_stateRefused() }
        : { state: 'gone', says: m.bench_stateOver() }
  const here = standingAt(review)
  return {
    state: 'review',
    says:
      here?.label == null
        ? m.bench_stateReview()
        : m.bench_stateAt({ step: stageWord(here, listed) }),
  }
}

export function ClaimHead({
  review,
  history,
  window,
  now,
  onCourse,
  children,
}: {
  review: ReviewDto
  history: HistoryDto | undefined
  window: ReviewWindow
  now: number
  /** shows how it came to be here again */
  onCourse: () => void
  /** what stands at its end in the hand: its papers */
  children?: ReactNode
}) {
  const facts = useClaimFacts(review, history, window, now)
  const { state, says } = useStanding(review)
  const course = courseOf(review)
  const revisit = revisitOf(review)
  const answered = review.supplements.some((ask) => ask.status === 'answered')
  return (
    <div data-arrives="" {...stylex.props(styles.head)}>
      <ClaimRing
        state={state}
        course={course}
        size={56}
        words={m.bench_steps({ at: Math.min(course.done + 1, course.total), of: course.total })}
        label={says}
      />
      <div {...stylex.props(styles.names)}>
        <div {...stylex.props(styles.line)}>
          <h1 tabIndex={-1} data-testid="bench-title" {...stylex.props(styles.title)}>
            <ClaimName name={review.name} question={review.itemTitle} />
          </h1>
          {review.roundNo > 1 && (
            <button
              type="button"
              title={m.bench_roundHint()}
              onClick={onCourse}
              {...stylex.props(styles.tag, styles.turn)}
            >
              {m.claims_roundNo({ no: review.roundNo })}
            </button>
          )}
          {review.state === 'active' && answered && (
            <span {...stylex.props(styles.tag)}>{m.queue_sortAdded()}</span>
          )}
          {revisit !== null && (
            <span {...stylex.props(styles.tag, styles.tagWarm)}>
              {(revisit === 'appeal' ? m.queue_sortAppeal : m.queue_sortReopened)()}
            </span>
          )}
        </div>
        <div {...stylex.props(styles.whose)}>
          <span
            data-testid="bench-state"
            data-state={review.state}
            {...stylex.props(styles.state, state === 'todo' && styles.due)}
          >
            {says}
          </span>
          <span {...stylex.props(styles.who)}>{review.participantName}</span>
          <span
            title={review.unitPath.map((unit) => unit ?? m.review_unitGone()).join(' / ')}
            {...stylex.props(styles.quiet)}
          >
            {review.unitName}
          </span>
          {review.businessNo !== null && (
            <span {...stylex.props(styles.quiet, styles.number)}>{review.businessNo}</span>
          )}
        </div>
      </div>
      <dl {...stylex.props(styles.facts)}>
        <Facts facts={facts} />
      </dl>
      {children}
    </div>
  )
}
