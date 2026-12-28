import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PlusIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Words } from '@qualy/ui/outline'
import { LoadFailure, useLoadFailure } from '@qualy/web-runtime'
import { AiKey } from '../kit/Sparkle.tsx'
import { PointRows } from '../points/PointRows.tsx'
import { listOf, POINTS_MOST, usePointLists } from '../points/use-points.ts'
import { DraftPoints } from './DraftPoints.tsx'
import type { Given } from './given.ts'
import { rowStyles } from './row-styles.ts'
import * as m from '#messages'

/** the points the claims of one question are judged by, besides those of the whole round */
export function PointsRow({ batchId, item, editable, assisted }: Given) {
  const { data, isError, error, refetch, isFetching } = usePointLists(batchId)
  const failure = useLoadFailure()
  const [adding, setAdding] = useState(false)
  const [drafting, setDrafting] = useState(false)
  const list = listOf(data, item.id)
  if (list === undefined) {
    return isError ? (
      <LoadFailure
        size="section"
        failure={failure.of(error)}
        onRetry={() => void refetch()}
        retrying={isFetching}
      />
    ) : (
      <Words w={220} />
    )
  }
  const many = list.points.length
  return (
    <>
      <PointRows
        narrow
        batchId={batchId}
        itemId={item.id}
        list={list}
        editable={editable}
        adding={adding}
        onAdded={() => setAdding(false)}
      />
      {!editable && many === 0 && <p {...stylex.props(rowStyles.quiet)}>{m.points_noneOwn()}</p>}
      {editable && !adding && many < POINTS_MOST && (
        <div {...stylex.props(rowStyles.keys, many > 0 && rowStyles.after)}>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setAdding(true)}
            data-testid="question-point-add"
          >
            <PlusIcon aria-hidden />
            {m.point_add()}
          </Button>
          {assisted && <AiKey onClick={() => setDrafting(true)}>{m.points_draft()}</AiKey>}
        </div>
      )}
      {drafting && (
        <DraftPoints batchId={batchId} item={item} list={list} onClose={() => setDrafting(false)} />
      )}
    </>
  )
}
