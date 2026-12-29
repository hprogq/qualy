'use client'
import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PlusIcon, Table2Icon, UploadIcon } from 'lucide-react'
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
import { ImportWindow } from './dictionaries/import/ImportWindow.tsx'
import { DictionariesContents } from './dictionaries/list/DictionariesContents.tsx'
import { DictionaryTable, DictionaryTags } from './dictionaries/list/DictionaryTable.tsx'
import { NewDictionaryDialog } from './dictionaries/list/NewDictionaryDialog.tsx'
import { dictionariesRead, listPlaceOf } from './dictionaries/reads.ts'
import { OFFERED } from './library/reads.ts'
import * as m from '#messages'

// The lists an institution looks things up in, by the unit that keeps them.

const styles = stylex.create({
  list: { margin: 0, padding: 0, listStyle: 'none' },
})

export default function DictionariesPage() {
  const query = useApiQuery(basisApi).assessmentBasis
  const failure = useLoadFailure()
  usePageTitle(m.dictionaries_title())
  const navigate = usePageNavigate()
  const [atParam] = usePageQueryState('at', '', { history: 'push' })
  const [searchParam] = usePageQueryState('search')
  const [pageParam] = usePageQueryState('page')
  const write = usePageQueryUpdate()
  const place = listPlaceOf(
    (key) => ({ at: atParam, search: searchParam, page: pageParam })[key] ?? '',
  )
  const { at, search } = place
  const [asked, setAsked] = useState<'new' | 'import' | null>(null)

  const overview = useQuery(query.dictionaryOverview.queryOptions())
  const units = useQuery(query.listCharterUnits.queryOptions())
  const listed = useQuery({
    ...query.listDictionaries.queryOptions(dictionariesRead(place)),
    meta: { search, at },
    placeholderData: (before, was) =>
      was?.meta?.['search'] === search && was.meta['at'] === at ? before : undefined,
  })
  const onSearch = (next: string) => write({ search: next, page: '' })
  const onPage = (page: number) => write({ page: page === 1 ? '' : String(page) })

  // only somebody who keeps something somewhere can begin one
  const keeps = (units.data?.units.length ?? 0) > 0
  const makeKey = keeps && (
    <>
      <FolioKey
        variant="outline"
        data-testid="dictionary-new"
        icon={PlusIcon}
        label={m.dictionaries_make()}
        onClick={() => setAsked('new')}
      />
      <FolioKey
        data-testid="dictionaries-import"
        icon={UploadIcon}
        label={m.dictionaries_import()}
        onClick={() => setAsked('import')}
      />
    </>
  )
  const dictionaries = listed.data?.items
  const chosen = overview.data?.units.find(({ id }) => id === at)
  const title = at === OFFERED ? m.library_offered() : (chosen?.name ?? m.dictionaries_all())

  const nothing = ((): ReactNode => {
    if (listed.isError && dictionaries === undefined) {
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
        icon={Table2Icon}
        title={m.dictionaries_none()}
        says={m.dictionaries_noneHint()}
        data-testid="dictionaries-empty"
      >
        {keeps && (
          <>
            <Button onClick={() => setAsked('import')}>
              <UploadIcon aria-hidden />
              {m.dictionaries_import()}
            </Button>
            <Button variant="outline" onClick={() => setAsked('new')}>
              <PlusIcon aria-hidden />
              {m.dictionaries_new()}
            </Button>
          </>
        )}
      </Nothing>
    ) : (
      <Nothing
        fills
        state="narrowed"
        title={m.dictionaries_noMatch()}
        says={m.library_noMatchHint()}
      />
    )
  })()
  const none = dictionaries?.length === 0 || (listed.isError && dictionaries === undefined)

  const foot = listed.data !== undefined && listed.data.items.length > 0 && (
    <ListFoot
      page={listed.data.page}
      size={listed.data.pageSize}
      total={listed.data.total}
      moves={{ go: ({ page = 1 }) => onPage(page) }}
      label={m.dictionaries_title()}
      shown={m.dictionaries_shown}
      picked={null}
      onDrop={() => {}}
    />
  )
  const seek = <Seek label={m.dictionaries_search()} sought={search} onSeek={onSearch} />

  return (
    <>
      <ScreenFill />
      <AtWidth from={768}>
        <Folio
          wide
          opened={at}
          label={m.dictionaries_title()}
          contents={
            <DictionariesContents
              overview={overview.data}
              chosen={at}
              onPick={(next) => write({ at: next, search: '', page: '' })}
            />
          }
        >
          <FolioSheet>
            <FolioHead
              ruled
              page={m.dictionaries_title()}
              title={title}
              contentsLabel={m.dictionaries_title()}
              tools={seek}
              keys={makeKey}
            />
            <FolioBody>
              {none ? (
                nothing
              ) : (
                <DictionaryTable
                  dictionaries={dictionaries}
                  onOpen={(dictionaryId) =>
                    navigate('assessment-basis/dictionary', { params: { dictionaryId } })
                  }
                />
              )}
            </FolioBody>
            {foot}
          </FolioSheet>
        </Folio>
      </AtWidth>
      <AtWidth below={768}>
        <Folio label={m.dictionaries_title()} opened="">
          <FolioSheet>
            <FolioHead
              ruled
              page={m.dictionaries_title()}
              title={m.dictionaries_title()}
              tools={seek}
              keys={makeKey}
            />
            <FolioBody>
              {none ? (
                nothing
              ) : dictionaries === undefined ? (
                <HandWaits />
              ) : (
                <ul {...stylex.props(styles.list)}>
                  {dictionaries.map((one) => (
                    <li key={one.id} data-testid="dictionary">
                      <HandLine
                        name={one.name}
                        beside={<DictionaryTags dictionary={one} />}
                        under={one.unit.name}
                        end={m.rows_many({ count: one.rows })}
                        link={({ children, className }) => (
                          <PageLink
                            page="assessment-basis/dictionary"
                            params={{ dictionaryId: one.id }}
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
          </FolioSheet>
        </Folio>
      </AtWidth>
      <NewDictionaryDialog
        open={asked === 'new'}
        units={units.data?.units ?? []}
        first={chosen?.id ?? null}
        onClose={() => setAsked(null)}
      />
      <ImportWindow
        open={asked === 'import'}
        units={units.data?.units ?? []}
        first={chosen?.id ?? null}
        onClose={() => setAsked(null)}
      />
    </>
  )
}
