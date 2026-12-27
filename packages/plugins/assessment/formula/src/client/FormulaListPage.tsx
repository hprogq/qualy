'use client'
import { useState, type ReactNode } from 'react'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { Folio, FolioBody, FolioHead, FolioSheet } from '@qualy/ui/folio'
import { Hints } from '@qualy/ui/hints'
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
import { PlusIcon, SigmaIcon } from 'lucide-react'
import { formulaApi } from './api.ts'
import { FormulaContents } from './list/FormulaContents.tsx'
import { FormulaSheet } from './list/FormulaSheet.tsx'
import { FormulaTable } from './list/FormulaTable.tsx'
import { ListPhone } from './list/ListPhone.tsx'
import { ListWaiting } from './list/ListWaiting.tsx'
import { NewFormulaDialog } from './list/NewFormulaDialog.tsx'
import { activeRead, archivedRead, listPlaceOf, tableRead } from './list/reads.ts'
import { StandingTag } from './list/standing.tsx'
import { ListPages, TableFoot } from './list/TablePages.tsx'
import { Seek } from '@qualy/web-table/seek'
import * as m from '#messages'

// The formulas one has written: all of them by name beside the page, and on it
// either the lot side by side or the one that is open.

export default function FormulaListPage() {
  const query = useApiQuery(formulaApi)
  const failure = useLoadFailure()
  const titleRef = usePageTitle(m.list_title())
  const navigate = usePageNavigate()
  const [creating, setCreating] = useState(false)
  const [formulaParam] = usePageQueryState('formula', '', { history: 'push' })
  const [searchParam] = usePageQueryState('search')
  const [pageParam] = usePageQueryState('page')
  const write = usePageQueryUpdate()
  const place = listPlaceOf(
    (key) => ({ formula: formulaParam, search: searchParam, page: pageParam })[key] ?? '',
  )
  const { formula: chosen, search } = place

  const list = query.assessmentFormula.listFormulaFunctions
  const active = useQuery(list.queryOptions(activeRead))
  const archived = useQuery(list.queryOptions(archivedRead))
  const listed = useQuery({
    ...list.queryOptions(tableRead(place)),
    meta: { search },
    placeholderData: (before, was) => (was?.meta?.['search'] === search ? before : undefined),
  })
  const [inUse, putAway] = [active.data?.items ?? [], archived.data?.items ?? []]
  const formulas = listed.data?.items ?? []
  const onPage = (page: number) => write({ page: page === 1 ? '' : String(page) })
  // the archived ones come after the last of those in use
  const ended =
    listed.data !== undefined && listed.data.page * listed.data.pageSize >= listed.data.total
  const pick = (formula: string) => write({ formula, search: '', page: '' })
  const onSearch = (next: string) => write({ search: next, page: '', formula: '' })

  const create = (
    <Button data-testid="formula-new" onClick={() => setCreating(true)}>
      <PlusIcon aria-hidden />
      {m.list_new()}
    </Button>
  )
  const nothing = ((): ReactNode => {
    if (listed.isError) {
      return (
        <LoadFailure
          size="section"
          failure={failure.of(listed.error)}
          onRetry={() => void listed.refetch()}
          retrying={listed.isFetching}
        />
      )
    }
    if (listed.data === undefined) return <ListWaiting />
    return search === '' ? (
      <Nothing
        fills
        icon={SigmaIcon}
        title={m.list_empty()}
        says={m.list_emptyHint()}
        data-testid="formula-list-empty"
      >
        {create}
        <PageLink page="assessment-formula/templates" unavailable={null}>
          <Button variant="outline">{m.begin_template()}</Button>
        </PageLink>
      </Nothing>
    ) : (
      <Nothing
        fills
        state="narrowed"
        title={m.binding_noMatchTitle()}
        says={m.binding_noMatchHint()}
        data-testid="formula-list-empty"
      />
    )
  })()

  const all = (
    <>
      <FolioHead
        ruled
        page={m.list_title()}
        title={m.list_all()}
        contentsLabel={m.list_title()}
        tools={
          <>
            <Seek label={m.list_search()} sought={search} onSeek={onSearch} />
            {create}
          </>
        }
      />
      <FolioBody>
        {formulas.length === 0 ? nothing : <FormulaTable formulas={formulas} onOpen={pick} />}
      </FolioBody>
      {listed.data !== undefined && formulas.length > 0 && (
        <TableFoot of={listed.data} busy={listed.isFetching} onPage={onPage} />
      )}
    </>
  )

  return (
    <>
      <ScreenFill from="tablet" />
      <AtWidth below={768}>
        <ListPhone
          title={m.list_title()}
          titleRef={titleRef}
          testId={{ list: 'formula-list', row: 'formula-row' }}
          rows={[...formulas, ...(search === '' && ended ? putAway : [])].map((one) => ({
            id: one.id,
            name: one.name,
            about: one.description,
            tag: <StandingTag formula={one} />,
          }))}
          linkOf={(functionId, children, className) => (
            <PageLink
              page="assessment-formula/editor"
              params={{ functionId }}
              className={className}
            >
              {children}
            </PageLink>
          )}
          search={search}
          onSearch={onSearch}
          onNew={() => setCreating(true)}
          empty={nothing}
          pages={
            listed.data !== undefined && (
              <ListPages of={listed.data} busy={listed.isFetching} onPage={onPage} />
            )
          }
        />
      </AtWidth>
      <AtWidth from={768}>
        <Hints>
          <Folio
            wide
            opened={chosen}
            label={m.list_title()}
            contents={
              <FormulaContents
                active={inUse}
                total={active.data?.total ?? 0}
                archived={putAway}
                chosen={chosen}
                onPick={pick}
              />
            }
          >
            <FolioSheet>
              {chosen === '' ? (
                all
              ) : (
                <FormulaSheet
                  key={chosen}
                  functionId={chosen}
                  listed={[...inUse, ...putAway].find(({ id }) => id === chosen)}
                  onGone={() => pick('')}
                />
              )}
            </FolioSheet>
          </Folio>
        </Hints>
      </AtWidth>
      <NewFormulaDialog
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(functionId) => {
          setCreating(false)
          navigate('assessment-formula/editor', { params: { functionId } })
        }}
      />
    </>
  )
}
