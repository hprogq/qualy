import type { HttpApi, HttpApiEndpoint, HttpApiGroup } from 'effect/http-api'

// The handlers of one group, written in several files.
//
// Upstream types a handler where it is chained onto its group, which keeps a
// group's handlers in one expression. A group of any size is written an area
// at a time instead: each area is an object of handlers typed by the same
// contract here, and the group is built from all of them.

type EndpointsOf<Local, Id extends string> =
  Local extends HttpApi.HttpApi<string, infer Groups>
    ? HttpApiGroup.EndpointsWithIdentifier<Groups, Id>
    : never

type Named<
  Endpoints extends HttpApiEndpoint.Constraint,
  Name extends Endpoints['identifier'],
> = HttpApiEndpoint.WithIdentifier<Endpoints, Name>

type Handlers<Endpoints extends HttpApiEndpoint.Constraint> = {
  readonly [Name in Endpoints['identifier']]?: HttpApiEndpoint.Handler<
    Named<Endpoints, Name>,
    HttpApiEndpoint.MiddlewareError<Named<Endpoints, Name>>,
    // what a handler needs is its own to say: it stays in the type that comes back
    any
  >
}

export const handlersIn = <Local, const Id extends string>(_local: Local, _group: Id) => {
  type Endpoints = EndpointsOf<Local, Id>
  return {
    /** some of the endpoints with their handlers, each typed by the contract */
    handlersOf: <const Some extends Handlers<Endpoints>>(
      some: Some & { readonly [Name in Exclude<keyof Some, keyof Handlers<Endpoints>>]: never },
    ): Some => some,
    /** the handler of an endpoint that reads and answers on the bare request */
    rawHandler: <const Name extends Endpoints['identifier'], R>(
      _name: Name,
      handler: HttpApiEndpoint.HandlerRaw<
        Named<Endpoints, Name>,
        HttpApiEndpoint.MiddlewareError<Named<Endpoints, Name>>,
        R
      >,
    ) => handler,
  }
}
