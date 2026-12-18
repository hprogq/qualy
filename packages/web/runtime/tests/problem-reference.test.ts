import { describe, expect, it } from 'vitest'
import { Effect, Schema } from 'effect'
import { FetchHttpClient } from 'effect/http'
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from 'effect/http-api'
import { QUALY_REQUEST_ID_HEADER } from '@qualy/api-kit'
import { clientFor } from '../src/data/api.ts'
import { problemReferenceOf, recordingReference } from '../src/feedback/problem-reference.ts'

// The number a section that cannot load quotes: the server's id for the
// request that failed, read off the response and kept with the failure the
// section is handed, for a domain refusal as for a failure nothing declares.

class ProbeFailed extends Schema.TaggedError<ProbeFailed>()(
  'PROBE_FAILED',
  {},
  { httpApiStatus: 500, identifier: 'ProbeFailed' },
) {}

const api = HttpApi.make('reference-under-test').add(
  HttpApiGroup.make('probe').add(
    HttpApiEndpoint.get('read', '/probe/read', {
      success: Schema.Struct({ msg: Schema.String }),
      error: ProbeFailed,
    }),
  ),
)

const requestId = '0b5e4c1a-7d2f-4e8a-9c63-1f8d2a7b4e90'

const answering =
  (answer: () => Response): typeof globalThis.fetch =>
  async () =>
    answer()

const read = (answer: () => Response) =>
  Effect.runPromise(
    Effect.flip(
      recordingReference(
        Effect.gen(function* () {
          const client = yield* clientFor(api, 'http://qualy.test')
          return yield* client.probe.read()
        }),
      ),
    ).pipe(Effect.provideService(FetchHttpClient.Fetch, answering(answer))),
  )

describe('the problem number a failed read carries', () => {
  it('is the request id of the response a declared failure came on', async () => {
    const error = await read(
      () =>
        new Response(JSON.stringify({ _tag: 'PROBE_FAILED' }), {
          status: 500,
          headers: { 'content-type': 'application/json', [QUALY_REQUEST_ID_HEADER]: requestId },
        }),
    )
    expect(error).toMatchObject({ _tag: 'PROBE_FAILED' })
    expect(problemReferenceOf(error)).toBe(requestId)
  })

  it('is kept for a failure nothing declares, such as a body that is not json', async () => {
    const error = await read(
      () =>
        new Response('<html>bad gateway</html>', {
          status: 502,
          headers: { 'content-type': 'text/html', [QUALY_REQUEST_ID_HEADER]: requestId },
        }),
    )
    expect(problemReferenceOf(error)).toBe(requestId)
  })

  it('is absent where the server named no request', async () => {
    const error = await read(
      () =>
        new Response(JSON.stringify({ _tag: 'PROBE_FAILED' }), {
          status: 500,
          headers: { 'content-type': 'application/json' },
        }),
    )
    expect(problemReferenceOf(error)).toBeUndefined()
  })
})
