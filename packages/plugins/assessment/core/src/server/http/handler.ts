import { Api } from '@qualy/api-kit/plugin'
import type { HttpApi, HttpApiEndpoint, HttpApiGroup } from 'effect/http-api'
import { assessmentApiGroup } from '../../api.ts'

// The handlers of one group, written in several files.

export const local = Api.local(assessmentApiGroup)

type Endpoints =
  typeof local extends HttpApi.HttpApi<string, infer Groups>
    ? HttpApiGroup.EndpointsWithIdentifier<Groups, 'assessment'>
    : never
type Named<Name extends Endpoints['identifier']> = HttpApiEndpoint.WithIdentifier<Endpoints, Name>

type Handlers = {
  readonly [Name in Endpoints['identifier']]?: HttpApiEndpoint.Handler<
    Named<Name>,
    HttpApiEndpoint.MiddlewareError<Named<Name>>,
    // what a handler needs is its own to say: it stays in the type that comes back
    any
  >
}

/** some of the endpoints with their handlers, each typed by the contract */
export const handlersOf = <const Some extends Handlers>(
  some: Some & { readonly [Name in Exclude<keyof Some, keyof Handlers>]: never },
): Some => some

/** the handler of an endpoint that reads and answers on the bare request */
export const rawHandler = <const Name extends Endpoints['identifier'], R>(
  _name: Name,
  handler: HttpApiEndpoint.HandlerRaw<Named<Name>, HttpApiEndpoint.MiddlewareError<Named<Name>>, R>,
) => handler
