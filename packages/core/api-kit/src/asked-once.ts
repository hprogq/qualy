import { Context, Effect } from 'effect'
import { HttpServerRequest } from 'effect/http'

// What one reading request has asked already.
//
// The answer to one read is put together by parts that do not know of one
// another: each asks for the round, who the reader is in it and what the
// stage in hand opens, in the same words with the same values. For as long as
// one request that changes nothing takes, the answer is the same, and asking
// again only takes a trip. So such a request carries what it has asked, and
// whoever sends the questions (plugin-database's statements) looks there
// first.
//
// It is the request's and nobody else's: made for a GET or a HEAD as it comes
// in, and shut when its answer is made. A body that streams on after that
// asks for itself, and a socket, whose request goes on for as long as
// somebody watches, never has one.

export interface Asked {
  /** answers by the words and the values they were asked with */
  readonly answers: Map<string, Promise<unknown>>
  /** false once the request has been answered: nothing is looked for here after that */
  open: boolean
}

export const AskedOnce = Context.Reference<Asked | null>('@qualy/api-kit/AskedOnce', {
  defaultValue: () => null,
})

/** serve middleware: a request that only reads asks each thing once */
export const askingOnce = <A, E, R>(
  httpApp: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R | HttpServerRequest.HttpServerRequest> =>
  Effect.flatMap(HttpServerRequest.HttpServerRequest, (request) => {
    const reads = request.method === 'GET' || request.method === 'HEAD'
    if (!reads || request.headers['upgrade'] !== undefined) return httpApp
    const asked: Asked = { answers: new Map(), open: true }
    return httpApp.pipe(
      Effect.provideService(AskedOnce, asked),
      Effect.ensuring(
        Effect.sync(() => {
          asked.open = false
          asked.answers.clear()
        }),
      ),
    )
  })
