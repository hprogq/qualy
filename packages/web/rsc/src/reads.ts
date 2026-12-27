import type { QueryKey } from '@tanstack/query-core'
import { Effect } from 'effect'
import type { HttpApi, HttpApiClient, HttpApiGroup } from 'effect/http-api'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import type { FirstRead } from './first-screen.tsx'
import { readApiExit } from './request.ts'

/**
 * The reads of one group of an api, each named as the page names it: by its
 * endpoint and what is asked, which is the key the page finds it under.
 */
export const readsOf = <ApiId extends string, Groups extends HttpApiGroup.Constraint>(
  api: HttpApi.HttpApi<ApiId, Groups>,
  group: string,
) => {
  type Client = HttpApiClient.Client<Groups>
  const as = <A, E>(key: QueryKey, read: (client: Client) => Effect.Effect<A, E>): FirstRead => ({
    key,
    exit: readApiExit(api, read, { key }),
  })
  return {
    one: <A, E>(
      endpoint: string,
      input: unknown,
      read: (client: Client) => Effect.Effect<A, E>,
    ): FirstRead => as(queryKeyOf(group, endpoint, input), read),
    /** the first of a list that is read a page at a time, under the name the page adds to its key */
    pages: <A, E>(
      endpoint: string,
      input: unknown,
      name: string,
      read: (client: Client) => Effect.Effect<A, E>,
      /** what the page begins at: nothing for a list that is walked by a cursor */
      from?: number,
    ): FirstRead =>
      as([...queryKeyOf(group, endpoint, input), name], (client) =>
        Effect.map(read(client), (page) => ({ pages: [page], pageParams: [from] })),
      ),
  }
}
