import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import type { Message } from '@qualy/i18n-contract'
import { Badge } from '@qualy/ui/badge'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '../batch/when.ts'
import { ReviewTracking } from '../review/ReviewTracking.tsx'
import { useReviewTracking } from '../review/use-review-tracking.ts'
import { sourceLabelOf } from './source.ts'
import { voidedWithItem } from './claim-facts.ts'
import { type EntryDto, type ItemDto } from './model.ts'
import * as m from '#messages'

/** a settled claim with a round running on it is out with the reviewers again */
const contested = (entry: EntryDto): boolean =>
  entry.openRound?.origin === 'appeal' || entry.openRound?.origin === 'reopen'

// Where one claim stands, said once at the head of its drawer.
//
// A claim used to be described in pieces: a chip for its state, a card for
// what it was determined as, a notice for why it came back, and a separate
// answer to "who has it now". Each was right and none said what the reader
// asks first - what is happening to this, and what does that mean for me.
// This is that sentence, with the facts that back it under it: what it
// stands determined as, whose hands an open round is in, and whatever its
// host has to say about why it is waiting.
//
// The sentence is about standing, never about points. Whether an approved
// claim counts is the ledger's to say - a cap or a best-of rule can leave an
// approved claim out - so the only thing said about the score here is the
// one thing always true: what is not yet settled does not count.

const styles = stylex.create({
  card: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    borderRadius: tokens.radiusLg,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    backgroundColor: tokens.surfaceMuted,
    paddingInline: 16,
    paddingBlock: 14,
  },
  // waiting on its owner, in the amber the workspace uses for it
  cardWaits: {
    borderColor: `color-mix(in oklab, ${tokens.warning} 30%, ${tokens.border})`,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 12%, ${tokens.background})`,
  },
  head: { display: 'flex', flexDirection: 'column', gap: 2 },
  titleRow: { display: 'flex', alignItems: 'baseline', gap: 8 },
  title: { margin: 0, minWidth: 0, fontSize: 14, fontWeight: 600, textWrap: 'pretty' },
  titleWaits: { color: tokens.warningForeground },
  spacer: { flexGrow: 1, flexShrink: 1, flexBasis: '0%' },
  aside: { flexShrink: 0, fontSize: 12, whiteSpace: 'nowrap', color: tokens.mutedForeground },
  detail: {
    margin: 0,
    fontSize: 13,
    lineHeight: 1.625,
    textWrap: 'pretty',
    color: tokens.mutedForeground,
  },
  part: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: `color-mix(in oklab, ${tokens.foreground} 8%, transparent)`,
    paddingTop: 12,
  },
  partHead: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  partTitle: { margin: 0, fontSize: 13, fontWeight: 600 },
  sourceBadge: { backgroundColor: tokens.background },
  values: {
    display: 'grid',
    gridTemplateColumns: 'auto minmax(0, 1fr)',
    columnGap: 16,
    rowGap: 6,
    margin: 0,
  },
  valueRow: { display: 'contents' },
  valueLabel: { fontSize: 13, color: tokens.mutedForeground, whiteSpace: 'nowrap' },
  valueText: { margin: 0, fontSize: 13.5, fontWeight: 500, overflowWrap: 'anywhere' },
  quiet: { margin: 0, fontSize: 13, color: tokens.mutedForeground },
  stale: { margin: 0, fontSize: 12, color: tokens.warningForeground },
  due: {
    margin: 0,
    fontSize: 13.5,
    lineHeight: '20px',
    fontWeight: 500,
    color: tokens.warningForeground,
    fontVariantNumeric: 'tabular-nums',
  },
})

/** what a claim stands determined as, in a shape both of its readers can supply */
export interface DeterminationView {
  readonly source: string
  /** who settled it and when, as one line */
  readonly byline: string
  readonly byPanel: boolean
  readonly rows: readonly { readonly id: string; readonly label: string; readonly text: string }[]
  /** said in place of the rows where there are none to show */
  readonly emptyNote: string | null
  /** it judged an earlier version than the one now filed */
  readonly stale: boolean
}

type EntryStatusKey =
  | 'draft'
  | 'revising'
  | 'in-review'
  | 'awaiting-supplement'
  | 'appealing'
  | 'reopened'
  | 'returned'
  | 'rejected'
  | 'approved'
  | 'redetermined'
  | 'direct'
  | 'recorded'
  | 'record-overturned'
  | 'record-revoked'
  | 'abandoned'
  | 'voided-with-item'

interface StatusWords {
  readonly key: EntryStatusKey
  readonly title: Message
  readonly detail: string | null
  /** waiting on the claim's owner, which is the one state drawn in amber */
  readonly waits: boolean
  /** what to call the determination shown under it */
  readonly determination: Message
}

/**
 * What a claim counts for, as the line it is listed under says it: the same
 * figure and the same reading, so the card and the list never disagree.
 */
export interface EntryWorth {
  /** the figure, two places; null where nothing is known yet */
  readonly amount: string | null
  /** counted now, taken off, counted once approved, or not counted at all */
  readonly as: 'counted' | 'deducted' | 'pending' | 'none'
}

/**
 * One claim's standing as a sentence and what follows from it.
 *
 * The round running now outranks the status: an appeal leaves the claim
 * standing where it stood (§32.21), so the status alone would say "approved"
 * all through the argument about whether it should be.
 *
 * The second line says what the standing means for the reader's score, with
 * the figure where the list has one. It never claims more than the list: a
 * cap or a best-of rule is the ledger's to apply, and "计入" here is the
 * line's own word for what it counts, not a promise about the total.
 */
function entryStatusOf(
  entry: EntryDto,
  item: ItemDto,
  determination: DeterminationView | null,
  worth: EntryWorth | null,
): StatusWords {
  const administrative = entry.source === 'record' || entry.source === 'import'
  const stands = determination !== null
  const amount = worth?.amount ?? null
  const say = (
    key: EntryStatusKey,
    title: Message,
    detail: string | null,
    more: { waits?: boolean; determination?: Message } = {},
  ): StatusWords => ({
    key,
    title,
    detail,
    waits: more.waits ?? false,
    determination: more.determination ?? m.status_determinationBefore,
  })
  // what a settled claim counts for, said the way its line says it
  const counted =
    amount === null
      ? null
      : worth?.as === 'deducted'
        ? m.status_deductedAmount({ amount: amount.replace(/^-/, '') })
        : worth?.as === 'counted'
          ? m.status_countedAmount({ amount })
          : null
  // a sentence in two forms: with the figure where the line has one
  const either = (plain: () => string, withAmount: (values: { amount: string }) => string) =>
    amount === null || worth?.as === 'none' ? plain() : withAmount({ amount })
  if (entry.status === 'voided') {
    return administrative
      ? say('record-revoked', m.status_revokedTitle, m.status_revokedDetail())
      : voidedWithItem(entry, item)
        ? say('voided-with-item', m.status_voidedWithItemTitle, m.status_voidedWithItemDetail())
        : say('abandoned', m.status_abandonedTitle, m.status_abandonedDetail())
  }
  if (entry.supplement !== null) {
    return say(
      'awaiting-supplement',
      m.status_supplementTitle,
      either(m.status_supplementDetail, m.status_supplementDetailAmount),
      { waits: true },
    )
  }
  if (contested(entry)) {
    const appeal = entry.openRound?.origin === 'appeal'
    // what holds while it is argued: the determination and what it counts
    // for, or the refusal that is being contested
    const holds = stands
      ? counted === null
        ? (appeal ? m.status_appealKeeps : m.status_reopenKeeps)()
        : (appeal ? m.status_appealKeepsAmount : m.status_reopenKeepsAmount)({ counted })
      : (appeal ? m.status_appealKeepsRefusal : m.status_reopenKeepsRefusal)()
    return say(
      appeal ? 'appealing' : 'reopened',
      appeal ? m.status_appealTitle : m.status_reopenTitle,
      holds,
      { determination: m.status_determinationStanding },
    )
  }
  if (entry.openRound !== null || entry.status === 'in_review') {
    return say(
      'in-review',
      m.status_inReviewTitle,
      either(m.status_inReviewDetail, m.status_inReviewDetailAmount),
    )
  }
  if (entry.status === 'needs_revision') {
    return say(
      'returned',
      m.status_returnedTitle,
      either(m.status_returnedDetail, m.status_returnedDetailAmount),
      { waits: true },
    )
  }
  if (entry.status === 'rejected') {
    return administrative
      ? say('record-overturned', m.status_overturnedTitle, m.status_overturnedDetail())
      : say('rejected', m.status_rejectedTitle, m.status_rejectedDetail())
  }
  const result = { determination: m.recognition_history }
  // the line's own word where the list says it counts for nothing: a cap or a
  // best-of rule left this one out, and the card must not say otherwise
  const settled =
    counted ?? (worth?.as === 'none' ? m.status_settledNotCounted() : m.status_settledCounts())
  // an administrative fact is settled the moment it is written, whatever
  // state the row carries for it
  if (administrative) {
    return say('recorded', m.status_recordedTitle, m.status_recordedDetail({ settled }), result)
  }
  if (entry.status === 'approved') {
    return determination?.source === 'redetermination'
      ? say(
          'redetermined',
          m.status_redeterminedTitle,
          m.status_redeterminedDetail({ settled }),
          result,
        )
      : determination?.source === 'system'
        ? say('direct', m.status_directTitle, m.status_directDetail({ settled }), result)
        : say('approved', m.status_approvedTitle, m.status_approvedDetail({ settled }), result)
  }
  // a draft with a round behind it exists because something was asked of it
  return entry.currentReviewInstanceId !== null
    ? say(
        'revising',
        m.status_revisingTitle,
        either(m.status_revisingDetail, m.status_revisingDetailAmount),
      )
    : say('draft', m.status_draftTitle, either(m.status_draftDetail, m.status_draftDetailAmount))
}

export function EntryStatusCard({
  entry,
  item,
  determination,
  worth = null,
  testId = 'entry-status',
  determinationTestId = 'entry-recognized',
  children,
}: {
  entry: EntryDto
  item: ItemDto
  determination: DeterminationView | null
  /** what the claim counts for, as its line in the list says it */
  worth?: EntryWorth | null
  testId?: string
  determinationTestId?: string
  /** why it is waiting, in the host's own blocks: the refusal, the open ask */
  children?: ReactNode
}) {
  const status = entryStatusOf(entry, item, determination, worth)
  const { moment } = useWhen()
  // until when its owner may act on it, and what follows if they do not
  const due = entry.supplement?.dueAt ?? entry.reviseBy
  const running = entry.openRound !== null
  const tracking = useReviewTracking(entry.id, running)
  const shown =
    determination !== null && (determination.rows.length > 0 || determination.emptyNote !== null)
  return (
    <section
      {...stylex.props(styles.card, status.waits && styles.cardWaits)}
      data-testid={testId}
      data-status={status.key}
      // the staff drawer has always been found by what the claim stands
      // determined as, so the card answers for that too
      {...(determination === null
        ? { 'data-state': 'none' }
        : { 'data-source': determination.source, 'data-by-panel': determination.byPanel })}
    >
      <div {...stylex.props(styles.head)}>
        <div {...stylex.props(styles.titleRow)}>
          <p {...stylex.props(styles.title, status.waits && styles.titleWaits)}>{status.title()}</p>
          <span {...stylex.props(styles.spacer)} />
          {tracking !== null && tracking.roundNo !== null && (
            <span {...stylex.props(styles.aside)}>
              {m.review_stateRound({ round: tracking.roundNo })}
            </span>
          )}
        </div>
        {status.detail !== null && (
          <p {...stylex.props(styles.detail)} data-testid="entry-status-detail">
            {status.detail}
          </p>
        )}
        {due !== null && (
          <p {...stylex.props(styles.due)} data-testid="entry-due" data-due={due}>
            {m.deadline_mine({
              at: moment(Date.parse(due)),
              ends: contested(entry) ? 'upheld' : 'refused',
            })}
          </p>
        )}
      </div>

      {children}

      {shown && (
        <div
          {...stylex.props(styles.part)}
          data-testid={determinationTestId}
          data-stale={determination.stale}
          data-by-panel={determination.byPanel}
        >
          <div {...stylex.props(styles.partHead)}>
            <p {...stylex.props(styles.partTitle)}>{status.determination()}</p>
            <Badge variant="outline" className={stylex.props(styles.sourceBadge).className}>
              {sourceLabelOf(determination.source)()}
            </Badge>
            <span {...stylex.props(styles.spacer)} />
            <span {...stylex.props(styles.aside)}>{determination.byline}</span>
          </div>
          {determination.rows.length > 0 ? (
            <dl {...stylex.props(styles.values)}>
              {determination.rows.map((row) => (
                <div key={row.id} {...stylex.props(styles.valueRow)} data-recognized={row.id}>
                  <dt {...stylex.props(styles.valueLabel)}>{row.label}</dt>
                  <dd {...stylex.props(styles.valueText)}>{row.text}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p {...stylex.props(styles.quiet)}>{determination.emptyNote}</p>
          )}
          {determination.stale && <p {...stylex.props(styles.stale)}>{m.recognition_stale()}</p>}
        </div>
      )}

      {tracking !== null && (
        <div {...stylex.props(styles.part)}>
          <ReviewTracking entryId={entry.id} />
        </div>
      )}
    </section>
  )
}
