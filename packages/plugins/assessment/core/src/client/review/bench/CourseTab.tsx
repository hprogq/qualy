import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon } from 'lucide-react'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLocale } from '@qualy/web-i18n'
import { recognitionRows, type RecognitionSnapshot } from '../../entry/recognition-values.ts'
import type { HistoryDto, TrailRow } from '../../claims/sheet/trail.ts'
import { TrailList } from '../../claims/sheet/TrailList.tsx'
import { ReviewersNamed } from '../../claims/sheet/WhoseTurn.tsx'
import { useWhen } from '@qualy/web-runtime/when'
import { Long } from '../../claims/Long.tsx'
import type { ReviewDto } from '../dto.ts'
import type { Hints } from './hints.ts'
import { AnswerLine, type ShowSpots } from './HintMarks.tsx'
import type { WhyHere } from './why-here.ts'
import * as m from '#messages'

// How the claim came to stand here, round by round, with what only whoever
// judges it is told: what every member of a sitting said, and what a step
// before this one determined it as.

const styles = stylex.create({
  tab: { paddingBlockStart: 8, paddingBlockEnd: 16 },
  // ---- what brought it here, before the course of it ----
  why: {
    marginBlockStart: 8,
    marginBlockEnd: 8,
    paddingBlock: 12,
    paddingInline: 14,
    borderRadius: 12,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 9%, ${tokens.surface})`,
    boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${tokens.warning} 30%, transparent)`,
  },
  whyHead: { display: 'flex', alignItems: 'baseline', gap: 12, fontWeight: 600 },
  whyAt: {
    flexShrink: 0,
    marginInlineStart: 'auto',
    fontSize: 12.5,
    fontWeight: 400,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  whySays: { marginBlockStart: 4 },
  whyFoot: {
    marginBlockStart: 6,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
  },
  vote: {
    marginBlockStart: 6,
    paddingBlock: 8,
    paddingInline: 12,
    borderRadius: 9,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: '20px',
    backgroundColor: tokens.surfaceMuted,
  },
  voteHead: { display: 'flex', gap: 10 },
  voter: { fontWeight: 500 },
  quiet: { color: tokens.surfaceMutedForeground, textWrap: 'pretty', overflowWrap: 'anywhere' },
  key: {
    display: 'inline-flex',
    minHeight: { default: 26, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 4,
    padding: 0,
    fontSize: 13,
    color: tokens.surfaceMutedForeground,
    borderRadius: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  glyph: { width: 13, height: 13, color: tokens.mutedForeground },
  turned: { transform: 'rotate(180deg)' },
  values: {
    margin: 0,
    marginBlockStart: 2,
    paddingBlock: 4,
    paddingInline: 12,
    borderRadius: 9,
    fontSize: 13,
    backgroundColor: tokens.surfaceMuted,
  },
  value: { display: 'flex', minHeight: 26, alignItems: 'center', gap: 12 },
  name: { flexShrink: 0, maxWidth: '50%', color: tokens.mutedForeground },
  says: { minWidth: 0, margin: 0, marginInlineStart: 'auto', textAlign: 'end' },
})

/** what a judgment determined the claim as, a press away */
function DeterminedThen({
  snapshot,
  why,
}: {
  snapshot: RecognitionSnapshot
  /** why it was something else than was put to whoever judged it */
  why: string | null
}) {
  const locale = useLocale()
  const [open, setOpen] = useState(false)
  const rows = recognitionRows(snapshot, locale)
  if (rows.length === 0) return null
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        {...stylex.props(styles.key)}
      >
        {m.bench_determinedThen()}
        <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph, open && styles.turned)} />
      </button>
      {open && (
        <dl {...stylex.props(styles.values)}>
          {rows.map((row) => (
            <div key={row.id} {...stylex.props(styles.value)}>
              <dt {...stylex.props(styles.name)}>{row.label}</dt>
              <dd {...stylex.props(styles.says)}>{row.text}</dd>
            </div>
          ))}
          {why !== null && (
            <div {...stylex.props(styles.quiet)}>{m.queue_adjustedFor({ why })}</div>
          )}
        </dl>
      )}
    </>
  )
}

/** what somebody disputes, or wants looked at again: it is read before anything else */
function Why({ why, children }: { why: WhyHere; children: ReactNode }) {
  const when = useWhen()
  return (
    <section data-testid="bench-why" data-why={why.kind} {...stylex.props(styles.why)}>
      <div {...stylex.props(styles.whyHead)}>
        {why.title}
        <span {...stylex.props(styles.whyAt)}>{when.moment(Date.parse(why.at))}</span>
      </div>
      {why.says.map((said) => (
        <div key={said} {...stylex.props(styles.whySays)}>
          <Long text={said} lines={8} room={22} />
        </div>
      ))}
      {why.foot !== null && (
        <div {...stylex.props(styles.whyFoot)}>
          <Long text={why.foot} lines={4} room={23} />
        </div>
      )}
      {children}
    </section>
  )
}

export function CourseTab({
  review,
  history,
  why,
  hints,
  onShow,
}: {
  review: ReviewDto
  history: HistoryDto
  why: WhyHere | null
  hints: Hints | null
  onShow: ShowSpots
}) {
  // a claim handed in again says so by its course alone: what was wrong with
  // it and what was changed stand one under the other there
  const above = why === null || why.kind === 'again' ? null : why
  // whom it waits for besides the reader, where this step is told apart from those to come
  const here = [...review.chain.normal, ...review.chain.escalation].find(
    (one) => one.id === review.chain.stageId,
  )
  /** whether the material answers what was said in an event, or for a piece asked for then */
  const answered = (wordId: string | undefined) => {
    const hint = wordId === undefined ? undefined : hints?.answer(wordId)
    return hint === undefined ? null : <AnswerLine hint={hint} onShow={onShow} />
  }
  const more = (row: TrailRow) => (
    <>
      {answered(row.key)}
      {judgedThen(row)}
    </>
  )
  const judgedThen = ({ key, mark, judged }: TrailRow) => {
    if (mark === 'now') return <ReviewersNamed names={here?.reviewers ?? []} />
    if (judged === null) return null
    const event = review.events.find((one) => one.at === judged.at && one.kind === judged.kind)
    if (event === undefined) {
      // a round before this one: what it came to stands with the claim
      const stood = history.recognitions?.find((one) => one.reviewEventId === key)
      return stood === undefined ? null : <DeterminedThen snapshot={stood} why={null} />
    }
    const stage = [...review.chain.normal, ...review.chain.escalation].find(
      (one) => one.id === judged.stageId,
    )
    return (
      <>
        {(stage?.opinions ?? []).map((opinion, index) => (
          <div key={index} data-testid="course-vote" {...stylex.props(styles.vote)}>
            <div {...stylex.props(styles.voteHead)}>
              <span {...stylex.props(styles.voter)}>{opinion.who ?? m.bench_someReviewer()}</span>
              <span {...stylex.props(styles.quiet)}>
                {(opinion.decision === 'approve'
                  ? m.review_opinionApprove
                  : m.review_opinionReject)()}
              </span>
            </div>
            {[opinion.reason, opinion.comment]
              .filter((one) => one !== null && one !== '')
              .map((one) => (
                <div key={one} {...stylex.props(styles.quiet)}>
                  {one}
                </div>
              ))}
          </div>
        ))}
        {event.recognition !== undefined && (
          <DeterminedThen snapshot={event.recognition} why={event.recognition.reason} />
        )}
      </>
    )
  }
  return (
    <div data-testid="bench-course" {...stylex.props(styles.tab)}>
      {above !== null && (
        <Why why={above}>
          {answered(
            history.rounds
              .flatMap((round) => round.events)
              .find((event) => event.at === above.at && event.kind !== 'submitted')?.id,
          )}
        </Why>
      )}
      <TrailList history={history} office={null} whole toldAt={above?.at ?? null} more={more} />
    </div>
  )
}
