import { type ReactNode, useMemo } from 'react'
import { useEnters } from '@qualy/ui/use-enters'
import { useApiQuery, usePageNavigate, usePageRouteParams } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { assessmentApi } from '../api.ts'
import { BatchZone } from '../batch/BatchZone.tsx'
import { type FlowStage, stagesOf } from '../batch/flow.ts'
import { OVERVIEW_FRESH_MS, overviewReads } from '../overview-reads.ts'
import type { BatchDto } from '../phase/model.ts'
import { useStand } from '../times/stand.ts'
import { StageNow, StageNowOutline } from './StageNow.tsx'
import { TimeSide, TimeSideOutline } from './TimeSide.tsx'

// Where the round is, before anything that waits on the reader is here. The
// frame around the page has read the round and its stages for its own head, so
// the first things the page says are said at once: the stage, and the time.

interface Known {
  readonly batch: BatchDto
  readonly stages: readonly FlowStage[]
}

/** what stands in the outline once the frame knows it, and what does until then */
function Knowing({
  outline,
  children,
}: {
  outline: ReactNode
  children: (known: Known) => ReactNode
}) {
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
  if (round === undefined || plan === undefined) return outline
  return (
    <BatchZone zone={round.batch.timezone}>{children({ batch: round.batch, stages })}</BatchZone>
  )
}

function Said({ batch, stages }: Known) {
  const navigate = usePageNavigate()
  const enters = useEnters()
  const stand = useStand(stages, batch.status)
  const note = batch.descriptionMd?.trim() ?? ''
  return (
    <StageNow
      stages={stages}
      stand={stand}
      note={note === '' ? null : { text: note, drawn: undefined }}
      comes={enters}
      onFile={
        batch.capabilities.personal
          ? () => navigate('assessment/batch-my-entries', { params: { batchId: batch.id } })
          : null
      }
    />
  )
}

export function KnownStage() {
  return <Knowing outline={<StageNowOutline />}>{(known) => <Said {...known} />}</Knowing>
}

function Told({ batch, stages }: Known) {
  const enters = useEnters()
  const stand = useStand(stages, batch.status)
  return <TimeSide stages={stages} stand={stand} comes={enters} />
}

export function KnownTime() {
  return <Knowing outline={<TimeSideOutline />}>{(known) => <Told {...known} />}</Knowing>
}
