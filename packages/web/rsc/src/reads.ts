import type { QueryKey } from '@tanstack/query-core'
import { Effect, Exit } from 'effect'
import type { HttpApi, HttpApiClient, HttpApiGroup } from 'effect/http-api'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { wholeList, type PageOf, type PageQuery } from '@qualy/web-runtime/whole-list'
import type { FirstRead } from './first-screen.tsx'
import { readApiExit, readWhenDrawn } from './request.ts'

/** a list read whole, ended as one Exit: the joined list, or the page that did not end in an answer */
const wholeExit = async <const Rows extends string, P extends PageOf<Rows>>(
  read: (query: PageQuery) => Promise<Exit.Exit<P, unknown>>,
  rows: Rows,
): Promise<Exit.Exit<P, unknown>> => {
  let ended: Exit.Exit<P, unknown> | undefined
  try {
    return Exit.succeed(
      await wholeList<Rows, P>(async (query) => {
        const page = await read(query)
        if (Exit.isSuccess(page)) return page.value
        ended = page
        throw new Error('a page of the list ended without an answer')
      }, rows),
    )
  } catch (error) {
    if (ended !== undefined) return ended
    throw error
  }
}

/**
 * The reads of one group of an api, each named as the page names it: by its
 * endpoint and what is asked, which is the key the page finds it under.
 */
export const readsOf = <ApiId extends string, Groups extends HttpApiGroup.Constraint>(
  api: HttpApi.HttpApi<ApiId, Groups>,
  group: string,
) => {
  type Client = HttpApiClient.Client<Groups>
  const as = <A, E>(
    key: QueryKey,
    read: (client: Client) => Effect.Effect<A, E>,
    first?: { readonly from?: unknown },
  ): FirstRead => ({
    key,
    exit: readApiExit(api, read, first === undefined ? { key } : { key, first }),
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
      from?: number | null,
    ): FirstRead =>
      as(
        [...queryKeyOf(group, endpoint, input), name],
        (client) => Effect.map(read(client), (page) => ({ pages: [page], pageParams: [from] })),
        { from },
      ),
    /** a list the page holds whole, under the name of the list itself (@qualy/web-runtime/whole-list) */
    whole: <const Rows extends string, P extends PageOf<Rows>, E>(
      endpoint: string,
      input: unknown,
      rows: Rows,
      read: (client: Client, query: PageQuery) => Effect.Effect<P, E>,
    ): FirstRead => {
      const key = queryKeyOf(group, endpoint, input)
      return {
        key,
        exit: readWhenDrawn(
          () => wholeExit((query) => readApiExit(api, (client) => read(client, query)), rows),
          () => ({ key, whole: { rows } }),
        ),
      }
    },
  }
}
