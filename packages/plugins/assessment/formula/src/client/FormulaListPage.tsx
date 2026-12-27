'use client'
import * as stylex from '@stylexjs/stylex'
import { useState, type ReactNode } from 'react'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { Folio, FolioBody, FolioFoot, FolioHead, FolioSheet, FootSpace } from '@qualy/ui/folio'
import { Hints } from '@qualy/ui/hints'
import { Nothing } from '@qualy/ui/nothing'
import { Pager } from '@qualy/ui/pager'
import { Skeleton } from '@qualy/ui/skeleton'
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
import { NewFormulaDialog } from './list/NewFormulaDialog.tsx'
import { activeRead, archivedRead, listPlaceOf, searchRead } from './list/reads.ts'
import { LibrarySearch } from './library/LibrarySearch.tsx'
import * as m from '#messages'

// The formulas one has written: all of them by name beside the page, and on it
// either the lot side by side or the one that is open.

const styles = stylex.create({
  waiting: { display: 'flex', flexDirection: 'column', gap: 26, padding: '22px 28px' },
  row: { display: 'flex', alignItems: 'center', gap: 24 },
  spring: { flexGrow: 1 },
})

const waiting = (
  <div role="status" {...stylex.props(styles.waiting)}>
    {['34%', '46%', '28%', '40%', '36%', '44%'].map((width, index) => (
      <span key={index} {...stylex.props(styles.row)}>
        <Skeleton height={12} width={width} radius={4} />
        <span {...stylex.props(styles.spring)} />
        <Skeleton height={12} width={92} radius={4} />
      </span>
    ))}
  </div>
)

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
  const found = useQuery({
    ...list.queryOptions(searchRead(place)),
    enabled: search !== '',
    meta: { search },
    placeholderData: (before, was) => (was?.meta?.['search'] === search ? before : undefined),
  })
  const [inUse, putAway] = [active.data?.items ?? [], archived.data?.items ?? []]
  const listed = search === '' ? active : found
  const formulas = listed.data?.items ?? []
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
    if (listed.data === undefined) return waiting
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
            <LibrarySearch value={search} onSearch={onSearch} />
            {create}
          </>
        }
      />
      <FolioBody>
        {formulas.length === 0 ? nothing : <FormulaTable formulas={formulas} onOpen={pick} />}
      </FolioBody>
      {listed.data !== undefined && formulas.length > 0 && (
        <FolioFoot label={m.pagination_label()}>
          <FootSpace>
            {m.list_shown({
              from: (listed.data.page - 1) * listed.data.pageSize + 1,
              to: (listed.data.page - 1) * listed.data.pageSize + formulas.length,
              total: listed.data.total,
            })}
          </FootSpace>
          {search !== '' && listed.data.total > listed.data.pageSize && (
            <Pager
              label={m.pagination_label()}
              page={listed.data.page}
              pageSize={listed.data.pageSize}
              total={listed.data.total}
              disabled={listed.isFetching}
              onPage={(page) => write({ page: page === 1 ? '' : String(page) })}
            />
          )}
        </FolioFoot>
      )}
    </>
  )

  return (
    <>
      <ScreenFill from="tablet" />
      <AtWidth below={768}>
        <ListPhone
          titleRef={titleRef}
          formulas={search === '' ? [...inUse, ...putAway] : formulas}
          search={search}
          onSearch={onSearch}
          onNew={() => setCreating(true)}
          empty={nothing}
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
