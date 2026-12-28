import { Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import { answersOf } from '@qualy/web-rsc/queries'
import { readApiExit, renderRequest } from '@qualy/web-rsc/request'
import { basisApi } from './api.ts'
import ChartersPage from './ChartersPage.tsx'
import { chartersRead, IMPORTS, importsRead, OFFERED, placeOf } from './library/reads.ts'
import { overviewAnswer } from './read.server.ts'

// The library as a server draws it (docs/adr/0012-rsc-data-mode.md): whatever
// the address has open, read as the page reads it and handed to it.

const namesUnit = Schema.is(uuidInput)

export default async function Library() {
  const { searchParams } = renderRequest().url
  const place = placeOf((key) => searchParams.get(key) ?? '')
  const answers = [overviewAnswer()]
  if (place.at === IMPORTS) {
    const read = importsRead(place)
    const key = queryKeyOf('assessmentBasis', 'listCharterImports', read)
    answers.push({
      key,
      exit: readApiExit(basisApi, (client) => client.assessmentBasis.listCharterImports(read), {
        key,
      }),
    } as never)
  } else if (place.at === '' || place.at === OFFERED || namesUnit(place.at)) {
    const read = chartersRead(place)
    const key = queryKeyOf('assessmentBasis', 'listCharters', read)
    answers.push({
      key,
      exit: readApiExit(basisApi, (client) => client.assessmentBasis.listCharters(read), { key }),
    } as never)
  }
  return (
    <QueryHydration {...await answersOf(answers)}>
      <ChartersPage />
    </QueryHydration>
  )
}
