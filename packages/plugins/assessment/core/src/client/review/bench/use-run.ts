import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { assessmentApi } from '../../api.ts'
import { runRead } from '../desk/run.ts'
import type { Sitting } from '../use-sitting.ts'
import { RUN_ROWS } from './run-rows.ts'

// The run the claim on the bench stands in: the claims the list was narrowed
// to, in its order, less those dealt with in this sitting - which the next
// reading leaves out and this one may still hold.

/** the claims of the sitting the run is asked to leave out */
const leftOut = (sitting: Sitting): readonly string[] =>
  sitting.log.slice(-100).map((one) => one.instanceId)

export const useRun = ({
  batchId,
  said,
  instanceId,
  sitting,
  live,
}: {
  batchId: string
  /** which claims it goes through, as the address says it */
  said: string
  instanceId: string
  sitting: Sitting
  live: boolean
}) => {
  const query = useApiQuery(assessmentApi)
  const list = useQuery({
    ...query.assessment.listReviewQueue.queryOptions(
      runRead(batchId, said, {
        focus: instanceId,
        exclude: leftOut(sitting),
        limit: RUN_ROWS,
      }),
    ),
    refetchInterval: live ? 60_000 : 30_000,
    // the stretch around the claim before stays until this one's is here
    placeholderData: (before) => before,
  })
  const page = list.data
  const rows = (page?.items ?? []).filter((row) => !sitting.decided.has(row.instanceId))
  /** how many still wait in it */
  const left = page === undefined ? 0 : page.total - (page.items.length - rows.length)
  const here = rows.findIndex((row) => row.instanceId === instanceId)
  const at = list.isPlaceholderData ? null : (page?.at ?? null)
  const before = at?.previousId ?? rows[here - 1]?.instanceId ?? null
  const after = at?.nextId ?? (here === -1 ? null : (rows[here + 1]?.instanceId ?? null))
  const first = rows.find((row) => row.instanceId !== instanceId)?.instanceId ?? null
  const start = page?.firstId === instanceId || page?.firstId == null ? first : page.firstId
  const handled = sitting.handled.length
  return {
    rows,
    left,
    read: page !== undefined,
    /** where the claim stands among all of the run, those dealt with first; null for one that is none of it */
    place:
      here === -1 && at === null
        ? null
        : {
            at:
              handled +
              (at === null
                ? ((page?.page ?? 1) - 1) * (page?.pageSize ?? RUN_ROWS) + here
                : at.place - 1),
            total: handled + left,
            before: before !== null,
            after: after !== null,
          },
    before,
    after,
    /** where the run goes on once this one is dealt with; null where that was the last */
    onwards: after ?? (sitting.decided.has(page?.firstId ?? '') ? first : start),
    /** everything in it is dealt with, and some of it here */
    done: page !== undefined && left <= 0 && sitting.log.length > 0,
  }
}
