'use client'
import type { ReactNode } from 'react'
import { AtWidth } from '@qualy/ui/at-width'
import { Folio, FolioBody, FolioHead, FolioSheet } from '@qualy/ui/folio'
import { Hints } from '@qualy/ui/hints'
import { Nothing } from '@qualy/ui/nothing'
import {
  LoadFailure,
  ScreenFill,
  isRecordId,
  useApiQuery,
  useLoadFailure,
  usePageQueryState,
  usePageQueryUpdate,
  usePageTitle,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { LibraryIcon } from 'lucide-react'
import { formulaApi } from './api.ts'
import { ListPhone } from './list/ListPhone.tsx'
import { ListWaiting } from './list/ListWaiting.tsx'
import { ListPages, TableFoot } from './list/TablePages.tsx'
import { Seek } from '@qualy/web-table/seek'
import { TemplateContents } from './templates/TemplateContents.tsx'
import { TemplatePhone } from './templates/TemplatePhone.tsx'
import { TemplateSheet } from './templates/TemplateSheet.tsx'
import { TemplateTable } from './templates/TemplateTable.tsx'
import { offeredRead, tableRead, templatePlaceOf, templateRead } from './templates/reads.ts'
import * as m from '#messages'

// The formulas others offer: all of them by name beside the page, and on it
// either the lot side by side or one to be read, and to start one's own from.

export default function FormulaTemplatesPage() {
  const query = useApiQuery(formulaApi)
  const failure = useLoadFailure()
  const titleRef = usePageTitle(m.templates_title())
  const [templateParam] = usePageQueryState('template', '', { history: 'push' })
  const [searchParam] = usePageQueryState('search')
  const [pageParam] = usePageQueryState('page')
  const write = usePageQueryUpdate()
  const place = templatePlaceOf(
    (key) => ({ template: templateParam, search: searchParam, page: pageParam })[key] ?? '',
  )
  const { template: chosen, search } = place
  const list = query.assessmentFormula.listFormulaTemplates
  const offered = useQuery(list.queryOptions(offeredRead))
  const listed = useQuery({
    ...list.queryOptions(tableRead(place)),
    meta: { search },
    placeholderData: (before, was) => (was?.meta?.['search'] === search ? before : undefined),
  })
  const all = offered.data?.items ?? []
  const templates = listed.data?.items ?? []
  const onPage = (page: number) => write({ page: page === 1 ? '' : String(page) })
  const pick = (template: string) => write({ template, search: '', page: '' }, { history: 'push' })
  const onSearch = (next: string) => write({ search: next, page: '', template: '' })

  // any version of a formula is that formula, in the contents
  const open = useQuery({
    ...query.assessmentFormula.getFormulaTemplate.queryOptions(templateRead(chosen)),
    enabled: isRecordId(chosen),
    // one that is not in the list is an earlier version of what is open
    placeholderData: (before) => before,
  }).data?.template
  const known = all.find(({ versionId }) => versionId === chosen)
  const functionId = known?.functionId ?? (chosen === '' ? undefined : open?.functionId) ?? ''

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
        icon={LibraryIcon}
        title={m.templates_empty()}
        says={m.templates_emptyHint()}
        data-testid="template-list-empty"
      />
    ) : (
      <Nothing
        fills
        state="narrowed"
        title={m.binding_noMatchTitle()}
        says={m.binding_noMatchHint()}
        data-testid="template-list-empty"
      />
    )
  })()

  return (
    <>
      <ScreenFill from="tablet" {...(chosen === '' ? {} : { cover: 'phone' })} />
      <AtWidth below={768}>
        {chosen === '' ? (
          <ListPhone
            title={m.templates_title()}
            titleRef={titleRef}
            testId={{ list: 'template-list', row: 'template-row' }}
            rows={templates.map((one) => ({
              id: one.versionId,
              name: one.functionName,
              about: one.description,
              aside: one.authorName,
            }))}
            onOpen={pick}
            search={search}
            onSearch={onSearch}
            empty={nothing}
            pages={
              listed.data !== undefined && (
                <ListPages of={listed.data} busy={listed.isFetching} onPage={onPage} />
              )
            }
          />
        ) : (
          <TemplatePhone
            key={functionId}
            versionId={chosen}
            onBack={() => pick('')}
            onVersion={pick}
          />
        )}
      </AtWidth>
      <AtWidth from={768}>
        <Hints>
          <Folio
            wide
            opened={functionId}
            label={m.templates_title()}
            contents={
              <TemplateContents
                offered={all}
                total={offered.data?.total ?? 0}
                chosen={functionId}
                onPick={pick}
              />
            }
          >
            <FolioSheet>
              {chosen !== '' ? (
                <TemplateSheet
                  key={functionId}
                  versionId={chosen}
                  listed={known}
                  onVersion={pick}
                />
              ) : (
                <>
                  <FolioHead
                    ruled
                    page={m.templates_title()}
                    title={m.templates_all()}
                    contentsLabel={m.templates_title()}
                    tools={<Seek label={m.list_search()} sought={search} onSeek={onSearch} />}
                  />
                  <FolioBody>
                    {templates.length === 0 ? (
                      nothing
                    ) : (
                      <TemplateTable templates={templates} onOpen={pick} />
                    )}
                  </FolioBody>
                  {listed.data !== undefined && templates.length > 0 && (
                    <TableFoot of={listed.data} busy={listed.isFetching} onPage={onPage} />
                  )}
                </>
              )}
            </FolioSheet>
          </Folio>
        </Hints>
      </AtWidth>
    </>
  )
}
