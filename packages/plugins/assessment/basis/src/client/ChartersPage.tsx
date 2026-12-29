'use client'
import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PlusIcon, ScrollTextIcon, UploadIcon } from 'lucide-react'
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
import { wordsOf } from '../search/words.ts'
import { basisApi, type ListedCharter } from './api.ts'
import { smallEnough } from './kit/files.ts'
import { PendingLine, PendingNotice } from './kit/PendingNotice.tsx'
import { ShelfContents } from './kit/ShelfContents.tsx'
import { ShelfLine } from './kit/ShelfLine.tsx'
import { useSeekKey } from './kit/use-seek-key.tsx'
import { CharterTable } from './library/CharterTable.tsx'
import { FoundCharters } from './library/FoundCharters.tsx'
import { ImportWindow } from './library/ImportWindow.tsx'
import { PendingLines, PendingTable } from './library/PendingList.tsx'
import {
  chartersRead,
  foundRead,
  OFFERED,
  PENDING,
  pendingRead,
  placeOf,
  turned,
} from './library/reads.ts'
import { standingOf } from './library/standing-of.ts'
import { useUploads } from './library/use-uploads.ts'
import * as m from '#messages'

// The library of regulations: what is in force by unit, what was brought in
// and waits to be, and what is looked for in all of it.

const styles = stylex.create({
  list: { margin: 0, padding: 0, listStyle: 'none' },
})

/** while a file is being read, how far it has got is asked for again so often */
const AGAIN = 2_500

/** what a line of the list says of one in the hand */
const factsOf = (one: ListedCharter): readonly string[] => {
  const { words, tone } = standingOf(one)
  const count = m.clauses_many({ count: one.clauses })
  return tone === 'due'
    ? [words, count]
    : [m.charter_facts({ state: words, clauses: count }), one.code ?? one.unit.name]
}

export default function ChartersPage() {
  const query = useApiQuery(basisApi).assessmentBasis
  const failure = useLoadFailure()
  usePageTitle(m.library_title())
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
  const seeking = !waiting && search !== ''
  /** files that were let go over the page, once a window is open for them */
  const [brought, setBrought] = useState<readonly File[] | null>(null)
  const uploads = useUploads()

  const overview = useQuery({
    ...query.charterOverview.queryOptions(),
    refetchInterval: ({ state }) => {
      const pending = state.data?.pending
      return pending !== undefined && pending.all > pending.due ? AGAIN * 2 : false
    },
  })
  const units = useQuery(query.listCharterUnits.queryOptions())
  const keep = <A,>(
    before: A | undefined,
    was: { readonly meta?: { readonly search?: unknown; readonly at?: unknown } } | undefined,
  ) => (was?.meta?.search === search && was.meta.at === at ? before : undefined)
  const listed = useQuery({
    ...query.listCharters.queryOptions(chartersRead(place)),
    enabled: !waiting && !seeking,
    meta: { search, at },
    placeholderData: (before, was) => keep(before, was as never),
  })
  const found = useQuery({
    ...query.searchCharters.queryOptions(foundRead(place)),
    enabled: seeking,
    meta: { search, at },
    placeholderData: (before, was) => keep(before, was as never),
  })
  const pending = useQuery({
    ...query.listPendingCharters.queryOptions(pendingRead(place)),
    enabled: waiting,
    meta: { search, at },
    placeholderData: (before, was) => keep(before, was as never),
    refetchInterval: ({ state }) =>
      state.data?.items.some((one) => one.state === 'waiting' || one.state === 'reading')
        ? AGAIN
        : false,
  })
  const shown = waiting ? pending : seeking ? found : listed

  const pick = (next: string) => write({ at: next, search: '', order: '', page: '' })
  const onSearch = (next: string) => write({ search: next, page: '' })
  const onPage = (page: number) => write({ page: page === 1 ? '' : String(page) })
  const onTurn = () => write({ order: turned(oldest), page: '' })
  const onOpen = (charterId: string) =>
    navigate('assessment-basis/charter', { params: { charterId } })

  // only somebody who keeps charters somewhere can bring one in
  const keeps = (units.data?.units.length ?? 0) > 0
  const askFiles = () => setBrought([])
  const importKey = (icon: typeof UploadIcon) =>
    keeps && (
      <FolioKey
        data-testid="charter-import-open"
        icon={icon}
        label={m.import_title()}
        onClick={askFiles}
      />
    )
  const waits = overview.data?.pending
  const chosen = overview.data?.units.find(({ id }) => id === at)
  const title = waiting
    ? m.pending_title()
    : at === OFFERED
      ? m.library_offered()
      : (chosen?.name ?? m.library_all())
  /** what is being sent from here stands where the newest do */
  const sending = !oldest && place.page === 1 && search === ''
  const none = shown.data?.items.length === 0 && !(waiting && sending && uploads.files.length > 0)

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
    if (!none) return null
    if (search !== '') {
      return (
        <Nothing
          fills
          state="narrowed"
          title={m.library_noMatch()}
          says={m.library_noMatchHint()}
        />
      )
    }
    if (waiting) return <Nothing fills state="clear" title={m.pending_none()} />
    return (
      <Nothing
        fills
        icon={ScrollTextIcon}
        title={m.library_none()}
        says={!keeps ? undefined : hand ? m.import_noneHand() : m.import_noneHint()}
        data-testid="charters-empty"
      >
        {keeps && (
          <Button onClick={askFiles}>
            <UploadIcon aria-hidden />
            {m.import_title()}
          </Button>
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
      label={m.library_title()}
      shown={(range) =>
        page.total > page.pageSize ? m.list_shown(range) : m.list_all({ count: page.total })
      }
      picked={null}
      onDrop={() => {}}
    />
  )
  const matches = found.data !== undefined && (
    <FoundCharters
      charters={found.data.items}
      total={found.data.total}
      clauses={found.data.clauses}
      words={wordsOf(search)}
      search={search}
    />
  )
  // nobody looks through what a file says before it was read
  const seekLabel = waiting ? m.pending_search() : m.library_search()
  const { seekKey, seekLine } = useSeekKey({
    label: seekLabel,
    sought: search,
    onSeek: onSearch,
  })
  const waitsWords = waits !== undefined && waits.due > 0 && m.pending_waits({ count: waits.all })

  return (
    <>
      <ScreenFill />
      <AtWidth from={768}>
        <Folio
          wide
          opened={at}
          label={m.library_title()}
          contents={
            <ShelfContents
              title={m.library_title()}
              all={m.library_all()}
              due={m.pending_due()}
              overview={overview.data}
              chosen={at}
              onPick={pick}
            />
          }
        >
          <FolioSheet>
            <DropOver
              disabled={!keeps || brought !== null}
              says={(many) => (many === 0 ? m.import_letGo() : m.import_letGoMany({ count: many }))}
              onFiles={(files) => {
                const some = smallEnough(files)
                if (some.length > 0) setBrought(some)
              }}
            >
              <FolioHead
                ruled
                page={m.library_title()}
                title={title}
                contentsLabel={m.library_title()}
                note={
                  at === '' && !seeking && waitsWords !== false ? (
                    <PendingNotice words={waitsWords} onGo={() => pick(PENDING)} />
                  ) : undefined
                }
                tools={<Seek label={seekLabel} sought={search} onSeek={onSearch} />}
                keys={importKey(UploadIcon)}
              />
              <FolioBody>
                {nothing(false) ??
                  (waiting ? (
                    <PendingTable
                      pending={pending.data?.items}
                      uploads={uploads}
                      sending={sending}
                      oldest={oldest}
                      onTurn={onTurn}
                      onOpen={onOpen}
                    />
                  ) : seeking ? (
                    matches || <HandWaits end={false} />
                  ) : (
                    <CharterTable
                      charters={listed.data?.items}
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
        <Folio label={m.library_title()} opened={waiting ? at : ''}>
          <FolioSheet
            level={
              waiting && (
                <FolioLevel
                  name={m.pending_title()}
                  back={({ className, children }) => (
                    <PageLink
                      page="assessment-basis/charters"
                      className={className}
                      aria-label={m.library_back()}
                    >
                      {children}
                    </PageLink>
                  )}
                  keys={
                    <>
                      {seekKey}
                      {importKey(PlusIcon)}
                    </>
                  }
                />
              )
            }
          >
            {!waiting && (
              <FolioHead
                page={m.library_title()}
                title={title}
                keys={importKey(PlusIcon)}
                handKeys={seekKey}
              />
            )}
            {seekLine}
            <FolioBody>
              {!waiting && !seeking && waitsWords !== false && (
                <PendingLine words={waitsWords} onGo={() => pick(PENDING)} />
              )}
              {nothing(true) ??
                (shown.data === undefined ? (
                  <HandWaits end={false} />
                ) : waiting ? (
                  <PendingLines pending={pending.data?.items} uploads={uploads} sending={sending} />
                ) : seeking ? (
                  matches
                ) : (
                  <ul {...stylex.props(styles.list)}>
                    {listed.data?.items.map((one) => (
                      <li key={one.id} data-testid="charter">
                        <ShelfLine
                          name={one.title}
                          facts={factsOf(one)}
                          due={standingOf(one).tone === 'due'}
                          link={{
                            page: 'assessment-basis/charter',
                            params: { charterId: one.id },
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
      <ImportWindow
        open={brought !== null}
        units={units.data?.units ?? []}
        first={chosen?.id ?? null}
        brought={brought ?? []}
        onClose={() => setBrought(null)}
        onFiles={(files, unit) => {
          uploads.add(files, unit)
          if (!waiting || !sending) pick(PENDING)
        }}
      />
    </>
  )
}
