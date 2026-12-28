import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { QueryHydration } from '@qualy/web-runtime/query-hydration'
import {
  actLogFigure,
  peopleViewFigure,
  type PeopleViewFigureContext,
  peopleViews,
  usersPageActions,
} from '@qualy/ui-contract'
import {
  readApiExit,
  renderRequest,
  type RequestedSlot,
  type SurfacePrefetch,
} from '@qualy/web-rsc/request'
import { answersOf } from '@qualy/web-rsc/queries'
import { authApi } from '../api.ts'
import { PEOPLE_LOG, peoplePlaceOf, peopleRead, personRead } from './users/reads.ts'
import UsersPage from './UsersPage.tsx'

// The people as a server draws them (docs/adr/0012-rsc-data-mode.md): the
// units they stand at, the page of them the address says, and whoever it says
// is open beside it.

const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/**
 * What other plugins do with people as a whole stands among the page's own keys from
 * the first. So does what they say of what they keep, where the page is still at its
 * contents: on a phone it begins with those.
 */
export const prefetch: SurfacePrefetch = async ({ manifest, url }) => {
  const drawn = (slot: string, contexts?: readonly unknown[]): readonly RequestedSlot[] =>
    (manifest.slots[slot] ?? []).map(({ id }) => ({
      kind: 'slot',
      slot,
      id,
      ...(contexts === undefined ? {} : { contexts }),
    }))
  const { listed, within } = peoplePlaceOf((key) => url.searchParams.get(key) ?? '')
  const views = (manifest.collections[peopleViews.key] ?? []) as readonly { readonly id: string }[]
  return {
    slotReferences: [
      ...drawn(usersPageActions.key),
      ...(listed || within !== ''
        ? []
        : [
            ...drawn(
              peopleViewFigure.key,
              views.map(({ id }) => ({ view: id }) satisfies PeopleViewFigureContext),
            ),
            ...drawn(actLogFigure.key, [PEOPLE_LOG]),
          ]),
    ],
  }
}

export default async function Users() {
  const search = renderRequest().url.searchParams
  const place = peoplePlaceOf((key) => search.get(key) ?? '')
  const frame = queryKeyOf('identity', 'getPeopleFrame', undefined)
  const read = peopleRead(place, place.personId)
  const list = queryKeyOf('identity', 'listPeople', read)
  const person = personRead(place.personId)
  const detail = queryKeyOf('identity', 'getUser', person)
  const ways = queryKeyOf('identity', 'listUserEntrances', person)
  const handed = await answersOf([
    {
      key: frame,
      exit: readApiExit(authApi, (client) => client.identity.getPeopleFrame(), { key: frame }),
    },
    {
      // whose units the figures of the contents are of, whatever is open
      key: list,
      exit: readApiExit(authApi, (client) => client.identity.listPeople(read), { key: list }),
    },
    ...(ID.test(place.personId)
      ? [
          {
            key: detail,
            exit: readApiExit(authApi, (client) => client.identity.getUser(person), {
              key: detail,
            }),
          },
          {
            key: ways,
            exit: readApiExit(authApi, (client) => client.identity.listUserEntrances(person), {
              key: ways,
            }),
          },
        ]
      : []),
  ])
  return (
    <QueryHydration {...handed}>
      <UsersPage />
    </QueryHydration>
  )
}
