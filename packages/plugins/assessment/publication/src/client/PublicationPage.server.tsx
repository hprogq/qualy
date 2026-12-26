import { Schema } from 'effect'
import { pageNumber, uuidInput } from '@qualy/api-kit/schema'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { type FirstRead, firstScreen } from '@qualy/web-rsc/first-screen'
import { settle } from '@qualy/web-rsc/queries'
import { readApiExit, renderRequest } from '@qualy/web-rsc/request'
import { publicationApi } from './api.ts'
import PublicationPage from './PublicationPage.tsx'
import { PaperOutline } from './paper/PaperOutline.tsx'
import { mineRead, openingOf, peopleRead, seenRead, standingRead } from './reads.ts'

// The publications as a server draws them for one of the round's people
// (docs/adr/0012-rsc-data-mode.md): which there are, the one the page opens
// on, and of that one where the reader stands and the others as far as they
// are opened.

const recordId = Schema.is(uuidInput)

export default function Publication({
  params = {},
}: {
  params?: Readonly<Record<string, string | undefined>>
}) {
  return firstScreen(<PaperOutline />, async () => {
    const page = <PublicationPage />
    const batchId = params['batchId']
    if (!recordId(batchId)) return { page }
    const { searchParams } = renderRequest().url
    const said = (name: string) => searchParams.get(name) ?? ''
    const reads: FirstRead[] = []
    const mine = mineRead(batchId)
    const listKey = queryKeyOf('assessmentPublication', 'listMyPublications', mine)
    const list = readApiExit(
      publicationApi,
      (client) => client.assessmentPublication.listMyPublications(mine),
      { key: listKey },
    )
    reads.push({ key: listKey, exit: list })
    const answer = settle(await list)
    const opening =
      answer.kind === 'answer'
        ? openingOf(answer.value.publications, said('publication'))
        : undefined
    if (opening !== undefined) {
      const seen = seenRead(opening.id)
      const seenKey = queryKeyOf('assessmentPublication', 'getMyPublication', seen)
      const shown = readApiExit(
        publicationApi,
        (client) => client.assessmentPublication.getMyPublication(seen),
        { key: seenKey },
      )
      reads.push({ key: seenKey, exit: shown })
      const paper = settle(await shown)
      if (paper.kind === 'answer' && paper.value.mine !== null) {
        const { list: others, mine: own } = paper.value
        const level =
          (own.places.find((place) => place.level === said('level')) ?? own.places[0])?.level ??
          null
        if (level !== null) {
          const standing = standingRead(opening.id, level)
          const key = queryKeyOf('assessmentPublication', 'getMyStanding', standing)
          reads.push({
            key,
            exit: readApiExit(
              publicationApi,
              (client) => client.assessmentPublication.getMyStanding(standing),
              { key },
            ),
          })
        }
        if (others !== null) {
          const people = peopleRead(opening.id, level, {
            q: said('q'),
            unit: said('unit'),
            order: said('order'),
            page: pageNumber(searchParams.get('page') ?? undefined),
          })
          const key = queryKeyOf('assessmentPublication', 'listPublicationPeople', people)
          reads.push({
            key,
            exit: readApiExit(
              publicationApi,
              (client) => client.assessmentPublication.listPublicationPeople(people),
              { key },
            ),
          })
        }
      }
    }
    return { page, reads }
  })
}
