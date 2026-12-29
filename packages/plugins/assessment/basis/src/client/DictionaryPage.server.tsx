import { Exit, Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { type FirstRead, firstScreen } from '@qualy/web-rsc/first-screen'
import { readApiExit, renderRequest } from '@qualy/web-rsc/request'
import { basisApi } from './api.ts'
import { DictionaryOutline } from './dictionaries/DictionaryOutline.tsx'
import { ofList, viewOf } from './dictionaries/place.ts'
import { dictionaryRead, sheetRead } from './dictionaries/reads.ts'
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

/** the list from its first row on, as far as it is read at once */
const sheetOf = (dictionaryId: string, edition: string | null): FirstRead => {
  const read = sheetRead(dictionaryId, edition)
  const key = queryKeyOf('assessmentBasis', 'getDictionarySheet', read)
  return {
    key,
    exit: readApiExit(basisApi, (client) => client.assessmentBasis.getDictionarySheet(read), {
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
    const edition = searchParams.get('edition') ?? ''
    const detail = detailOf(dictionaryId)
    if (!ofList(viewOf(searchParams.get('view') ?? ''))) return { page, reads: [detail] }
    // the list somebody works with needs nothing of the dictionary to be asked for
    if (edition === '') return { page, reads: [detail, sheetOf(dictionaryId, null)] }
    const found = await detail.exit
    if (!Exit.isSuccess(found)) return { page, reads: [detail] }
    const { editions, draft, current } = found.value
    const older = editions.find(
      ({ number, id }) => String(number) === edition && !(draft === null && id === current?.id),
    )
    return { page, reads: [detail, sheetOf(dictionaryId, older?.id ?? null)] }
  })
}
