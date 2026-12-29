import { Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import { answersOf } from '@qualy/web-rsc/queries'
import { readApiExit, renderRequest } from '@qualy/web-rsc/request'
import { basisApi } from './api.ts'
import DictionariesPage from './DictionariesPage.tsx'
import { dictionariesRead, OFFERED, PENDING, pendingRead, placeOf } from './library/reads.ts'
import { dictionariesAnswer, unitsAnswer } from './read.server.ts'

// The dictionaries as a server draws them (docs/adr/0012-rsc-data-mode.md):
// whatever the address has open, read as the page reads it and handed to it.

const namesUnit = Schema.is(uuidInput)

export default async function Dictionaries() {
  const { searchParams } = renderRequest().url
  const place = placeOf((key) => searchParams.get(key) ?? '')
  const answers: Parameters<typeof answersOf>[0][number][] = [dictionariesAnswer(), unitsAnswer()]
  if (place.at === PENDING) {
    const read = pendingRead(place)
    const key = queryKeyOf('assessmentBasis', 'listPendingDictionaries', read)
    answers.push({
      key,
      exit: readApiExit(
        basisApi,
        (client) => client.assessmentBasis.listPendingDictionaries(read),
        { key },
      ),
    })
  } else if (place.at === '' || place.at === OFFERED || namesUnit(place.at)) {
    const read = dictionariesRead(place)
    const key = queryKeyOf('assessmentBasis', 'listDictionaries', read)
    answers.push({
      key,
      exit: readApiExit(basisApi, (client) => client.assessmentBasis.listDictionaries(read), {
        key,
      }),
    })
  }
  return (
    <QueryHydration {...await answersOf(answers)}>
      <DictionariesPage />
    </QueryHydration>
  )
}
