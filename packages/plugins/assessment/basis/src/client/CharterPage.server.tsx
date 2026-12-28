import { Exit, Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { firstScreen } from '@qualy/web-rsc/first-screen'
import { readApiExit, renderRequest } from '@qualy/web-rsc/request'
import { basisApi } from './api.ts'
import { CharterOutline } from './charter/CharterOutline.tsx'
import { charterRead, contentRead } from './charter/reads.ts'
import CharterPage from './CharterPage.tsx'

// One charter as a server draws it (docs/adr/0012-rsc-data-mode.md): the
// charter the address names, and the edition of it that is open, each read as
// the page reads it and handed to it.

const namesCharter = Schema.is(uuidInput)

const charterOf = (charterId: string) => {
  const read = charterRead(charterId)
  const key = queryKeyOf('assessmentBasis', 'getCharter', read)
  return {
    key,
    exit: readApiExit(basisApi, (client) => client.assessmentBasis.getCharter(read), { key }),
  }
}

const contentOf = (charterId: string, editionId: string) => {
  const read = contentRead(charterId, editionId)
  const key = queryKeyOf('assessmentBasis', 'getCharterContent', read)
  return {
    key,
    exit: readApiExit(basisApi, (client) => client.assessmentBasis.getCharterContent(read), {
      key,
    }),
  }
}

export default function CharterOnServer({
  params = {},
}: {
  params?: Readonly<Record<string, string | undefined>>
}) {
  const charterId = params['charterId']
  return firstScreen(<CharterOutline />, async () => {
    const page = <CharterPage />
    // an address that cannot name a charter is not asked about
    if (charterId === undefined || !namesCharter(charterId)) return { page }
    const charter = charterOf(charterId)
    const found = await charter.exit
    if (!Exit.isSuccess(found)) return { page, reads: [charter] }
    const { editions, draft, current } = found.value
    const asked = renderRequest().url.searchParams.get('edition')
    const edition =
      editions.find(({ number }) => String(number) === asked) ?? draft ?? current ?? editions[0]
    return {
      page,
      reads: [charter, ...(edition === undefined ? [] : [contentOf(charterId, edition.id)])],
    }
  })
}
