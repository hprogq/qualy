import { Context, Effect, Layer } from 'effect'
import {
  FetchHttpClient,
  HttpClient,
  HttpClientRequest,
  HttpRouter,
  HttpServer,
  HttpServerRequest,
} from 'effect/http'
import { HttpApiBuilder, HttpApiClient } from 'effect/http-api'
import { Api } from '@qualy/api-kit/local'
import { schemaRefusals } from '@qualy/api-kit/schema-refusal'
import {
  Authenticated,
  AuthRequired,
  CurrentDisplayName,
  CurrentUser,
} from '@qualy/auth-contract/session'
import type { Principal } from '@qualy/rbac-contract'
import { basisApiGroup } from '../../src/api.ts'
import { basisApiHandlers } from '../../src/server/http/index.ts'
import type { stackFor } from './world.ts'

// The api of the plugin as a page reaches it: a request, and what comes back
// of it, with every service behind it. Nothing listens on a port.

const ORIGIN = 'http://qualy.test'
/** who a request is from; how a session is told is not this plugin's subject */
const PERSON = 'x-test-person'

const session = Layer.succeed(
  Authenticated,
  Authenticated.of((answered) =>
    Effect.gen(function* () {
      const { headers } = yield* HttpServerRequest.HttpServerRequest
      const [tenantId, userId] = (headers[PERSON] ?? '').split('/')
      if (!tenantId || !userId) return yield* new AuthRequired()
      return yield* answered.pipe(
        Effect.provideService(CurrentUser, { tenantId, userId, sessionId: userId }),
        Effect.provideService(CurrentDisplayName, 'Somebody'),
      )
    }),
  ),
)

const api = Api.local(basisApiGroup)

/** serves the services this effect runs with, and hands out the client the pages use */
export const served = Effect.gen(function* () {
  const services = yield* Effect.context<Layer.Success<ReturnType<typeof stackFor>>>()
  const web = yield* Effect.acquireRelease(
    Effect.sync(() =>
      HttpRouter.toWebHandler(
        Layer.merge(
          HttpApiBuilder.layer(api).pipe(Layer.provide(basisApiHandlers)),
          schemaRefusals,
        ).pipe(
          Layer.provideMerge(Layer.merge(session, HttpServer.layerServices)),
          Layer.provideMerge(Layer.succeedContext(services)),
        ),
        { disableLogger: true },
      ),
    ),
    ({ dispose }) => Effect.promise(dispose),
  )
  return ({ tenantId, userId }: Principal) =>
    HttpApiClient.make(api, {
      baseUrl: ORIGIN,
      transformClient: HttpClient.mapRequest(
        HttpClientRequest.setHeader(PERSON, `${tenantId}/${userId}`),
      ),
    }).pipe(
      Effect.map((client) => client.assessmentBasis),
      Effect.provide(
        FetchHttpClient.layer.pipe(
          Layer.provide(
            Layer.succeed(FetchHttpClient.Fetch, (input, init) =>
              web.handler(new Request(input, init), Context.empty()),
            ),
          ),
        ),
      ),
    )
})
