import { Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import { answersOf } from '@qualy/web-rsc/queries'
import { readApiExit, renderRequest } from '@qualy/web-rsc/request'
import { basisApi } from './api.ts'
import { dictionariesRead, listPlaceOf } from './dictionaries/reads.ts'
import DictionariesPage from './DictionariesPage.tsx'
import { OFFERED } from './library/reads.ts'

// The dictionaries as a server draws them (docs/adr/0012-rsc-data-mode.md):
// whatever the address has open, read as the page reads it and handed to it.

const namesUnit = Schema.is(uuidInput)

export default async function Dictionaries() {
  const { searchParams } = renderRequest().url
  const place = listPlaceOf((key) => searchParams.get(key) ?? '')
  const counted = queryKeyOf('assessmentBasis', 'dictionaryOverview')
  const answers = [
    {
      key: counted,
      exit: readApiExit(basisApi, (client) => client.assessmentBasis.dictionaryOverview(), {
        key: counted,
      }),
    },
  ]
  if (place.at === '' || place.at === OFFERED || namesUnit(place.at)) {
    const read = dictionariesRead(place)
    const key = queryKeyOf('assessmentBasis', 'listDictionaries', read)
    answers.push({
      key,
      exit: readApiExit(basisApi, (client) => client.assessmentBasis.listDictionaries(read), {
        key,
      }),
    } as never)
  }
  return (
    <QueryHydration {...await answersOf(answers)}>
      <DictionariesPage />
    </QueryHydration>
  )
}
