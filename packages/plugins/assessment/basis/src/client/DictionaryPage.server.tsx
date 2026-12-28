import { Exit, Schema } from 'effect'
import { pageNumber, uuidInput } from '@qualy/api-kit/schema'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { type FirstRead, firstScreen } from '@qualy/web-rsc/first-screen'
import { readApiExit, renderRequest } from '@qualy/web-rsc/request'
import { basisApi } from './api.ts'
import { DictionaryOutline } from './dictionaries/DictionaryOutline.tsx'
import { viewOf } from './dictionaries/place.ts'
import { dictionaryRead, repeatedRead, rowsRead } from './dictionaries/reads.ts'
import DictionaryPage from './DictionaryPage.tsx'

// One dictionary as a server draws it (docs/adr/0012-rsc-data-mode.md): the
// one the address names, and the page of it that is open, each read as the
// page reads it and handed to it.

const namesDictionary = Schema.is(uuidInput)

const detailOf = (dictionaryId: string) => {
  const read = dictionaryRead(dictionaryId)
  const key = queryKeyOf('assessmentBasis', 'getDictionary', read)
  return {
    key,
    exit: readApiExit(basisApi, (client) => client.assessmentBasis.getDictionary(read), { key }),
  }
}

const rowsOf = (dictionaryId: string, place: Parameters<typeof rowsRead>[1]): FirstRead => {
  const read = rowsRead(dictionaryId, place)
  const key = queryKeyOf('assessmentBasis', 'listDictionaryRows', read)
  return {
    key,
    exit: readApiExit(basisApi, (client) => client.assessmentBasis.listDictionaryRows(read), {
      key,
    }),
  }
}

const repeatedOf = (dictionaryId: string, page: number): FirstRead => {
  const read = repeatedRead(dictionaryId, page)
  const key = queryKeyOf('assessmentBasis', 'listRepeatedNames', read)
  return {
    key,
    exit: readApiExit(basisApi, (client) => client.assessmentBasis.listRepeatedNames(read), {
      key,
    }),
  }
}

export default function DictionaryOnServer({
  params = {},
}: {
  params?: Readonly<Record<string, string | undefined>>
}) {
  const dictionaryId = params['dictionaryId']
  return firstScreen(<DictionaryOutline />, async () => {
    const page = <DictionaryPage />
    // an address that cannot name a dictionary is not asked about
    if (dictionaryId === undefined || !namesDictionary(dictionaryId)) return { page }
    const { searchParams } = renderRequest().url
    const view = viewOf(searchParams.get('view') ?? '')
    const at = pageNumber(searchParams.get('page') ?? '')
    const edition = searchParams.get('edition') ?? ''
    const detail = detailOf(dictionaryId)
    if (view === 'repeated') {
      return { page, reads: [detail, repeatedOf(dictionaryId, at)] }
    }
    if (view !== 'rows') return { page, reads: [detail] }
    const search = (searchParams.get('search') ?? '').trim()
    // the rows somebody works with need nothing of the dictionary to be asked for
    if (edition === '') {
      return {
        page,
        reads: [detail, rowsOf(dictionaryId, { edition: null, search, page: at })],
      }
    }
    const found = await detail.exit
    if (!Exit.isSuccess(found)) return { page, reads: [detail] }
    const { editions, draft, current } = found.value
    const older = editions.find(
      ({ number, id }) => String(number) === edition && !(draft === null && id === current?.id),
    )
    return {
      page,
      reads: [detail, rowsOf(dictionaryId, { edition: older?.id ?? null, search, page: at })],
    }
  })
}
