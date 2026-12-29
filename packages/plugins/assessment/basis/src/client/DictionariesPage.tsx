'use client'
import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PlusIcon, Table2Icon, UploadIcon } from 'lucide-react'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { DropOver } from '@qualy/ui/drop-over'
import {
  Folio,
  FolioBody,
  FolioHead,
  FolioKey,
  FolioLevel,
  FolioSheet,
  HandWaits,
} from '@qualy/ui/folio'
import { MoreMenu } from '@qualy/ui/more-menu'
import { Nothing } from '@qualy/ui/nothing'
import {
  LoadFailure,
  PageLink,
  ScreenFill,
  useApiQuery,
  useLoadFailure,
  usePageNavigate,
  usePageQueryState,
  usePageQueryUpdate,
  usePageTitle,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { ListFoot } from '@qualy/web-table/list-foot'
import { Seek } from '@qualy/web-table/seek'
import { basisApi, type ListedDictionary } from './api.ts'
import { ImportWindow } from './dictionaries/import/ImportWindow.tsx'
import { DictionaryTable } from './dictionaries/list/DictionaryTable.tsx'
import { NewDictionaryDialog } from './dictionaries/list/NewDictionaryDialog.tsx'
import {
  PendingDictionaryLines,
  PendingDictionaryTable,
} from './dictionaries/list/PendingDictionaries.tsx'
import { smallEnough } from './kit/files.ts'
import { PendingLine, PendingNotice } from './kit/PendingNotice.tsx'
import { ShelfContents } from './kit/ShelfContents.tsx'
import { ShelfLine } from './kit/ShelfLine.tsx'
import { useSeekKey } from './kit/use-seek-key.tsx'
import {
  dictionariesRead,
  OFFERED,
  PENDING,
  pendingRead,
  placeOf,
  turned,
} from './library/reads.ts'
import * as m from '#messages'

// The lists an institution looks things up in: those in force by the unit
// that keeps them, and those nobody has published yet.

const styles = stylex.create({
  list: { margin: 0, padding: 0, listStyle: 'none' },
})

/** while a file is being read, how far it has got is asked for again so often */
const AGAIN = 2_500

/** what a line of the list says of one in the hand */
const factsOf = (one: ListedDictionary): readonly string[] => {
  const count = m.rows_many({ count: one.rows })
  if (one.withdrawn) return [m.dictionaries_withdrawn(), count]
  if (one.revising) return [m.dictionary_changedSince(), count]
  return [count, one.unit.name]
}

export default function DictionariesPage() {
  const query = useApiQuery(basisApi).assessmentBasis
  const failure = useLoadFailure()
  usePageTitle(m.dictionaries_title())
  const navigate = usePageNavigate()
  const [atParam] = usePageQueryState('at', '', { history: 'push' })
  const [searchParam] = usePageQueryState('search')
  const [orderParam] = usePageQueryState('order')
  const [pageParam] = usePageQueryState('page')
  const write = usePageQueryUpdate()
  const place = placeOf(
    (key) => ({ at: atParam, search: searchParam, order: orderParam, page: pageParam })[key] ?? '',
  )
  const { at, search, oldest } = place
  const waiting = at === PENDING
  const [naming, setNaming] = useState(false)
  /** files that were let go over the page, once a window is open for them */
  const [brought, setBrought] = useState<readonly File[] | null>(null)

  const overview = useQuery({
    ...query.dictionaryOverview.queryOptions(),
    refetchInterval: ({ state }) => {
      const { all = 0, due = 0 } = state.data?.pending ?? {}
      return all > due ? AGAIN * 2 : false
    },
  })
  const units = useQuery(query.listCharterUnits.queryOptions())
  const keep = <A,>(
    before: A | undefined,
    was: { readonly meta?: { readonly search?: unknown; readonly at?: unknown } } | undefined,
  ) => (was?.meta?.search === search && was.meta.at === at ? before : undefined)
  const listed = useQuery({
    ...query.listDictionaries.queryOptions(dictionariesRead(place)),
    enabled: !waiting,
    meta: { search, at },
    placeholderData: (before, was) => keep(before, was as never),
  })
  const pending = useQuery({
    ...query.listPendingDictionaries.queryOptions(pendingRead(place)),
    enabled: waiting,
    meta: { search, at },
    placeholderData: (before, was) => keep(before, was as never),
    refetchInterval: ({ state }) =>
      state.data?.items.some(({ reading }) => reading !== null && reading.state !== 'unreadable')
        ? AGAIN
        : false,
  })
  const shown = waiting ? pending : listed

  const pick = (next: string) => write({ at: next, search: '', order: '', page: '' })
  const onSearch = (next: string) => write({ search: next, page: '' })
  const onPage = (page: number) => write({ page: page === 1 ? '' : String(page) })
  const onTurn = () => write({ order: turned(oldest), page: '' })
  const onOpen = (dictionaryId: string) =>
    navigate('assessment-basis/dictionary', { params: { dictionaryId } })

  // only somebody who keeps something somewhere can begin one
  const keeps = (units.data?.units.length ?? 0) > 0
  const askFiles = () => setBrought([])
  const waits = overview.data?.pending
  const chosen = overview.data?.units.find(({ id }) => id === at)
  const title = waiting
    ? m.pending_title()
    : at === OFFERED
      ? m.library_offered()
      : (chosen?.name ?? m.dictionaries_all())

  const nothing = (hand: boolean): ReactNode => {
    if (shown.isError && shown.data === undefined) {
      return (
        <LoadFailure
          size="section"
          failure={failure.of(shown.error)}
          onRetry={() => void shown.refetch()}
          retrying={shown.isFetching}
        />
      )
    }
    if (shown.data?.items.length !== 0) return null
    if (search !== '') {
      return (
        <Nothing
          fills
          state="narrowed"
          title={m.dictionaries_noMatch()}
          says={m.library_noMatchHint()}
        />
      )
    }
    if (waiting) return <Nothing fills state="clear" title={m.dictionaries_pendingNone()} />
    return (
      <Nothing
        fills
        icon={Table2Icon}
        title={m.dictionaries_none()}
        says={!keeps ? undefined : hand ? m.import_noneHand() : m.import_noneHint()}
        data-testid="dictionaries-empty"
      >
        {keeps && (
          <>
            <Button onClick={askFiles}>
              <UploadIcon aria-hidden />
              {m.dictionaries_import()}
            </Button>
            <Button variant="outline" onClick={() => setNaming(true)}>
              {m.dictionaries_new()}
            </Button>
          </>
        )}
      </Nothing>
    )
  }

  const page = shown.data
  const foot = page !== undefined && page.total > 0 && (
    <ListFoot
      page={page.page}
      size={page.pageSize}
      total={page.total}
      moves={{ go: ({ page: next = 1 }) => onPage(next) }}
      label={m.dictionaries_title()}
      shown={(range) =>
        page.total > page.pageSize
          ? m.dictionaries_shown(range)
          : m.dictionaries_count({ count: page.total })
      }
      picked={null}
      onDrop={() => {}}
    />
  )
  const addKey = keeps && (
    <MoreMenu
      label={m.dictionaries_add()}
      icon={PlusIcon}
      testId="dictionaries-add"
      groups={[
        [
          { name: m.dictionaries_import(), icon: UploadIcon, onAct: askFiles },
          { name: m.dictionaries_new(), icon: PlusIcon, onAct: () => setNaming(true) },
        ],
      ]}
    />
  )
  const seekLabel = waiting ? m.dictionaries_pendingSearch() : m.dictionaries_search()
  const { seekKey, seekLine } = useSeekKey({
    label: seekLabel,
    sought: search,
    onSeek: onSearch,
  })
  const waitsWords =
    waits !== undefined && waits.due > 0 && m.dictionaries_waits({ count: waits.all })

  return (
    <>
      <ScreenFill />
      <AtWidth from={768}>
        <Folio
          wide
          opened={at}
          label={m.dictionaries_title()}
          contents={
            <ShelfContents
              title={m.dictionaries_title()}
              all={m.dictionaries_all()}
              due={m.dictionaries_pendingDue()}
              overview={overview.data}
              chosen={at}
              onPick={pick}
            />
          }
        >
          <FolioSheet>
            <DropOver
              disabled={!keeps || brought !== null || naming}
              says={(many) => (many === 0 ? m.import_letGo() : m.import_letGoMany({ count: many }))}
              onFiles={(files) => {
                const some = smallEnough(files)
                if (some.length > 0) setBrought(some)
              }}
            >
              <FolioHead
                ruled
                page={m.dictionaries_title()}
                title={title}
                contentsLabel={m.dictionaries_title()}
                note={
                  at === '' && search === '' && waitsWords !== false ? (
                    <PendingNotice words={waitsWords} onGo={() => pick(PENDING)} />
                  ) : undefined
                }
                tools={<Seek label={seekLabel} sought={search} onSeek={onSearch} />}
                keys={
                  keeps && (
                    <>
                      <FolioKey
                        variant="outline"
                        data-testid="dictionary-new"
                        label={m.dictionaries_make()}
                        onClick={() => setNaming(true)}
                      />
                      <FolioKey
                        data-testid="dictionaries-import"
                        icon={UploadIcon}
                        label={m.dictionaries_import()}
                        onClick={askFiles}
                      />
                    </>
                  )
                }
              />
              <FolioBody>
                {nothing(false) ??
                  (waiting ? (
                    <PendingDictionaryTable
                      pending={pending.data?.items}
                      oldest={oldest}
                      onTurn={onTurn}
                      onOpen={onOpen}
                    />
                  ) : (
                    <DictionaryTable
                      dictionaries={listed.data?.items}
                      oldest={oldest}
                      onTurn={onTurn}
                      onOpen={onOpen}
                    />
                  ))}
              </FolioBody>
              {foot}
            </DropOver>
          </FolioSheet>
        </Folio>
      </AtWidth>
      <AtWidth below={768}>
        <Folio label={m.dictionaries_title()} opened={waiting ? at : ''}>
          <FolioSheet
            level={
              waiting && (
                <FolioLevel
                  name={m.pending_title()}
                  back={({ className, children }) => (
                    <PageLink
                      page="assessment-basis/dictionaries"
                      className={className}
                      aria-label={m.dictionary_back()}
                    >
                      {children}
                    </PageLink>
                  )}
                  keys={
                    <>
                      {seekKey}
                      {addKey}
                    </>
                  }
                />
              )
            }
          >
            {!waiting && (
              <FolioHead
                page={m.dictionaries_title()}
                title={title}
                handKeys={seekKey}
                keys={addKey}
              />
            )}
            {seekLine}
            <FolioBody>
              {!waiting && search === '' && waitsWords !== false && (
                <PendingLine words={waitsWords} onGo={() => pick(PENDING)} />
              )}
              {nothing(true) ??
                (shown.data === undefined ? (
                  <HandWaits end={false} />
                ) : waiting ? (
                  <PendingDictionaryLines pending={pending.data?.items ?? []} />
                ) : (
                  <ul {...stylex.props(styles.list)}>
                    {listed.data?.items.map((one) => (
                      <li key={one.id} data-testid="dictionary">
                        <ShelfLine
                          name={one.name}
                          facts={factsOf(one)}
                          due={one.revising && !one.withdrawn}
                          link={{
                            page: 'assessment-basis/dictionary',
                            params: { dictionaryId: one.id },
                          }}
                        />
                      </li>
                    ))}
                  </ul>
                ))}
            </FolioBody>
            {page !== undefined && page.total > page.pageSize && foot}
          </FolioSheet>
        </Folio>
      </AtWidth>
      <NewDictionaryDialog
        open={naming}
        units={units.data?.units ?? []}
        first={chosen?.id ?? null}
        onClose={() => setNaming(false)}
      />
      <ImportWindow
        open={brought !== null}
        units={units.data?.units ?? []}
        first={chosen?.id ?? null}
        brought={brought ?? []}
        onReading={() => pick(PENDING)}
        onClose={() => setBrought(null)}
      />
    </>
  )
}
