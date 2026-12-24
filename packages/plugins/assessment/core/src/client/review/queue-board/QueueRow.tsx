import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon } from 'lucide-react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import { SUMMARY_FIELDS_MOST } from '../../../entry/summary.ts'
import { type InboxItemDto, useQueueClock } from '../model.ts'
import type { Grouping } from './grouping.ts'
import { ANSWER_AREAS, queueStyles } from './styles.ts'

// One round waiting in the queue.

/** the room a row needs to lay its answers out as columns */
const ROWS_WIDE = '@container review-rows (min-width: 680px)'

/** the columns a row's parts stand in, shared by the head over the rows */
export const tracksOf = (count: number) =>
  [
    'minmax(9rem, 1.1fr)',
    ...['minmax(0, 1.3fr)', 'minmax(0, 1fr)', 'minmax(0, 1fr)'].slice(0, count),
    'min-content 7rem 14px',
  ].join(' ')

const styles = stylex.create({
  answersEmpty: { display: { default: 'none', [ROWS_WIDE]: 'contents' } },
  answerSeat: { display: { default: 'none', [ROWS_WIDE]: 'block' } },
  // where a round stands, as a small tinted label
  badge: {
    display: 'inline-flex',
    alignItems: 'center',
    height: 20,
    paddingInline: 7,
    borderRadius: 6,
    backgroundColor: tokens.surfaceMuted,
    color: tokens.surfaceMutedForeground,
    fontSize: 11.5,
    fontWeight: 500,
    whiteSpace: 'nowrap',
  },
  badgeWarn: {
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 16%, ${tokens.surface})`,
    color: tokens.warningForeground,
  },
  badgeOk: {
    backgroundColor: `color-mix(in oklab, ${tokens.success} 14%, ${tokens.surface})`,
    color: tokens.successForeground,
  },
})

/** what a round is besides waiting, said only where it is more than that */
const marksOf = (row: InboxItemDto) =>
  [
    row.route === 'escalation' && ('escalated' as const),
    row.roundNo > 1 && ('round' as const),
    row.supplemented && ('supplemented' as const),
  ].filter((mark) => mark !== false)

function RoundMarks({ row }: { row: InboxItemDto }) {
  return marksOf(row).map((mark) => (
    <span
      key={mark}
      data-testid="inbox-row-mark"
      data-mark={mark}
      {...stylex.props(
        styles.badge,
        mark === 'escalated' && styles.badgeWarn,
        mark === 'supplemented' && styles.badgeOk,
      )}
    >
      {mark === 'escalated'
        ? m.review_stateEscalated()
        : mark === 'round'
          ? m.review_stateRound({ round: row.roundNo })
          : m.review_markSupplemented()}
    </span>
  ))
}

/** The server supplies the item's summary, in configured order, with blanks. */
export const answersOf = (row: InboxItemDto) =>
  row.values.filter((pair) => pair.files === null).slice(0, SUMMARY_FIELDS_MOST)

export function QueueRow({
  row,
  grouping,
  headed,
  summaryCount,
  onOpen,
}: {
  row: InboxItemDto
  grouping: Grouping
  /** a head over the rows names the answers, so the row need not, where it is wide */
  headed: boolean
  summaryCount: number
  onOpen: () => void
}) {
  const clock = useQueueClock()
  const byPerson = grouping === 'person'
  const answers = answersOf(row)
  const marked = marksOf(row).length > 0
  const areas = answers.length > 0 ? ANSWER_AREAS : '"lead when"'
  return (
    <li {...stylex.props(queueStyles.subgrid, queueStyles.rowItem)}>
      <button
        type="button"
        data-testid="inbox-row"
        data-instance={row.instanceId}
        data-answers={answers.filter((pair) => pair.value !== '').length}
        onClick={onOpen}
        {...stylex.props(
          queueStyles.subgrid,
          queueStyles.row,
          queueStyles.rowAreas(areas),
          queueStyles.clearToolbar,
        )}
      >
        <span {...stylex.props(queueStyles.lead)}>
          <span {...stylex.props(queueStyles.leadLine)}>
            <span
              data-testid={byPerson ? undefined : 'inbox-row-name'}
              title={byPerson ? row.itemTitle : row.participantName}
              {...stylex.props(queueStyles.leadName)}
            >
              {byPerson ? row.itemTitle : row.participantName}
            </span>
            {!byPerson && row.businessNo !== null && (
              <span {...stylex.props(queueStyles.leadNote)}>{row.businessNo}</span>
            )}
          </span>
          {grouping === 'time' ? (
            <span {...stylex.props(queueStyles.leadSub)}>{row.itemTitle}</span>
          ) : (
            grouping === 'item' &&
            row.unitName !== null && (
              <span {...stylex.props(queueStyles.leadSub)}>{row.unitName}</span>
            )
          )}
        </span>
        {summaryCount > 0 && (
          <span {...stylex.props(queueStyles.answers, answers.length === 0 && styles.answersEmpty)}>
            {Array.from({ length: summaryCount }, (_, index) => {
              const pair = answers[index]
              return pair === undefined ? (
                <span key={index} aria-hidden {...stylex.props(styles.answerSeat)} />
              ) : (
                <span key={index} {...stylex.props(queueStyles.answer)}>
                  <span
                    {...stylex.props(
                      queueStyles.answerLabel,
                      headed && queueStyles.answerLabelHeaded,
                    )}
                  >
                    {pair.label}
                  </span>
                  <span
                    data-testid="inbox-row-value"
                    title={pair.value}
                    {...stylex.props(queueStyles.answerValue)}
                  >
                    {pair.value}
                  </span>
                </span>
              )
            })}
          </span>
        )}
        <span {...stylex.props(queueStyles.metadata)}>
          <span {...stylex.props(queueStyles.mark, !marked && styles.answerSeat)}>
            <RoundMarks row={row} />
          </span>
          <span {...stylex.props(queueStyles.when)}>{clock(row.submittedAt)}</span>
        </span>
        <ChevronRightIcon aria-hidden className={stylex.props(queueStyles.chevron).className} />
      </button>
    </li>
  )
}
