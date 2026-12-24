import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'
import { Skeleton } from '@qualy/ui/skeleton'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { VisuallyHidden } from '@qualy/ui/visually-hidden'
import { usePageNavigate } from '@qualy/web-runtime'
import * as m from '#messages'
import { UnreadDot } from '../entry/workspace/unread-dot.tsx'
import { SAID } from './feed.ts'
import type { ActivityItem } from './model.ts'
import { overviewStyles } from './styles.ts'
import { useClaimDoor } from './use-claim-door.ts'

// One thing that happened, and the outline of one while the feed is read.

// The batch's front page as one desk (§32.73, laid out to design 2a/2b):
// the page description says what stands on the desk, the body starts
// straight at the work, and the stage plan keeps to the side - a column
// beside the desk on a wide screen, a strip above it on a phone. The top
// bar already names the current stage, so the page does not say it twice.

const wide = '@media (min-width: 1024px)'

const styles = stylex.create({
  // A skeleton bar sits in a line box of the same font and height as its text.
  activityBoneSeat: {
    display: 'inline-flex',
    alignItems: 'center',
    minHeight: '1lh',
    maxWidth: '100%',
    verticalAlign: 'top',
  },
  feedRow: {
    display: 'grid',
    width: '100%',
    gridTemplateColumns: {
      default: 'minmax(0, 1fr)',
      [wide]: '3.25rem minmax(0, 1fr)',
    },
    columnGap: 20,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
    paddingInline: { default: 16, [wide]: 20 },
    paddingBlock: 12,
    textAlign: 'left',
  },
  feedRowOpenable: {
    cursor: 'pointer',
    transitionProperty: 'color, background-color',
    backgroundColor: {
      default: 'transparent',
      ':hover': `color-mix(in oklab, ${tokens.surfaceMuted} 60%, transparent)`,
    },
  },
  feedClockWide: {
    display: {
      default: 'none',
      [wide]: 'block',
    },
    paddingTop: 1,
    fontSize: 12,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  feedBody: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    gap: 6,
  },
  feedTitleLine: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'baseline',
    gap: 10,
  },
  feedTitleSeat: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 6,
  },
  feedTitle: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 14,
    fontWeight: 500,
  },
  feedLaneWord: {
    display: {
      default: 'none',
      [wide]: 'inline',
    },
    marginLeft: 'auto',
    flexShrink: 0,
    fontSize: 12,
    color: tokens.mutedForeground,
  },
  feedClockNarrow: {
    display: {
      default: 'inline',
      [wide]: 'none',
    },
    marginLeft: 'auto',
    flexShrink: 0,
    fontSize: 12,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  // the parts of one claim's identity, told apart by a rule rather than by
  // punctuation: a comma between two nouns reads as prose, and this is not
  feedIdentity: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    // the air on the near side of a rule; the far side is the crumb's own
    // gap, and the two together are what make it read as a separator rather
    // than as a stroke stuck to the word before it
    columnGap: 9,
    rowGap: 2,
    fontSize: 12,
    color: tokens.mutedForeground,
  },
  crumb: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 9,
  },
  crumbRule: {
    width: 1,
    height: 11,
    flexShrink: 0,
    backgroundColor: `color-mix(in oklab, ${tokens.mutedForeground} 35%, transparent)`,
  },
  feedSentence: {
    fontSize: 13,
    lineHeight: 1.625,
    color: tokens.mutedForeground,
  },
  feedQuote: {
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
    borderLeftWidth: 2,
    borderLeftStyle: 'solid',
    borderLeftColor: tokens.border,
    paddingLeft: 10,
    fontSize: 12,
    lineHeight: 1.625,
    textWrap: 'pretty',
    color: `color-mix(in oklab, ${tokens.foreground} 70%, transparent)`,
  },
  feedComment: {
    display: '-webkit-box',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 2,
    overflow: 'hidden',
  },
})

/** one thing that happened, and the way to the claim or the round it is about */
export function FeedRow({
  batchId,
  row,
  clock,
  fresh,
  lane,
}: {
  batchId: string
  row: ActivityItem
  clock: string
  /** the newest row of a claim whose outcome has not been read */
  fresh: boolean
  /** which of the reader's standings it speaks to, where they have two */
  lane: string | undefined
}) {
  const navigate = usePageNavigate()
  const openClaim = useClaimDoor(batchId)
  const sentence = SAID[row.perspective][row.kind]
  const who =
    (row.perspective === 'reviewer' ? row.subjectName : row.actorName) ?? m.activity_somebody()
  // the server already judged which rounds are still this reader's to open;
  // everything else is a plain line
  const openable = row.perspective === 'participant' || row.instanceId !== null
  // Kept as parts rather than joined into a sentence: these are coordinate
  // facts about one claim - the group, the question, the level - and a
  // separator between them is a rule, not a comma somebody has to read past.
  const identity = row.summary.filter((part) => part.value !== '').map((part) => part.value)
  return (
    <button
      type="button"
      data-kind={row.kind}
      data-perspective={row.perspective}
      data-unread={fresh || undefined}
      onClick={() => {
        if (row.perspective === 'participant') openClaim(row.itemId, row.entryId, 'detail')
        else if (row.instanceId !== null) {
          navigate('assessment/review-instance', {
            params: { batchId, instanceId: row.instanceId },
          })
        }
      }}
      {...stylex.props(styles.feedRow, openable && styles.feedRowOpenable)}
    >
      <FeedRowContents
        clock={clock}
        title={row.itemTitle}
        leading={
          fresh && (
            <>
              <UnreadDot />
              <VisuallyHidden>{m.entry_claimUnread()}</VisuallyHidden>
            </>
          )
        }
        lane={lane}
      >
        {identity.length > 0 && (
          <span {...stylex.props(styles.feedIdentity)}>
            {identity.map((part, at) => (
              <span key={part + String(at)} {...stylex.props(styles.crumb)}>
                {at > 0 && <span aria-hidden {...stylex.props(styles.crumbRule)} />}
                {part}
              </span>
            ))}
          </span>
        )}
        <span {...stylex.props(styles.feedSentence)}>{sentence?.({ who })}</span>
        {(row.reason !== null || row.comment !== null) && (
          <span {...stylex.props(styles.feedQuote)}>
            {row.reason !== null && <span>{row.reason}</span>}
            {row.comment !== null && (
              <span {...stylex.props(styles.feedComment)}>{row.comment}</span>
            )}
          </span>
        )}
      </FeedRowContents>
    </button>
  )
}

function FeedRowContents({
  clock,
  title,
  leading,
  lane,
  children,
  skeleton = false,
}: {
  clock: ReactNode
  title: ReactNode
  leading?: ReactNode
  lane?: ReactNode
  children: ReactNode
  skeleton?: boolean
}) {
  // Rows are buttons; placeholders are not interactive and hold block skeletons.
  const Seat = skeleton ? 'div' : 'span'
  return (
    <>
      <Seat {...stylex.props(styles.feedClockWide)}>{clock}</Seat>
      <Seat {...stylex.props(styles.feedBody)}>
        <Seat {...stylex.props(styles.feedTitleLine)}>
          <Seat {...stylex.props(styles.feedTitleSeat)}>
            {leading}
            <Seat {...stylex.props(styles.feedTitle)}>{title}</Seat>
          </Seat>
          {lane !== undefined && <Seat {...stylex.props(styles.feedLaneWord)}>{lane}</Seat>}
          <Seat {...stylex.props(styles.feedClockNarrow)}>{clock}</Seat>
        </Seat>
        {children}
      </Seat>
    </>
  )
}

function ActivityBone({ width, height = 10 }: { width: string; height?: number }) {
  return (
    <div {...stylex.props(styles.activityBoneSeat)}>
      <Skeleton width={width} height={height} radius={3} />
    </div>
  )
}

// The number of days and rows is not known yet. Preview a short feed without
// suggesting it already has a known page count or interactive controls.
const ACTIVITY_PREVIEW = [
  [
    { title: '8rem', identity: true, sentence: '9.5rem' },
    { title: '6.5rem', identity: false, sentence: '8rem' },
  ],
  [{ title: '9rem', identity: true, sentence: '10rem' }],
] as const

export function ActivitySkeleton({ mixed }: { mixed: boolean }) {
  return (
    <div {...stylex.props(overviewStyles.card)} aria-hidden data-testid="activity-bones">
      {ACTIVITY_PREVIEW.map((rows, day) => (
        <div key={day} {...stylex.props(overviewStyles.day)}>
          <div {...stylex.props(overviewStyles.strip)}>
            <div {...stylex.props(overviewStyles.stripWord)}>
              <ActivityBone width={day === 0 ? '2rem' : '4rem'} />
            </div>
            <div {...stylex.props(overviewStyles.stripAside)}>
              <ActivityBone width={day === 0 ? '3.25rem' : '2rem'} />
            </div>
          </div>
          {rows.map(({ title, identity, sentence }) => (
            <div key={title} {...stylex.props(styles.feedRow)}>
              <FeedRowContents
                skeleton
                title={<ActivityBone width={title} height={12} />}
                clock={<ActivityBone width="2.25rem" />}
                lane={mixed ? <ActivityBone width="2rem" /> : undefined}
              >
                {identity && (
                  <div {...stylex.props(styles.feedIdentity)}>
                    <ActivityBone width="3.25rem" />
                    <span {...stylex.props(styles.crumbRule)} />
                    <ActivityBone width="2.75rem" />
                  </div>
                )}
                <div {...stylex.props(styles.feedSentence)}>
                  <ActivityBone width={sentence} />
                </div>
              </FeedRowContents>
            </div>
          ))}
        </div>
      ))}
      <div {...stylex.props(overviewStyles.feedFoot)}>
        <ActivityBone width="6.5rem" />
      </div>
    </div>
  )
}
