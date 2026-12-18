import { Context, Effect } from 'effect'

// The server's name for a request that went wrong, kept with the failure the
// page is handed.
//
// Every api response says which request it was (x-qualy-request-id), and the
// server's log files what went wrong under that id. The typed client decodes
// a failure into a tagged value and the response it came on is gone, so the
// id is read off the response as it arrives and filed against the failure
// the call ends with: a section that cannot load can then name the problem
// the way a whole page that cannot load already does.

/** where one call's response leaves its request id, while the call runs */
export const ResponseReference = Context.Reference<{ id: string | undefined } | undefined>(
  '@qualy/web-runtime/ResponseReference',
  { defaultValue: () => undefined },
)

const references = new WeakMap<object, string>()

/** the server's request id for the response a failure came on, where there was one */
export const problemReferenceOf = (error: unknown): string | undefined =>
  typeof error === 'object' && error !== null ? references.get(error) : undefined

/** runs one call, filing the request id of a failed response against its failure */
export const recordingReference = <A, E, R>(
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
  Effect.suspend(() => {
    const box: { id: string | undefined } = { id: undefined }
    return effect.pipe(
      Effect.provideService(ResponseReference, box),
      Effect.tapError((error) =>
        Effect.sync(() => {
          if (box.id !== undefined && typeof error === 'object' && error !== null)
            references.set(error, box.id)
        }),
      ),
    )
  })
