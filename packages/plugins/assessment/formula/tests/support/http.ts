// The api of formulas as a page reaches it: a request, and what comes back of
// it, with every service of the plugin behind it. Nothing listens on a port.

import { Api } from '@qualy/api-kit/local'
import { schemaRefusals } from '@qualy/api-kit/schema-refusal'
import { UserPlacement } from '@qualy/auth-contract'
import {
  Authenticated,
  AuthRequired,
  CurrentDisplayName,
  CurrentUser,
} from '@qualy/auth-contract/session'
import { configurationAccessLayer } from '@qualy/plugin-assessment/server/configuration-access'
import { scoringAuthoringAccessLayer } from '@qualy/plugin-assessment/server/scoring-authoring-access'
import { runSql } from '@qualy/plugin-database/testkit'
import type { Principal } from '@qualy/rbac-contract'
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
import { sql } from 'kysely'
import { formulaApiGroup } from '../../src/api.ts'
import { formulaApiHandlers } from '../../src/server/handlers.ts'
import type { ScoringServices } from './scoring.ts'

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

const placement = Layer.effect(
  UserPlacement,
  Effect.map(Effect.context<ScoringServices>(), (services) => ({
    primaryNode: (tenantId: string, userId: string) =>
      runSql<{ nodeId: string }>(sql`
        select primary_org_node_id as "nodeId" from users
         where tenant_id = ${tenantId} and id = ${userId}`).pipe(
        Effect.map(({ rows }) => rows[0] ?? null),
        Effect.orDie,
        Effect.provideContext(services),
      ),
  })),
)

const api = Api.local(formulaApiGroup)

/** serves the services this effect runs with, and hands out browsers for its people */
export const served = Effect.gen(function* () {
  const services = yield* Effect.context<ScoringServices>()
  const web = yield* Effect.acquireRelease(
    Effect.sync(() =>
      HttpRouter.toWebHandler(
        Layer.merge(
          HttpApiBuilder.layer(api).pipe(Layer.provide(formulaApiHandlers)),
          schemaRefusals,
        ).pipe(
          Layer.provideMerge(
            Layer.mergeAll(
              session,
              placement,
              configurationAccessLayer,
              scoringAuthoringAccessLayer,
              HttpServer.layerServices,
            ),
          ),
          Layer.provideMerge(Layer.succeedContext(services)),
        ),
        { disableLogger: true },
      ),
    ),
    ({ dispose }) => Effect.promise(dispose),
  )
  const handle = (request: Request) => web.handler(request, Context.empty())

  return Effect.fnUntraced(function* ({ tenantId, userId }: Principal) {
    const person = `${tenantId}/${userId}`
    /** the client the pages use */
    const { assessmentFormula: client } = yield* HttpApiClient.make(api, {
      baseUrl: ORIGIN,
      transformClient: HttpClient.mapRequest(HttpClientRequest.setHeader(PERSON, person)),
    }).pipe(
      Effect.provide(
        FetchHttpClient.layer.pipe(
          Layer.provide(
            Layer.succeed(FetchHttpClient.Fetch, (input, init) => handle(new Request(input, init))),
          ),
        ),
      ),
    )
    /** what no page would send: the client reads an address before it asks */
    const get = (path: string) =>
      Effect.promise(async () => {
        const response = await handle(
          new Request(`${ORIGIN}/api/assessment${path}`, { headers: { [PERSON]: person } }),
        )
        const text = await response.text()
        return {
          status: response.status,
          tag: text === '' ? undefined : (JSON.parse(text) as { _tag?: string })._tag,
        }
      })
    return { client, get }
  })
})
