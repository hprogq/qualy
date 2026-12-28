'use client'
import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PlusIcon, ScrollTextIcon } from 'lucide-react'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import {
  Folio,
  FolioBody,
  FolioHead,
  FolioKey,
  FolioSheet,
  HandLine,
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
import { basisApi } from './api.ts'
import { Tag } from './kit/Tag.tsx'
import { CharterTable, CharterTags } from './library/CharterTable.tsx'
import { ImportDialog } from './library/ImportDialog.tsx'
import { ImportsSheet } from './library/ImportsSheet.tsx'
import { LibraryContents } from './library/LibraryContents.tsx'
import { chartersRead, IMPORTS, OFFERED, placeOf } from './library/reads.ts'
import { useUploads } from './library/use-uploads.ts'
import * as m from '#messages'

// The library of regulations: all of them by unit beside the page, and the
// files on their way in, which nobody goes by before they were looked over.

const styles = stylex.create({
  under: { display: 'inline-flex', flexWrap: 'wrap', columnGap: 12 },
  list: { margin: 0, padding: 0, listStyle: 'none' },
})

/** while a file is being read somewhere, how many are left is asked for again so often */
const AGAIN = 5_000

export default function ChartersPage() {
  const query = useApiQuery(basisApi).assessmentBasis
  const failure = useLoadFailure()
  usePageTitle(m.library_title())
  const navigate = usePageNavigate()
  const [atParam] = usePageQueryState('at', '', { history: 'push' })
  const [searchParam] = usePageQueryState('search')
  const [needParam] = usePageQueryState('need')
  const [pageParam] = usePageQueryState('page')
  const write = usePageQueryUpdate()
  const place = placeOf(
    (key) => ({ at: atParam, search: searchParam, need: needParam, page: pageParam })[key] ?? '',
  )
  const { at, search } = place
  const importing = at === IMPORTS
  const [choosing, setChoosing] = useState(false)
  const uploads = useUploads()

  const overview = useQuery({
    ...query.charterOverview.queryOptions(),
    refetchInterval: ({ state }) => ((state.data?.inHand.reading ?? 0) > 0 ? AGAIN : false),
  })
  const units = useQuery(query.listCharterUnits.queryOptions())
  const listed = useQuery({
    ...query.listCharters.queryOptions(chartersRead(place)),
    enabled: !importing,
    meta: { search, at },
    placeholderData: (before, was) =>
      was?.meta?.['search'] === search && was.meta['at'] === at ? before : undefined,
  })
  const pick = (next: string) => write({ at: next, search: '', need: '', page: '' })
  const onSearch = (next: string) => write({ search: next, page: '' })
  const onPage = (page: number) => write({ page: page === 1 ? '' : String(page) })
  const onOpen = (charterId: string) =>
    navigate('assessment-basis/charter', { params: { charterId } })

  // only somebody who keeps charters somewhere can bring one in
  const keeps = (units.data?.units.length ?? 0) > 0
  const importKey = keeps && (
    <FolioKey
      data-testid="charter-import-open"
      icon={PlusIcon}
      label={m.import_title()}
      onClick={() => setChoosing(true)}
    />
  )
  const charters = listed.data?.items
  const empty = overview.data !== undefined && overview.data.all + overview.data.inHand.all === 0
  const chosen = overview.data?.units.find(({ id }) => id === at)
  const title = at === OFFERED ? m.library_offered() : (chosen?.name ?? m.library_all())

  const nothing = ((): ReactNode => {
    if (listed.isError && charters === undefined) {
      return (
        <LoadFailure
          size="section"
          failure={failure.of(listed.error)}
          onRetry={() => void listed.refetch()}
          retrying={listed.isFetching}
        />
      )
    }
    return search === '' ? (
      <Nothing
        fills
        icon={ScrollTextIcon}
        title={m.library_none()}
        says={empty ? m.library_noneHint() : m.library_nonePublished()}
        data-testid="charters-empty"
      >
        {keeps && (
          <Button onClick={() => (empty ? setChoosing(true) : pick(IMPORTS))}>
            {empty && <PlusIcon aria-hidden />}
            {empty ? m.import_title() : m.imports_title()}
          </Button>
        )}
      </Nothing>
    ) : (
      <Nothing fills state="narrowed" title={m.library_noMatch()} says={m.library_noMatchHint()} />
    )
  })()

  const foot = listed.data !== undefined && listed.data.items.length > 0 && (
    <ListFoot
      page={listed.data.page}
      size={listed.data.pageSize}
      total={listed.data.total}
      moves={{ go: ({ page = 1 }) => onPage(page) }}
      label={m.library_title()}
      shown={m.list_shown}
      picked={null}
      onDrop={() => {}}
    />
  )
  const seek = <Seek label={m.library_search()} sought={search} onSeek={onSearch} />
  const imports = (
    <ImportsSheet
      place={place}
      overview={overview.data}
      uploads={uploads}
      importKey={importKey}
      onNeed={(need) => write({ need: need ?? '', page: '' })}
      onPage={onPage}
    />
  )
  const none = charters?.length === 0 || (listed.isError && charters === undefined)

  return (
    <>
      <ScreenFill />
      <AtWidth from={768}>
        <Folio
          wide
          opened={at}
          label={m.library_title()}
          contents={<LibraryContents overview={overview.data} chosen={at} onPick={pick} />}
        >
          <FolioSheet>
            {importing ? (
              imports
            ) : (
              <>
                <FolioHead
                  ruled
                  page={m.library_title()}
                  title={title}
                  contentsLabel={m.library_title()}
                  tools={seek}
                  keys={importKey}
                />
                <FolioBody>
                  {none ? nothing : <CharterTable charters={charters} onOpen={onOpen} />}
                </FolioBody>
                {foot}
              </>
            )}
          </FolioSheet>
        </Folio>
      </AtWidth>
      <AtWidth below={768}>
        <Folio label={m.library_title()} opened="">
          <FolioSheet>
            {importing ? (
              imports
            ) : (
              <>
                <FolioHead
                  ruled
                  page={m.library_title()}
                  title={m.library_title()}
                  tools={seek}
                  keys={importKey}
                />
                <FolioBody>
                  {overview.data !== undefined && overview.data.inHand.all > 0 && search === '' && (
                    <HandLine
                      name={m.imports_title()}
                      {...(overview.data.inHand.attention > 0
                        ? {
                            beside: (
                              <Tag tone="due">
                                {m.imports_dueMany({ count: overview.data.inHand.attention })}
                              </Tag>
                            ),
                          }
                        : {})}
                      end={overview.data.inHand.all}
                      onOpen={() => pick(IMPORTS)}
                    />
                  )}
                  {none ? (
                    nothing
                  ) : charters === undefined ? (
                    <HandWaits end={false} />
                  ) : (
                    <ul {...stylex.props(styles.list)}>
                      {charters.map((one) => (
                        <li key={one.id} data-testid="charter">
                          <HandLine
                            name={one.title}
                            beside={<CharterTags charter={one} />}
                            under={
                              <span {...stylex.props(styles.under)}>
                                <span>{one.unit.name}</span>
                                {one.code !== null && <span>{one.code}</span>}
                              </span>
                            }
                            link={({ children, className }) => (
                              <PageLink
                                page="assessment-basis/charter"
                                params={{ charterId: one.id }}
                                className={className}
                              >
                                {children}
                              </PageLink>
                            )}
                          />
                        </li>
                      ))}
                    </ul>
                  )}
                </FolioBody>
                {foot}
              </>
            )}
          </FolioSheet>
        </Folio>
      </AtWidth>
      <ImportDialog
        open={choosing}
        units={units.data?.units ?? []}
        first={chosen?.id ?? null}
        onClose={() => setChoosing(false)}
        onFiles={(files, unitId) => {
          uploads.add(files, unitId)
          if (!importing) pick(IMPORTS)
        }}
      />
    </>
  )
}
