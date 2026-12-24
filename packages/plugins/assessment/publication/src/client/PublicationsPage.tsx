'use client'
import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PlusIcon } from 'lucide-react'
import { BatchScreen } from '@qualy/plugin-assessment/client/round'
import {
  LoadFailure,
  useApiQuery,
  useLoadFailure,
  usePageQueryState,
  usePageQueryUpdate,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { Button } from '@qualy/ui/button'
import { Drill, type DrillMove } from '@qualy/ui/reveal'
import { pageNumber } from '@qualy/api-kit/schema'
import * as m from '#messages'
import { publicationApi } from './api.ts'
import { MakeDialog } from './manage/MakeDialog.tsx'
import { PublicationDetail } from './manage/PublicationDetail.tsx'
import { PublicationList } from './manage/PublicationList.tsx'
import { listRead } from './reads.ts'

// The publications of a round, for whoever administers it: which there are,
// making another, and one of them worked on a level down in the same page.
// The address says which, so the browser's back is the way out of it.

const styles = stylex.create({
  grow: {
    display: 'flex',
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
  },
  icon: { width: 15, height: 15 },
})

export default function PublicationsPage() {
  const [open] = usePageQueryState('publication', '', { history: 'push' })
  const [making, setMaking] = useState(false)
  return (
    <BatchScreen
      title={m.manage_title()}
      description={m.manage_hint()}
      requires="manage"
      banner={open === '' ? 'section' : 'open'}
      actions={
        <Button size="sm" data-testid="publication-new" onClick={() => setMaking(true)}>
          <PlusIcon aria-hidden {...stylex.props(styles.icon)} />
          {m.make_title()}
        </Button>
      }
    >
      {(batch) => (
        <Publications batchId={batch.id} open={open} making={making} onMaking={setMaking} />
      )}
    </BatchScreen>
  )
}

function Publications({
  batchId,
  open,
  making,
  onMaking,
}: {
  batchId: string
  open: string
  making: boolean
  onMaking: (making: boolean) => void
}) {
  const query = useApiQuery(publicationApi)
  const failures = useLoadFailure()
  const address = usePageQueryUpdate()
  const [page] = usePageQueryState('page')
  const list = useQuery(
    query.assessmentPublication.listPublications.queryOptions(listRead(batchId, pageNumber(page))),
  )
  // which way the screen last moved, worked out from where it was
  const [seen, setSeen] = useState(open)
  const move: DrillMove = (seen === '') === (open === '') ? 'none' : open === '' ? 'out' : 'in'
  if (seen !== open) setSeen(open)

  const failure = failures.subject(list)
  if (failure !== null) {
    return (
      <LoadFailure
        size="section"
        failure={failure}
        onRetry={() => void list.refetch()}
        retrying={list.isFetching}
      />
    )
  }
  const { total = 0, from = null, stages = [], canMake = true } = list.data ?? {}
  return (
    <>
      <Drill move={move} drillKey={open} className={stylex.props(styles.grow).className}>
        {open === '' ? (
          <PublicationList
            batchId={batchId}
            onOpen={(id) => address({ publication: id }, { history: 'push' })}
          />
        ) : (
          <PublicationDetail
            batchId={batchId}
            publicationId={open}
            from={from}
            stages={stages}
            onBack={() =>
              address({ publication: '', tab: '', person: '', preview: '' }, { history: 'push' })
            }
          />
        )}
      </Drill>
      {/* drawn anew each time it is opened, so it starts from what is so now */}
      {making && canMake && (
        <MakeDialog
          open
          batchId={batchId}
          count={total}
          from={from}
          stages={stages}
          onClose={() => onMaking(false)}
          onMade={({ id }) => {
            onMaking(false)
            address({ publication: id, tab: '' }, { history: 'push' })
          }}
        />
      )}
    </>
  )
}
