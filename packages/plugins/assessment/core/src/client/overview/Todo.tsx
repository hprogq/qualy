import * as stylex from '@stylexjs/stylex'
import { CheckIcon, ChevronRightIcon, RotateCwIcon } from 'lucide-react'
import { Skeleton } from '@qualy/ui/skeleton'
import { Spinner } from '@qualy/ui/spinner'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useList, useLocale } from '@qualy/web-i18n'
import { usePageNavigate } from '@qualy/web-runtime'
import * as m from '#messages'
import type { AdminAlerts } from '../batch/admin-alerts.ts'
import { useBatchZone } from '../batch/zone.ts'
import { clockOf } from './feed.ts'
import type { OverviewDto } from './model.ts'
import {
  adminRows,
  claimRows,
  DESK_LANES,
  LANE_WORD,
  reviewRows,
  type TodoRow,
  waitingOn,
} from './rows.ts'
import { overviewStyles } from './styles.ts'
import { useClaimDoor } from './use-claim-door.ts'

// What needs the reader's hand, and the way to each of it.

// The batch's front page as one desk (§32.73, laid out to design 2a/2b):
// the page description says what stands on the desk, the body starts
// straight at the work, and the stage plan keeps to the side - a column
// beside the desk on a wide screen, a strip above it on a phone. The top
// bar already names the current stage, so the page does not say it twice.

const wide = '@media (min-width: 1024px)'
const narrow = '@media (max-width: 1023.98px)'

const styles = stylex.create({
  actions: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    order: { default: null, [narrow]: 1 },
  },
  actionsHead: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
  },
  actionsCount: {
    borderRadius: tokens.radiusMd,
    backgroundColor: tokens.surfaceMuted,
    paddingInline: 6,
    fontSize: 12,
    fontVariantNumeric: 'tabular-nums',
  },
  actionsSkeleton: {
    height: 64,
    width: '100%',
  },
  // what needs a hand sits a little proud of what merely happened
  cardRaised: {
    boxShadow: tokens.elevation2,
  },
  lane: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
  },
  laneRows: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
  },
  stripCount: {
    fontSize: 12,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  // the whole line is the way in; the verb inside is the same door with a
  // keyboard-reachable handle
  // No gap between the rows of a row: the lines under its name keep their
  // own distance, so a row with only a name has no empty line below it, and
  // the verb beside it sits level with the name instead of under nothing.
  todoRow: {
    display: 'grid',
    cursor: 'pointer',
    // the verb's column is a floor, not a ceiling: a verb longer than it in
    // another language widens its own row rather than spilling out of it
    gridTemplateColumns: {
      default: 'minmax(0, 1fr) auto',
      [wide]: 'minmax(0, 1fr) 3.5rem minmax(7rem, max-content)',
    },
    columnGap: { default: 12, [wide]: 20 },
    rowGap: 0,
    alignItems: 'center',
    borderTopWidth: { default: 1, ':first-child': 0 },
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
    paddingInline: { default: 16, [wide]: 20 },
    paddingBlock: { default: 14, [wide]: 16 },
    backgroundColor: {
      default: 'transparent',
      ':hover': `color-mix(in oklab, ${tokens.surfaceMuted} 60%, transparent)`,
    },
  },
  // two lines before it gives way: a row can be a sentence as well as a
  // question's name, and a column narrowed by the plan beside it cut the
  // sentence at its first clause
  todoWords: {
    gridColumnStart: 1,
    gridRowStart: 1,
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    minWidth: 0,
  },
  todoSubject: {
    display: '-webkit-box',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 2,
    minWidth: 0,
    overflow: 'hidden',
    fontSize: 14,
    fontWeight: 500,
    textWrap: 'pretty',
  },
  // a row with no time takes the time's column too, where there is one
  todoTimeless: {
    gridColumnEnd: { default: null, [wide]: 'span 2' },
  },
  // under the words on a phone, a column of its own on a wide desk
  todoAt: {
    gridColumnStart: { default: 1, [wide]: 2 },
    gridRowStart: { default: 2, [wide]: 1 },
    marginTop: { default: 4, [wide]: 0 },
    textAlign: { default: 'left', [wide]: 'right' },
    fontSize: 12,
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  todoDetail: {
    display: '-webkit-box',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 2,
    overflow: 'hidden',
    minWidth: 0,
    fontSize: 13,
    lineHeight: 1.625,
    textWrap: 'pretty',
    color: tokens.mutedForeground,
  },
  // The act at the end of its row at every width, level with the words: a
  // phone has room for a short verb beside them, and a verb on a line of its
  // own made every row two rows tall. The whole row answers a press as well,
  // so the button is the keyboard's handle more than the thumb's target.
  todoVerbSeat: {
    gridColumnStart: { default: 2, [wide]: 3 },
    gridRowStart: 1,
    display: 'flex',
    alignSelf: 'center',
    justifySelf: 'end',
  },
  todoVerbSeatWithTime: { gridRowEnd: { default: 'span 2', [wide]: 'auto' } },
  todoVerb: {
    display: 'inline-flex',
    cursor: 'pointer',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    height: { default: 32, [wide]: 36 },
    minWidth: { default: null, [wide]: '7rem' },
    paddingInline: { default: 12, [wide]: 16 },
    fontSize: 13,
    fontWeight: 500,
    whiteSpace: 'nowrap',
    borderRadius: { default: tokens.radiusMd, [wide]: tokens.radiusLg },
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    backgroundColor: {
      default: tokens.background,
      ':hover': `color-mix(in oklab, ${tokens.surfaceMuted} 60%, transparent)`,
    },
    transitionProperty: 'color, background-color',
  },
  todoVerbIcon: {
    width: 12,
    height: 12,
  },
  // one seat for the retry's mark and the spinner that replaces it, so the
  // button keeps its width while it asks
  todoVerbMark: {
    display: 'inline-flex',
    flexShrink: 0,
    width: 16,
    height: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todoVerbBusy: {
    cursor: 'progress',
    opacity: 0.7,
  },
})

/** what needs the reader's hand, grouped by the standing it speaks to */
export function Todo({
  batchId,
  desk,
  alerts,
  pending,
}: {
  batchId: string
  desk: OverviewDto | undefined
  alerts: AdminAlerts | null
  pending: boolean
}) {
  const navigate = usePageNavigate()
  const openClaim = useClaimDoor(batchId)
  const locale = useLocale()
  const zone = useBatchZone()
  // the desk's list fragments join in the reader's own punctuation
  const listJoin = useList()
  const rows = [
    ...claimRows(desk?.participant ?? null, {
      clock: (at) => clockOf(at, locale, zone),
      open: openClaim,
    }),
    ...reviewRows(desk?.reviewer ?? null, {
      listJoin,
      go: (search) => navigate('assessment/batch-reviews', { params: { batchId }, search }),
    }),
    ...(alerts === null
      ? []
      : adminRows(alerts, {
          listJoin,
          go: (page) => navigate(page, { params: { batchId } }),
        })),
  ]
  // grouped by the standing each row speaks to, each under its strip - one
  // standing as much as two: the strip is how the card reads, not a way of
  // telling two standings apart
  const groups = DESK_LANES.map((lane) => ({
    lane,
    rows: rows.filter((row) => row.lane === lane),
  })).filter((group) => group.rows.length > 0)
  // what waits on the reader, which a reading that failed is not
  const waiting = rows.filter(waitingOn).length

  return (
    <section data-count={waiting} {...stylex.props(styles.actions)}>
      <div {...stylex.props(styles.actionsHead)}>
        <h2 {...stylex.props(overviewStyles.sectionTitle)}>{m.overview_actionsTitle()}</h2>
        {waiting > 0 && <span {...stylex.props(styles.actionsCount)}>{waiting}</span>}
      </div>
      {pending ? (
        <Skeleton className={stylex.props(styles.actionsSkeleton).className} />
      ) : rows.length === 0 ? (
        <div data-testid="overview-clear" {...stylex.props(overviewStyles.clearCard)}>
          <span {...stylex.props(overviewStyles.clearMark)}>
            <CheckIcon aria-hidden className={stylex.props(overviewStyles.clearIcon).className} />
          </span>
          <p {...stylex.props(overviewStyles.clearWord)}>{m.overview_actionsNone()}</p>
        </div>
      ) : (
        <div
          {...stylex.props(overviewStyles.card, styles.cardRaised)}
          data-testid="overview-actions"
        >
          {groups.map((group) => {
            const count = group.rows.filter(waitingOn).length
            return (
              <div key={group.lane} {...stylex.props(styles.lane)}>
                {/* the standing each row speaks to, as a ruled strip inside the
                    card rather than a heading above a box of its own: two
                    standings are two parts of one desk, not two desks */}
                <div
                  {...stylex.props(overviewStyles.strip)}
                  data-testid="overview-lane"
                  data-lane={group.lane}
                  data-count={count}
                >
                  <span {...stylex.props(overviewStyles.stripWord)}>{LANE_WORD[group.lane]()}</span>
                  {count > 0 && <span {...stylex.props(styles.stripCount)}>{count}</span>}
                </div>
                <div {...stylex.props(styles.laneRows)}>
                  {group.rows.map((row) => (
                    <TodoLine key={row.key} row={row} />
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

/** one thing to do, and the way to it */
function TodoLine({ row }: { row: TodoRow }) {
  return (
    <div
      data-action={row.action}
      {...(row.count !== undefined ? { 'data-count': row.count } : {})}
      {...(row.items !== undefined ? { 'data-items': row.items.join(' ') } : {})}
      onClick={() => {
        if (!row.busy) row.go()
      }}
      {...stylex.props(styles.todoRow)}
    >
      <div {...stylex.props(styles.todoWords, row.at === null && styles.todoTimeless)}>
        <span {...stylex.props(styles.todoSubject)}>{row.subject}</span>
        {row.detail !== null && (
          <span data-part="detail" {...stylex.props(styles.todoDetail)}>
            {row.detail}
          </span>
        )}
      </div>
      {row.at !== null && <span {...stylex.props(styles.todoAt)}>{row.at}</span>}
      <span {...stylex.props(styles.todoVerbSeat, row.at !== null && styles.todoVerbSeatWithTime)}>
        {/* the row's own door with a handle for the keyboard: pressed, it
            goes once, not again as the row */}
        <button
          type="button"
          disabled={row.busy}
          aria-busy={row.busy || undefined}
          onClick={(event) => {
            event.stopPropagation()
            row.go()
          }}
          {...stylex.props(styles.todoVerb, row.busy && styles.todoVerbBusy)}
        >
          {/* asking again is not going somewhere: it wears the mark every
              other retry in the product wears, in front of its word, and a
              spinner while it asks */}
          {row.kind === 'retry' && (
            <span aria-hidden {...stylex.props(styles.todoVerbMark)}>
              {row.busy ? (
                <Spinner aria-hidden />
              ) : (
                <RotateCwIcon className={stylex.props(styles.todoVerbIcon).className} />
              )}
            </span>
          )}
          {row.verb}
          {row.kind !== 'retry' && (
            <ChevronRightIcon aria-hidden className={stylex.props(styles.todoVerbIcon).className} />
          )}
        </button>
      </span>
    </div>
  )
}
