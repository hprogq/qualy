import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useList } from '@qualy/web-i18n'
import { Ring } from '@qualy/ui/ring'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '@qualy/web-runtime/when'
import { type ClaimState, ringOf } from '../../claims/model.ts'
import { spanWord } from '../../claims/words.ts'
import type { HistoryDto } from '../../claims/sheet/trail.ts'
import type { ReviewWindow } from '../review-window.ts'
import type { ReviewDto } from '../dto.ts'
import { courseOf, stageWord, standingAt } from './route.ts'
import { bench } from './widths.stylex.ts'
import * as m from '#messages'

// Which question the claim is on and at which step it stands, and how long it
// has waited there. Whose it is and what it says is on its lines, and said
// nowhere else.

const styles = stylex.create({
  what: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 15 },
  names: { minWidth: 0 },
  title: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'baseline',
    gap: 10,
    margin: 0,
    fontSize: { default: 16, [breakpoints.phone]: 18 },
    lineHeight: { default: '23px', [breakpoints.phone]: '26px' },
    fontWeight: 600,
    letterSpacing: '-0.005em',
    whiteSpace: 'nowrap',
    outline: 'none',
  },
  cut: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' },
  round: {
    display: { default: 'inline', [breakpoints.phone]: 'none' },
    flexShrink: 1,
    fontSize: 13,
    fontWeight: 400,
    letterSpacing: 'normal',
    color: tokens.mutedForeground,
  },
  step: {
    margin: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: { default: 13, [breakpoints.phone]: 15 },
    lineHeight: { default: '19px', [breakpoints.phone]: '22px' },
    color: tokens.surfaceMutedForeground,
  },
  waits: {
    display: { default: 'block', [bench.narrow]: 'none' },
    flexShrink: 0,
    fontSize: 13,
    lineHeight: '20px',
    textAlign: 'end',
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  span: { fontWeight: 600, color: tokens.foreground },
  due: { color: tokens.warningForeground },
  hand: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 13,
    paddingBlock: '4px 2px',
    paddingInline: layout.pageGutter,
  },
  factsUnder: {
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    columnGap: 12,
    margin: 0,
    paddingBlock: 14,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    color: tokens.surfaceMutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
})

const DAY = 86_400_000

interface Waits {
  /** how long it has waited, or how long there is left: a name and a figure */
  readonly name: string
  readonly span: string
  /** the moment that goes with it */
  readonly at: string
  /** it is nearly over */
  readonly soon: boolean
}

/** how long the claim has stood where it stands, or how long there is */
const useWaits = (
  review: ReviewDto,
  history: HistoryDto | undefined,
  window: ReviewWindow,
  now: number,
): Waits => {
  const when = useWhen()
  const at = (iso: string) => Date.parse(iso)
  const open = review.supplements.find((ask) => ask.status === 'open')
  if (open !== undefined)
    return open.dueAt === null
      ? {
          name: m.queue_waited(),
          span: spanWord(now - at(open.requestedAt)),
          at: m.bench_askedAt({ at: when.moment(at(open.requestedAt)) }),
          soon: false,
        }
      : {
          name: m.bench_factLeft(),
          span: at(open.dueAt) <= now ? m.queue_overdue() : spanWord(at(open.dueAt) - now),
          at: m.bench_dueAt({ at: when.until(at(open.dueAt)) }),
          soon: at(open.dueAt) - now < DAY,
        }
  const filed = m.bench_filedAt({ at: when.moment(at(review.submittedAt)) })
  if (review.state === 'completed' && review.completedAt !== null)
    return {
      name: m.bench_factDecided(),
      span: when.moment(at(review.completedAt)),
      at: filed,
      soon: false,
    }
  const waiting = history?.rounds.find((round) => round.roundNo === review.roundNo)?.waitingSince
  const closes = window.kind === 'closes' && window.at > now && window.at - now < DAY
  return {
    name: m.queue_waited(),
    span: spanWord(now - at(waiting ?? review.submittedAt)),
    // the end of the time there is to judge it is worth more than when it came, once it is near
    at: closes ? m.bench_closesAt({ at: when.until(window.at) }) : filed,
    soon: closes,
  }
}

interface WaitsProps {
  review: ReviewDto
  history: HistoryDto | undefined
  window: ReviewWindow
  now: number
}

export function ClaimWaits({ review, history, window, now }: WaitsProps) {
  const { name, span, at, soon } = useWaits(review, history, window, now)
  return (
    <div data-testid="bench-waits" {...stylex.props(styles.waits)}>
      <div>
        {name} <b {...stylex.props(styles.span)}>{span}</b>
      </div>
      <div {...stylex.props(soon && styles.due)}>{at}</div>
    </div>
  )
}

/** the same where the head has no room for it, over the course it belongs to */
export function ClaimFacts({ review, history, window, now }: WaitsProps) {
  const { name, span, at, soon } = useWaits(review, history, window, now)
  return (
    <div {...stylex.props(styles.factsUnder)}>
      <span>
        {name} <b {...stylex.props(styles.span)}>{span}</b>
      </span>
      <span {...stylex.props(soon && styles.due)}>{at}</span>
    </div>
  )
}

/** how the round stands, as the ring and the word under the question say it */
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
    says: here === undefined ? m.bench_stateReview() : stageWord(here, listed),
  }
}

/**
 * How far it has come, as whoever judges it has it: the steps behind it are
 * passed, and the one it stands at is theirs.
 */
const pathLook = (state: ClaimState, course: ReturnType<typeof courseOf>) => {
  const look = ringOf(state, course)
  return state !== 'review' && state !== 'todo'
    ? look
    : {
        ...look,
        pieces: look.pieces.map((tone) =>
          tone === 'ink' ? 'settled' : tone === 'past' ? 'ink' : tone,
        ),
      }
}

/** the question and the step, with the ring of how far it has come */
export function ClaimTitle({
  review,
  round,
  path,
}: {
  review: ReviewDto
  /** the round it is in */
  round: string
  /** the groups its question stands in, and the question */
  path?: string
}) {
  const { state, says } = useStanding(review)
  const course = courseOf(review)
  const look = pathLook(state, course)
  return (
    <div {...stylex.props(styles.what)}>
      <Ring
        {...look}
        size={38}
        label={says}
        {...(look.mark === undefined &&
          !look.faint && {
            words: m.bench_steps({
              at: Math.min(course.done + 1, course.total),
              of: course.total,
            }),
          })}
      />
      <div {...stylex.props(styles.names)}>
        <h1 tabIndex={-1} data-testid="bench-title" title={path} {...stylex.props(styles.title)}>
          <span {...stylex.props(styles.cut)}>{review.itemTitle}</span>
          <span {...stylex.props(styles.cut, styles.round)}>{round}</span>
        </h1>
        <p data-testid="bench-state" data-state={review.state} {...stylex.props(styles.step)}>
          {says}
        </p>
      </div>
    </div>
  )
}

/** the same in the hand, with the papers at its end */
export function HandTitle({
  review,
  round,
  children,
}: {
  review: ReviewDto
  round: string
  children?: ReactNode
}) {
  return (
    <div data-arrives="" {...stylex.props(styles.hand)}>
      <ClaimTitle review={review} round={round} />
      {children}
    </div>
  )
}
