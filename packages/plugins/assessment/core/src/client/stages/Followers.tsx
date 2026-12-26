import { memo } from 'react'
import { UiSlot } from '@qualy/web-runtime'
import { type StageFollowerContext, stageFollowerSlot } from '../../surfaces.ts'
import type { Placed } from './arranging.ts'
import type { Stage } from './plan.ts'

const iso = (at: number | null) => (at === null ? null : new Date(at).toISOString())

const sameShown = (a: StageFollowerContext['shown'], b: StageFollowerContext['shown']) =>
  a.kind === b.kind &&
  (a.kind !== 'moved' || b.kind !== 'moved' || (a.from === b.from && a.until === b.until))

/**
 * What runs along with one stage, where the stage itself is shown.
 *
 * It is drawn again only when something about it is different. The chart is,
 * as soon as it wakes, while this may still be on its way: drawn anew before it
 * is there, it would give up its place and take its line along.
 */
export const Follower = memo(
  function Follower({
    batchId,
    stage,
    shown,
  }: {
    batchId: string
    stage: Stage
    shown: StageFollowerContext['shown']
  }) {
    return (
      <UiSlot
        token={stageFollowerSlot}
        context={{
          batchId,
          stageId: stage.id,
          from: iso(stage.at),
          until: iso(stage.until),
          shown,
        }}
      />
    )
  },
  (a, b) =>
    a.batchId === b.batchId &&
    a.stage.id === b.stage.id &&
    a.stage.at === b.stage.at &&
    a.stage.until === b.stage.until &&
    sameShown(a.shown, b.shown),
)

/** what runs along with the stages that move or go away, and so moves or goes with them */
export function Followers({
  batchId,
  stages,
  next,
}: {
  batchId: string
  stages: readonly Stage[]
  next: readonly Placed[]
}) {
  return stages.map((stage) => {
    const index = next.findIndex(({ id }) => id === stage.id)
    if (index === -1) {
      return <Follower key={stage.id} batchId={batchId} stage={stage} shown={{ kind: 'gone' }} />
    }
    const from = next[index]!.at
    const until = next[index + 1]?.at ?? null
    return from === stage.at && until === stage.until ? null : (
      <Follower
        key={stage.id}
        batchId={batchId}
        stage={stage}
        shown={{ kind: 'moved', from: iso(from), until: iso(until) }}
      />
    )
  })
}
