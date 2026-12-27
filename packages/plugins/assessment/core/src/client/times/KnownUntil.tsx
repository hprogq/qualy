import * as stylex from '@stylexjs/stylex'
import { useQuery } from '@qualy/web-runtime/query'
import { useApiQuery, usePageRouteParams } from '@qualy/web-runtime'
import { layout } from '@qualy/ui/theme/layout.stylex'
import type { PhaseGatedCode } from '../../permission-codes.ts'
import { assessmentApi } from '../api.ts'
import { stagesOf } from '../batch/flow.ts'
import { standingOf } from './acts.ts'
import { Until } from './Until.tsx'

// What a page of a round knows before anything of its own has been read. The
// frame around it is there already, and has read when each stage of the round
// begins and ends: until when the page is good for something is written at
// once, where it stands on the page itself, and is not one more line that
// comes in between the others.

const styles = stylex.create({
  hand: { paddingInline: layout.pageGutter },
  above: (room: number) => ({ paddingBlockStart: room }),
})

/** the same line the page has, in the round of the address */
export function KnownUntil({
  code,
  running = false,
}: {
  code: PhaseGatedCode
  /** the page says it only of a round that is not archived */
  running?: boolean
}) {
  const query = useApiQuery(assessmentApi)
  const { batchId } = usePageRouteParams('batchId')
  const { data } = useQuery({
    ...query.assessment.getBatch.queryOptions({ params: { batchId } }),
    enabled: running,
  })
  if (running && data?.batch.status === 'archived') return null
  return <Until batchId={batchId} code={code} />
}

/** as a line of its own, on a phone */
export function HandUntil({ code, room = 0 }: { code: PhaseGatedCode; room?: number }) {
  return (
    <div {...stylex.props(styles.hand, styles.above(room))}>
      <KnownUntil code={code} />
    </div>
  )
}

/** whether something may be done now, as far as the stages of the round say */
export const useOpenNow = (code: PhaseGatedCode): boolean => {
  const query = useApiQuery(assessmentApi)
  const { batchId } = usePageRouteParams('batchId')
  const { data } = useQuery({
    ...query.assessment.getTimeline.queryOptions({ params: { batchId } }),
    staleTime: 30_000,
  })
  return standingOf(code, stagesOf(data?.timeline ?? []), 0).here !== undefined
}
