import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { ORDERS } from '../../audience.ts'
import { type PublicationAudience, publicationApi } from '../api.ts'
import { PEOPLE_PAGE, peopleRead, seenRead, standingRead } from '../reads.ts'
import type { PaperPlace } from './place.ts'

// Where a page of a publication gets what it shows: what its reader may see
// themselves; or the same for one of the people, as whoever publishes would
// have them see it - with the settings that are saved, or the ones they are
// still at. Two requests that answer in one shape, and only one of them is
// ever made.

export type PaperReader =
  | { readonly kind: 'own' }
  | {
      readonly kind: 'as'
      readonly participantId: string
      /** null for the settings that are saved */
      readonly audience: PublicationAudience | null
    }

/** what somebody is looking at stays while another is fetched */
const kept = {
  staleTime: 60_000,
  placeholderData: <Data>(previous: Data): Data => previous,
}

const asOf = (reader: PaperReader) =>
  reader.kind === 'as'
    ? { participantId: reader.participantId, audience: reader.audience }
    : { participantId: '', audience: null }

export function useSeen(publicationId: string | undefined, reader: PaperReader) {
  const query = useApiQuery(publicationApi).assessmentPublication
  const params = { publicationId: publicationId ?? '' }
  const known = publicationId !== undefined
  const own = useQuery({
    ...query.getMyPublication.queryOptions(seenRead(params.publicationId)),
    ...kept,
    enabled: known && reader.kind === 'own',
  })
  const as = useQuery({
    ...query.previewPublication.queryOptions({ params, payload: asOf(reader) }),
    ...kept,
    enabled: known && reader.kind === 'as',
  })
  return reader.kind === 'own' ? own : as
}

export function useStanding(publicationId: string, reader: PaperReader, level: string | null) {
  const query = useApiQuery(publicationApi).assessmentPublication
  const own = useQuery({
    ...query.getMyStanding.queryOptions(standingRead(publicationId, level ?? '')),
    ...kept,
    enabled: level !== null && reader.kind === 'own',
  })
  const as = useQuery({
    ...query.previewStanding.queryOptions({
      params: { publicationId },
      payload: { ...asOf(reader), level: level ?? '' },
    }),
    ...kept,
    enabled: level !== null && reader.kind === 'as',
  })
  return reader.kind === 'own' ? own : as
}

export function usePeople(
  publicationId: string,
  reader: PaperReader,
  asked: { readonly level: string | null; readonly place: PaperPlace; readonly open: boolean },
) {
  const query = useApiQuery(publicationApi).assessmentPublication
  const { level, place, open } = asked
  const order = ORDERS.find((one) => one === place.order)
  const own = useQuery({
    ...query.listPublicationPeople.queryOptions(peopleRead(publicationId, level, place)),
    ...kept,
    enabled: open && reader.kind === 'own',
  })
  const as = useQuery({
    ...query.previewPeople.queryOptions({
      params: { publicationId },
      payload: {
        ...asOf(reader),
        page: place.page,
        limit: PEOPLE_PAGE,
        ...(level === null ? {} : { level }),
        ...(place.q === '' ? {} : { q: place.q }),
        ...(place.unit === '' ? {} : { unitId: place.unit }),
        ...(order === undefined ? {} : { order }),
      },
    }),
    ...kept,
    enabled: open && reader.kind === 'as',
  })
  return reader.kind === 'own' ? own : as
}
