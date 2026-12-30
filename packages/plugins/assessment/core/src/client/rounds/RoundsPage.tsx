'use client'

import { lazy, type ReactNode, Suspense, useEffect, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { keepPreviousData } from '@tanstack/react-query'
import { PlusIcon } from 'lucide-react'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { Nothing } from '@qualy/ui/nothing'
import { useIsBelow } from '@qualy/ui/use-mobile'
import {
  LoadFailure,
  useApiQuery,
  useLoadFailure,
  usePageHref,
  usePageNavigate,
  usePagesAhead,
  usePageQueryState,
  usePageQueryUpdate,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { assessmentApi } from '../api.ts'
import { useLayersAhead } from '../use-layers-ahead.ts'
import { Cuts, type GivenCuts } from './Broken.tsx'
import { RoundsHead, ViewSwitch } from './Head.tsx'
import { Paper } from './Paper.tsx'
import { AGAIN_MS, frontRead, listRead, orderText, roundsPlaceOf } from './reads.ts'
import { FEW, type FrontRounds, inFrontOf, NO_TABLE } from './round.ts'
import { RoundsDesk } from './RoundsDesk.tsx'
import { HandHead, RoundsHand } from './RoundsHand.tsx'
import { FrontOutline } from './RoundsOutline.tsx'
import { SeekRounds } from './SeekRounds.tsx'
import { fetchTable, type TableOfRounds, withTable } from './the-table.ts'
import { TheTable } from './TheTable.tsx'
import { type Drawn, drawnSaid, keepLayout, useDrawn } from './view.ts'
import * as m from '#messages'

// Every round somebody is in, works on or runs, and the way into one.
//
// The page is there to be left: it shows the round that calls for its reader
// most, on its own, with how long its stage has left and how much waits in it,
// and the others beside it. What it is that waits is the round's own front
// page to say. Somebody with many of them may have them as a table instead,
// which is remembered.

const styles = stylex.create({
  centre: { display: 'flex', flexGrow: 1, flexDirection: 'column', justifyContent: 'center' },
})

/** making another is for a few, and opens over the page: fetched once the page stands */
const fetchNewBatch = () => import('../NewBatchForm.tsx')
const NewBatchDialog = lazy(() =>
  fetchNewBatch().then((form) => ({ default: form.NewBatchDialog })),
)

const NONE: GivenCuts = {}
/** how long the page stands before the table is fetched for the press that may come */
const TABLE_LATER_MS = 1_500
const AS_EVER = drawnSaid(undefined)

const manyIn = ({ running, drafts, ended }: FrontRounds) =>
  running.total + drafts.total + ended.total

export default function RoundsPage({
  drawn = AS_EVER,
  cuts = NONE,
  table: given,
}: {
  /** how a server drew the page, and what it broke the names on it by */
  drawn?: Drawn
  cuts?: GivenCuts
  /** the table, where the page opens with it */
  table?: TableOfRounds
}) {
  const query = useApiQuery(assessmentApi)
  const failure = useLoadFailure()
  const navigate = usePageNavigate()
  const hand = useIsBelow(768)
  const [creating, setCreating] = useState(false)
  const [q] = usePageQueryState('q')
  const [status] = usePageQueryState('status')
  const [sort] = usePageQueryState('sort')
  const [page] = usePageQueryState('page')
  const write = usePageQueryUpdate()
  const place = roundsPlaceOf((key) => ({ q, status, sort, page })[key])
  const kept = useDrawn(drawn)
  // An address that says where in the table it leads to leads there. What it
  // says may all be taken away again in the table, which is no wish to leave it.
  const [used, setUsed] = useState(false)
  const listed = !hand && (place.listed || used || kept.view === 'list')

  const front = useQuery({
    ...query.assessment.frontRounds.queryOptions(frontRead('')),
    enabled: !listed,
    refetchInterval: AGAIN_MS,
  })
  const found = useQuery({
    ...query.assessment.frontRounds.queryOptions(frontRead(place.q)),
    enabled: !listed && place.q !== '',
    // the last answer stays until there is one to the next words, and all of
    // them, which were there before anything was looked for, are no answer
    placeholderData: (before) => (before === front.data ? undefined : before),
  })
  const table = useQuery({
    ...query.assessment.listRounds.queryOptions(listRead(place)),
    enabled: listed,
    refetchInterval: AGAIN_MS,
    placeholderData: keepPreviousData,
  })
  // a stage that ends while the page is open leaves the round in another
  const next = nextEndOf(front.data)
  const { refetch } = front
  useEffect(() => {
    if (next === null) return
    const wait = next - Date.now()
    // the round is moved on a moment after its stage ends, and a timer holds no longer than this
    if (wait > 86_400_000) return
    const timer = setTimeout(() => void refetch(), Math.max(1_000, wait + 800))
    return () => clearTimeout(timer)
  }, [next, refetch])

  // how it is laid out by them is what stands for it the next time it is waited for
  const known = listed ? table.data : front.data
  const many =
    known === undefined
      ? undefined
      : 'statusCounts' in known
        ? known.statusCounts.active + known.statusCounts.draft + known.statusCounts.archived
        : manyIn(known)
  const creates = known?.capabilities.create
  // a search leaves fewer of them in the table than there are
  const whole = !listed || place.q === ''
  useEffect(() => {
    if (many === undefined || creates === undefined || !whole) return
    keepLayout({ beside: many - 1 > FEW ? 'side' : Math.max(0, many - 1), creates })
  }, [many, creates, whole])

  const inTable = (changes: Record<string, string>) => {
    setUsed(true)
    write(changes)
  }
  const create = creates === true
  const mayCreate = useLayersAhead(create, fetchNewBatch, creating)
  // a page with many of them may be asked for the table next
  const offered = !listed && many !== undefined && many > NO_TABLE
  useEffect(() => {
    if (!offered) return
    const later = setTimeout(() => void fetchTable(), TABLE_LATER_MS)
    return () => clearTimeout(later)
  }, [offered])
  const onNew = create ? () => setCreating(true) : undefined
  const newKey = onNew !== undefined && (
    <Button variant="outline" data-testid="new-round" onClick={onNew}>
      <PlusIcon aria-hidden />
      {m.batch_new()}
    </Button>
  )
  const none = (
    <Nothing
      fills
      title={m.batch_empty()}
      says={create ? undefined : m.batch_emptyHint()}
      data-testid="rounds-empty"
    >
      {onNew !== undefined && (
        <Button onClick={onNew}>
          <PlusIcon aria-hidden />
          {m.batch_new()}
        </Button>
      )}
    </Nothing>
  )
  const dialog = mayCreate && (
    <Suspense>
      <NewBatchDialog
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(batchId) => {
          setCreating(false)
          navigate('assessment/batch', { params: { batchId } })
        }}
      />
    </Suspense>
  )

  let drawnPage: ReactNode
  if (listed) {
    drawnPage = (
      <Paper>
        <RoundsHead
          ways={
            <ViewSwitch
              view="list"
              // what only a table can be asked for goes with it
              onView={(view) => {
                if (view !== 'front') return
                setUsed(false)
                write({ status: '', sort: '', page: '' })
              }}
            />
          }
        >
          <SeekRounds sought={place.q} onSeek={(words) => inTable({ q: words, page: '' })} />
          {newKey}
        </RoundsHead>
        <TheTable
          given={given}
          table={table.data}
          place={place}
          error={table.isError ? table.error : null}
          retrying={table.isFetching}
          onRetry={() => void table.refetch()}
          onKind={(kind) => inTable({ status: kind ?? '', page: '' })}
          onOrder={(order) => inTable({ sort: orderText(order), page: '' })}
          onPage={(at) => inTable({ page: at === 1 ? '' : String(at) })}
          empty={none}
        />
      </Paper>
    )
  } else if (front.data === undefined) {
    const failed = front.isError && (
      <LoadFailure
        size="section"
        failure={failure.of(front.error)}
        onRetry={() => void front.refetch()}
        retrying={front.isFetching}
      />
    )
    drawnPage = !failed ? (
      <FrontOutline drawn={kept} />
    ) : (
      <>
        <AtWidth from={768}>
          <Paper>
            <RoundsHead />
            <div {...stylex.props(styles.centre)}>{failed}</div>
          </Paper>
        </AtWidth>
        <AtWidth below={768}>
          <div>
            <HandHead />
            {failed}
          </div>
        </AtWidth>
      </>
    )
  } else {
    const rounds = front.data
    const inFront = inFrontOf(rounds)
    const search = {
      sought: place.q,
      onSeek: (words: string) => write({ q: words, page: '' }),
      found: place.q === '' ? undefined : found.data,
      failed: place.q !== '' && found.isError && found.data === undefined && (
        <LoadFailure
          size="section"
          failure={failure.of(found.error)}
          onRetry={() => void found.refetch()}
          retrying={found.isFetching}
        />
      ),
    }
    drawnPage = (
      <>
        {inFront !== undefined && <HadReady key={inFront.id} batchId={inFront.id} />}
        <AtWidth from={768}>
          <Paper ground>
            <RoundsDesk
              rounds={rounds}
              search={search}
              onAll={(kind) => withTable(() => write({ status: kind, page: '' }))}
              head={
                <RoundsHead
                  ways={
                    manyIn(rounds) > NO_TABLE && (
                      <ViewSwitch view="front" onView={() => undefined} />
                    )
                  }
                >
                  {newKey}
                </RoundsHead>
              }
              empty={none}
            />
          </Paper>
        </AtWidth>
        <AtWidth below={768}>
          <RoundsHand rounds={rounds} search={search} onNew={onNew} empty={none} />
        </AtWidth>
      </>
    )
  }
  return (
    <Cuts value={cuts}>
      {drawnPage}
      {dialog}
    </Cuts>
  )
}

/** most of those who come here go on into the round in front: its own page is had ready for the press */
function HadReady({ batchId }: { batchId: string }) {
  const into = usePageHref('assessment/batch', { params: { batchId } })
  usePagesAhead(into === undefined ? [] : [into])
  return null
}

/** when the first of the stages in hand ends; null where none of them says */
const nextEndOf = (rounds: FrontRounds | undefined): number | null => {
  const ends = (rounds?.running.items ?? []).flatMap(({ timeline }) => {
    const next = timeline.find(({ status }) => status === 'future')
    return next?.entry.at == null ? [] : [Date.parse(next.entry.at)]
  })
  return ends.length === 0 ? null : Math.min(...ends)
}
