import * as stylex from '@stylexjs/stylex'
import { Card } from '@qualy/ui/screen'
import { Skeleton } from '@qualy/ui/skeleton'
import { GroupColumns } from './GroupCard.tsx'
import { type Grouping, indexLabel } from './grouping.ts'
import { tracksOf } from './QueueRow.tsx'
import { ANSWER_AREAS, queueStyles } from './styles.ts'

// The outline of the queue while it is read.

const styles = stylex.create({
  boneTitle: { alignItems: 'center' },
  boneWhen: { justifyContent: 'flex-end' },
  boneRow: { cursor: 'default', backgroundColor: 'transparent' },
})

/** The skeleton uses the board's own card, tracks and compact row layout. */
export function QueueSkeleton({
  grouping,
  scoped,
  total,
}: {
  grouping: Grouping
  scoped: boolean
  total: number | undefined
}) {
  const byPerson = grouping === 'person'
  const cards = skeletonRowsOf(total, scoped)
  const preview = cards.reduce((sum, rows) => sum + rows, 0)
  return (
    <div aria-hidden {...stylex.props(queueStyles.board)}>
      <div {...stylex.props(queueStyles.body)}>
        <div {...stylex.props(queueStyles.index)}>
          <div {...stylex.props(queueStyles.indexHead, styles.boneTitle)}>
            {indexLabel(grouping)}
            <Skeleton width={12} height={8} />
          </div>
          <ul {...stylex.props(queueStyles.indexList)}>
            {['42%', '60%', '48%']
              .slice(0, scoped ? preview + 1 : cards.length + 1)
              .map((width, index) => (
                <li key={width}>
                  <div
                    {...stylex.props(
                      queueStyles.indexRow,
                      styles.boneRow,
                      (scoped ? index === 1 : index === 0) && queueStyles.indexRowOn,
                    )}
                  >
                    <div {...stylex.props(queueStyles.indexWords)}>
                      <div {...stylex.props(queueStyles.indexName, queueStyles.boneText)}>
                        <Skeleton width={width} height={10} />
                      </div>
                      {byPerson && index > 0 && (
                        <div {...stylex.props(queueStyles.indexNote, queueStyles.boneText)}>
                          <Skeleton width="72%" height={8} />
                        </div>
                      )}
                    </div>
                    <Skeleton width={10} height={9} />
                  </div>
                </li>
              ))}
          </ul>
        </div>
        <div {...stylex.props(queueStyles.list)}>
          <QueueSkeletonCards grouping={grouping} rowsPerCard={cards} />
        </div>
      </div>
    </div>
  )
}

// Keep the preview small, and don't draw more rows than the known total.
export function skeletonRowsOf(total: number | undefined, scoped: boolean): readonly number[] {
  const preview = Math.min(3, Math.max(1, total ?? 3))
  return scoped || preview === 1 ? [preview] : [1, preview - 1]
}

export function QueueSkeletonCards({
  grouping,
  rowsPerCard,
}: {
  grouping: Grouping
  rowsPerCard: readonly number[]
}) {
  const byPerson = grouping === 'person'
  const byItem = grouping === 'item'
  const summaryCount = 2
  return (
    <>
      {rowsPerCard.map((rows, index) => (
        <Card key={index} aria-hidden data-slot="review-group-placeholder">
          <div {...stylex.props(queueStyles.groupHead)}>
            <div {...stylex.props(queueStyles.groupTitle, styles.boneTitle)}>
              <div {...stylex.props(queueStyles.boneText)}>
                <Skeleton width={byItem ? 108 : 78} height={11} />
              </div>
              {byPerson && <Skeleton width={72} height={9} />}
            </div>
            {grouping !== 'time' && <Skeleton width={96} height={24} radius={6} />}
          </div>
          <div
            data-slot="review-group-table"
            {...stylex.props(queueStyles.table(tracksOf(summaryCount)))}
          >
            <GroupColumns grouping={grouping} summaryCount={summaryCount} pending />
            <ul {...stylex.props(queueStyles.subgrid, queueStyles.rows)}>
              {Array.from({ length: rows }, (_, row) => (
                <li key={row} {...stylex.props(queueStyles.subgrid, queueStyles.rowItem)}>
                  <div
                    {...stylex.props(
                      queueStyles.subgrid,
                      queueStyles.row,
                      queueStyles.rowAreas(ANSWER_AREAS),
                      styles.boneRow,
                    )}
                  >
                    <div {...stylex.props(queueStyles.lead)}>
                      <div {...stylex.props(queueStyles.leadLine)}>
                        <div {...stylex.props(queueStyles.leadName, queueStyles.boneText)}>
                          <Skeleton width={byPerson ? 78 : 46} height={11} />
                        </div>
                        {!byPerson && (
                          <div {...stylex.props(queueStyles.leadNote, queueStyles.boneText)}>
                            <Skeleton width={54} height={9} />
                          </div>
                        )}
                      </div>
                      {!byPerson && (
                        <div {...stylex.props(queueStyles.leadSub, queueStyles.boneText)}>
                          <Skeleton width={82} height={9} />
                        </div>
                      )}
                    </div>
                    <div {...stylex.props(queueStyles.answers)}>
                      {['76%', '51%'].map((width) => (
                        <div key={width} {...stylex.props(queueStyles.answer)}>
                          <div
                            {...stylex.props(
                              queueStyles.answerLabel,
                              queueStyles.boneText,
                              byItem && queueStyles.answerLabelHeaded,
                            )}
                          >
                            <Skeleton width="47%" height={8} />
                          </div>
                          <div {...stylex.props(queueStyles.answerValue, queueStyles.boneText)}>
                            <Skeleton width={width} height={10} />
                          </div>
                        </div>
                      ))}
                    </div>
                    <div {...stylex.props(queueStyles.metadata)}>
                      <div {...stylex.props(queueStyles.mark)}>
                        <Skeleton width={36} height={20} radius={6} />
                      </div>
                      <div
                        {...stylex.props(queueStyles.when, queueStyles.boneText, styles.boneWhen)}
                      >
                        <Skeleton width={72} height={9} />
                      </div>
                    </div>
                    <div {...stylex.props(queueStyles.chevron)} />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </Card>
      ))}
    </>
  )
}
