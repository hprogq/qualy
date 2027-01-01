import { createHash } from 'node:crypto'
import { Effect, Layer } from 'effect'
import { HttpRouter, HttpServer } from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'
import { sql } from 'kysely'
import { runSql } from '@qualy/plugin-database/testkit'
import { Api } from '@qualy/api-kit/local'
import { assembledLayer } from '@qualy/api-kit/assembled'
import { requestContext } from '@qualy/api-kit/request'
import { servedAt } from '@qualy/api-kit/testkit'
import { QUALY_API_PREFIX } from '@qualy/api-kit'
import {
  layer as sessionLayer,
  presenceLayer,
  viewerLayer,
} from '@qualy/plugin-auth/server/session'
import { AuthConfig } from '@qualy/plugin-auth/server/sign-in'
import { assessmentApiGroup } from '../../src/api.ts'
import { assessmentApiHandlers } from '../../src/server/http/index.ts'
import { AssessmentLive } from '../../src/live/service.ts'
import { catalogLayers } from './catalogs.ts'
import { one, stack } from './round.ts'

// The group as it is served: over the wire, with sessions, so a test proves
// what a request gets back rather than what the service answers.

const COOKIE = 'qualy_session'

/** signs people in under tokens of the test's choosing */
export const signIn = (tenantId: string, tokens: Readonly<Record<string, string>>) =>
  Effect.gen(function* () {
    const door = one<{ id: string }>(
      yield* runSql(sql`
        insert into auth_providers (tenant_id, code, type, name, is_system)
        values (${tenantId}, 'local', 'local', 'Local', true) returning id`),
    ).id
    for (const [token, userId] of Object.entries(tokens)) {
      const hash = createHash('sha256').update(token).digest('hex')
      yield* runSql(sql`
        insert into sessions (tenant_id, user_id, auth_provider_id, token_hash, expires_at)
        values (${tenantId}, ${userId}, ${door}, ${hash}, now() + interval '1 day')`)
    }
  })

/** the group over a test database, at the address of one institution, asked with a token `signIn` gave out */
export const serveAssessment = (url: string, tenantSlug: string) => {
  const authConfig = Layer.succeed(
    AuthConfig,
    AuthConfig.of({
      sessionTtlSeconds: 3600,
      secureCookies: false,
      sessionCookieName: COOKIE,
    }),
  )
  const web = HttpRouter.toWebHandler(
    HttpApiBuilder.layer(Api.local(assessmentApiGroup)).pipe(
      Layer.provide(assessmentApiHandlers),
      Layer.provideMerge(
        Layer.mergeAll(
          AssessmentLive.layer.pipe(Layer.provide(assembledLayer)),
          Layer.mergeAll(sessionLayer, viewerLayer, presenceLayer).pipe(Layer.provide(authConfig)),
          catalogLayers,
          HttpServer.layerServices,
        ),
      ),
      Layer.provideMerge(stack(url)),
    ),
    { disableLogger: true, middleware: requestContext({ addresses: servedAt(tenantSlug) }) },
  )
  const send = (
    token: string,
    path: string,
    payload?: unknown,
    method: string = payload === undefined ? 'GET' : 'POST',
  ) =>
    web.handler(
      new Request(`http://127.0.0.1${QUALY_API_PREFIX}${path}`, {
        method,
        ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
        headers: {
          // a request made by hand says itself where it is sent
          host: '127.0.0.1',
          cookie: `${COOKIE}=${token}`,
          ...(payload === undefined ? {} : { 'content-type': 'application/json' }),
        },
      }),
    )
  return {
    dispose: web.dispose,
    /** the answer as it came, for what is not json */
    send,
    ask: async (token: string, path: string, payload?: unknown, method?: string) => {
      const response = await send(token, path, payload, method)
      // a request the contract itself turns away is answered without a body
      const text = await response.text()
      const body = (text === '' ? {} : JSON.parse(text)) as Record<string, unknown>
      return { status: response.status, body }
    },
  }
}
