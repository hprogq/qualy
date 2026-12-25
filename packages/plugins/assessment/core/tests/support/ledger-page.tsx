import { useMemo } from 'react'
import { usePageNavigate, usePageQueryState, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { Button } from '@qualy/ui/button'
import { useParams } from 'react-router'
import { assessmentApi } from '../../src/client/api.ts'
import {
  type EntryDto,
  type FilingGateDto,
  type ItemDto,
  recordedOnly,
} from '../../src/client/entry/model.ts'
import { useMyEntriesQuery } from '../../src/client/entry/my-entries.ts'
import { filingShutOf } from '../../src/client/result/ledger.ts'
import { ResultLedger } from '../../src/client/result/ResultLedger.tsx'

// The ledger as a page of its own, with everything a page may ask of it: the
// account, what the stages keep shut, where another claim may be filed. The
// office's view of somebody and what was published of them show the same
// ledger with less; here it has all of it, and the whole window.
//
// Which claim a press would open is said in the address and on the page.

export function LedgerPage() {
  const batchId = useParams()['batchId']!
  const params = { batchId }
  const query = useApiQuery(assessmentApi)
  const navigate = usePageNavigate()
  const [detail, setDetail] = usePageQueryState('detail')
  const round = useQuery(query.assessment.getBatch.queryOptions({ params }))
  const result = useQuery(query.assessment.getMyResult.queryOptions({ params }))
  const items = useQuery(query.assessment.listItems.queryOptions({ params }))
  const mine = useQuery(useMyEntriesQuery(batchId))
  const plan = useQuery(query.assessment.getTimeline.queryOptions({ params }))
  const entries = useMemo(() => (mine.data?.entries ?? []) as readonly EntryDto[], [mine.data])
  const questions = useMemo(() => (items.data?.items ?? []) as readonly ItemDto[], [items.data])
  const gates = useMemo(() => (mine.data?.filing ?? []) as readonly FilingGateDto[], [mine.data])
  if (
    result.data === undefined ||
    round.data === undefined ||
    items.data === undefined ||
    mine.data === undefined
  )
    return null
  const addable = new Set(
    questions.flatMap((question) => {
      const gate = gates.find((one) => one.itemId === question.id)
      if (gate === undefined) return []
      const own = entries.filter(
        (entry) => entry.itemId === question.id && entry.status !== 'voided',
      )
      // a declaration kept as a draft is the one to hand on, not a second one
      const begun =
        question.itemType === 'declaration' && own.some(({ status }) => status === 'draft')
      // nor does the office's own question take one, whatever the stage allows
      const room =
        !recordedOnly(question) &&
        (question.maxEntries === null || own.length < question.maxEntries)
      return room && !begun && gate.create.state === 'available' ? [question.id] : []
    }),
  )
  const toEntries = (search?: Record<string, string>) =>
    navigate('assessment/batch-my-entries', { params, ...(search === undefined ? {} : { search }) })
  return (
    <div style={{ padding: '24px 24px 32px' }}>
      {detail !== '' && <p data-testid="opened">{detail}</p>}
      <ResultLedger
        result={result.data}
        items={questions}
        entries={entries}
        heading="我的成绩"
        reader="owner"
        closed={round.data.batch.status === 'archived' ? 'archived' : null}
        shut={filingShutOf(gates, plan.data?.timeline)}
        emptyAction={
          <Button variant="outline" size="sm" onClick={() => toEntries()}>
            我的申报
          </Button>
        }
        fold="claims"
        onEntryOpen={setDetail}
        addable={addable}
        onItemAdd={(open) => toEntries({ open })}
      />
    </div>
  )
}
