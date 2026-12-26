import { Schema } from 'effect'
import { pageNumber, uuidInput } from '@qualy/api-kit/schema'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { type FirstRead, firstScreen } from '@qualy/web-rsc/first-screen'
import { settle } from '@qualy/web-rsc/queries'
import { readApiExit, renderRequest } from '@qualy/web-rsc/request'
import { publicationApi } from './api.ts'
import PublicationsPage from './PublicationsPage.tsx'
import { ManageOutline } from './manage/ManageOutline.tsx'
import {
  accountsRead,
  checksRead,
  detailRead,
  listRead,
  managedOf,
  resultsRead,
  unitsRead,
} from './reads.ts'
import { SORTS, TABS } from './manage/tabs.ts'

// The same page as a server draws it: which publications there are, the one the
// address names or the page opens on, and what the open tab of it holds, read
// as the reader.

const recordId = Schema.is(uuidInput)

export default function Publications({
  params = {},
}: {
  params?: Readonly<Record<string, string | undefined>>
}) {
  const { searchParams } = renderRequest().url
  const said = (name: string) => searchParams.get(name) ?? ''
  const tab = TABS.find((one) => one === said('tab')) ?? 'results'
  return firstScreen(<ManageOutline tab={tab} />, async () => {
    const page = <PublicationsPage />
    const batchId = params['batchId']
    if (!recordId(batchId)) return { page }
    const listed = listRead(batchId)
    const listKey = queryKeyOf('assessmentPublication', 'listPublications', listed)
    const list = readApiExit(
      publicationApi,
      (client) => client.assessmentPublication.listPublications(listed),
      { key: listKey },
    )
    const reads: FirstRead[] = [{ key: listKey, exit: list }]
    const answer = settle(await list)
    const open =
      answer.kind === 'answer' ? managedOf(answer.value.items, said('publication')) : undefined
    if (open !== undefined) {
      const { id } = open
      const detail = detailRead(id)
      const detailKey = queryKeyOf('assessmentPublication', 'getPublication', detail)
      reads.push({
        key: detailKey,
        exit: readApiExit(
          publicationApi,
          (client) => client.assessmentPublication.getPublication(detail),
          { key: detailKey },
        ),
      })
      if (tab === 'results') {
        const unit = recordId(said('unit')) ? said('unit') : ''
        const units = unitsRead(id)
        const unitsKey = queryKeyOf('assessmentPublication', 'listPublicationUnits', units)
        const results = resultsRead(id, unit)
        const resultsKey = queryKeyOf('assessmentPublication', 'getPublicationResults', results)
        const only = said('only')
        const accounts = accountsRead(id, {
          unit,
          q: said('q'),
          sort: SORTS.find((one) => one === said('sort')) ?? 'rank',
          only: only === 'moved' || only === 'unseen' ? only : '',
          page: pageNumber(searchParams.get('page') ?? undefined),
        })
        const accountsKey = queryKeyOf('assessmentPublication', 'listPublicationAccounts', accounts)
        reads.push(
          {
            key: unitsKey,
            exit: readApiExit(
              publicationApi,
              (client) => client.assessmentPublication.listPublicationUnits(units),
              { key: unitsKey },
            ),
          },
          {
            key: resultsKey,
            exit: readApiExit(
              publicationApi,
              (client) => client.assessmentPublication.getPublicationResults(results),
              { key: resultsKey },
            ),
          },
          {
            key: accountsKey,
            exit: readApiExit(
              publicationApi,
              (client) => client.assessmentPublication.listPublicationAccounts(accounts),
              { key: accountsKey },
            ),
          },
        )
      }
      if (tab === 'checks' || open.state === 'draft') {
        const checks = checksRead(id)
        const checksKey = queryKeyOf('assessmentPublication', 'getPublicationChecks', checks)
        reads.push({
          key: checksKey,
          exit: readApiExit(
            publicationApi,
            (client) => client.assessmentPublication.getPublicationChecks(checks),
            { key: checksKey },
          ),
        })
      }
    }
    return { page, reads }
  })
}
