import { useMemo } from 'react'
import { useApiQuery, usePageNavigate, usePageRouteParams } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { assessmentApi } from '../api.ts'
import { BatchZone } from '../batch/BatchZone.tsx'
import { type FlowStage, stagesOf } from '../batch/flow.ts'
import { OVERVIEW_FRESH_MS, overviewReads } from '../overview-reads.ts'
import type { BatchDto } from '../phase/model.ts'
import { useStand } from '../times/stand.ts'
import { StageNow, StageNowOutline } from './StageNow.tsx'

/**
 * Where the round is, before anything that waits on the reader is here. The
 * frame around the page has read the round and its stages for its own head, so
 * the first thing the page says is said at once.
 */
export function KnownStage() {
  const query = useApiQuery(assessmentApi)
  const { batchId } = usePageRouteParams('batchId')
  const { data: round } = useQuery({
    ...query.assessment.getBatch.queryOptions({ params: { batchId } }),
    staleTime: OVERVIEW_FRESH_MS,
  })
  const { data: plan } = useQuery({
    ...query.assessment.getTimeline.queryOptions(overviewReads(batchId).timeline),
    staleTime: OVERVIEW_FRESH_MS,
  })
  const stages = useMemo(() => stagesOf(plan?.timeline ?? []), [plan])
  if (round === undefined || plan === undefined) return <StageNowOutline />
  return (
    <BatchZone zone={round.batch.timezone}>
      <Said batch={round.batch} stages={stages} />
    </BatchZone>
  )
}

function Said({ batch, stages }: { batch: BatchDto; stages: readonly FlowStage[] }) {
  const navigate = usePageNavigate()
  const stand = useStand(stages, batch.status)
  const note = batch.descriptionMd?.trim() ?? ''
  return (
    <StageNow
      stages={stages}
      stand={stand}
      note={note === '' ? null : { text: note, drawn: undefined }}
      onFile={
        batch.capabilities.personal
          ? () => navigate('assessment/batch-my-entries', { params: { batchId: batch.id } })
          : null
      }
    />
  )
}
