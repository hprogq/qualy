import { lazy, type ReactNode, Suspense, useState } from 'react'
import { useApiQuery, useReadAhead } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { assessmentApi } from '../api.ts'
import { BatchZone } from '../batch/BatchZone.tsx'
import { stagesOf } from '../batch/flow.ts'
import { useStand } from '../times/stand.ts'
import type { Round } from './round.ts'

// The whole timetable of the round in front, for whoever wants more of it than
// the foot of the page says: the same window the pages of the round open. It
// has more to tell of each stage than this page was told, and reads that once
// it is asked for, or a moment before.

const TimesWindow = lazy(() => import('../times/TimesWindow.tsx'))

function Opened({ round, onClose }: { round: Round; onClose: () => void }) {
  const query = useApiQuery(assessmentApi)
  const plan = useQuery(
    query.assessment.getTimeline.queryOptions({ params: { batchId: round.id } }),
  )
  const stages = stagesOf(plan.data?.timeline ?? [])
  const stand = useStand(stages, round.status, round.timezone)
  if (plan.data === undefined) return null
  return (
    <BatchZone zone={round.timezone}>
      <TimesWindow open asked="last" stages={stages} stand={stand} onClose={onClose} />
    </BatchZone>
  )
}

export function RoundTimes({
  round,
  children,
}: {
  round: Round
  /** what opens it, with what it says while somebody is about to press it */
  children: (key: {
    readonly onClick: () => void
    readonly onPointerEnter: () => void
    readonly onFocus: () => void
    readonly 'aria-haspopup': 'dialog'
  }) => ReactNode
}) {
  const query = useApiQuery(assessmentApi)
  const readAhead = useReadAhead()
  const [open, setOpen] = useState(false)
  const ahead = () =>
    readAhead(query.assessment.getTimeline.queryOptions({ params: { batchId: round.id } }))
  return (
    <>
      {children({
        onClick: () => setOpen(true),
        onPointerEnter: ahead,
        onFocus: ahead,
        'aria-haspopup': 'dialog',
      })}
      {open && (
        <Suspense>
          <Opened round={round} onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  )
}
