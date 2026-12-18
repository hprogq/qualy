import * as stylex from '@stylexjs/stylex'
import { useList } from '@qualy/web-i18n'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ReviewerList } from './ReviewRoutes.tsx'
import { stagePlace, stageStaffingNote } from './stage-words.ts'
import { useReviewTracking } from './use-review-tracking.ts'
import * as m from '#messages'

// Where an open round stands and whose hands it is in, said in place.
//
// Rows of the claim's own status rather than a door to somewhere else: the
// answer is two lines, and a reader asking "who has this" should not have to
// open anything to be told. It draws nothing when the reader may not ask or
// when no round is open, so a settled claim carries no empty heading.

const styles = stylex.create({
  rows: {
    display: 'grid',
    gridTemplateColumns: 'auto minmax(0, 1fr)',
    columnGap: 16,
    rowGap: 6,
    margin: 0,
    fontSize: 13.5,
    lineHeight: 1.625,
  },
  row: { display: 'contents' },
  label: { color: tokens.mutedForeground, whiteSpace: 'nowrap' },
  value: { margin: 0, minWidth: 0, overflowWrap: 'anywhere' },
  name: { fontWeight: 500 },
  place: { display: 'block', fontSize: 12, color: tokens.mutedForeground },
  missing: { color: tokens.warningForeground },
})

export function ReviewTracking({ entryId }: { entryId: string }) {
  const listed = useList()
  const tracking = useReviewTracking(entryId)
  if (tracking === null) return null
  return (
    <dl {...stylex.props(styles.rows)} data-testid="review-tracking" data-state={tracking.state}>
      {tracking.stages.map((stage) => {
        const place = stagePlace(stage, listed)
        const unstaffed = stageStaffingNote(stage)
        return (
          <div key={`${stage.route}:${stage.id}`} {...stylex.props(styles.row)}>
            <div {...stylex.props(styles.row)}>
              <dt {...stylex.props(styles.label)}>{m.review_trackingStage()}</dt>
              <dd {...stylex.props(styles.value)} data-testid="review-tracking-stage">
                {/* the step by the name it was given; how it is staffed is the
                    administrator's business, said only where nobody named it */}
                <span {...stylex.props(styles.name)}>{stage.label ?? place}</span>
              </dd>
            </div>
            <div {...stylex.props(styles.row)}>
              <dt {...stylex.props(styles.label)}>{m.review_trackingWho()}</dt>
              <dd {...stylex.props(styles.value)} data-testid="review-tracking-who">
                {unstaffed !== null ? (
                  <span {...stylex.props(styles.missing)}>{unstaffed}</span>
                ) : (
                  <ReviewerList people={stage.reviewers} />
                )}
              </dd>
            </div>
          </div>
        )
      })}
    </dl>
  )
}
