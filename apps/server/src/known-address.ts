import { isIP } from 'node:net'
import { Context, Effect } from 'effect'
import { HttpServerRequest, HttpServerResponse } from 'effect/http'
import { HEALTH_LIVE_PATH, HEALTH_READY_PATH } from '@qualy/api-kit'
import { RequestContext } from '@qualy/api-kit/request'
import { QUALY_RELEASE_ENDPOINT } from '@qualy/release-contract'

// An address that is none of this deployment's.
//
// Somebody came by the machine's IP address, or by a name that only happens to
// point here. There is no institution to speak for and nothing to show, so the
// answer is the one for a page that is not there, before anybody is asked who
// they are. What a deployment is checked by has no institution: whether it is
// up and which release it serves are answered at any address.
//
// An address beneath the deployment's own that no institution has is a
// different matter, and is not known here: somebody mistyped theirs, and the
// application tells them so.

const ANYWHERE: ReadonlySet<string> = new Set([
  HEALTH_LIVE_PATH,
  HEALTH_READY_PATH,
  QUALY_RELEASE_ENDPOINT,
])

const pathOf = (url: string) => url.split(/[?#]/, 1)[0]!

const notFound = HttpServerResponse.text('Not Found\n', {
  status: 404,
  headers: { 'cache-control': 'no-store' },
})

export const knownAddress = () => {
  // once in a process: bots come by the address of every machine there is
  let told = false
  return <E, R>(
    httpApp: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>,
  ): Effect.Effect<
    HttpServerResponse.HttpServerResponse,
    E,
    R | HttpServerRequest.HttpServerRequest | RequestContext
  > =>
    Effect.withFiber((fiber) => {
      const { addressed, publicHost } = Context.getUnsafe(fiber.context, RequestContext)
      if (addressed.kind !== 'nowhere') return httpApp
      const request = Context.getUnsafe(fiber.context, HttpServerRequest.HttpServerRequest)
      if (ANYWHERE.has(pathOf(request.url))) return httpApp
      const name = (publicHost ?? '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '')
      if (told || isIP(name) === 0) return Effect.succeed(notFound)
      told = true
      return Effect.as(
        Effect.logInfo(
          `somebody came by the IP address ${name}, which is no institution's, and was told it is not found; QUALY_TENANT names the one it should be`,
        ),
        notFound,
      )
    })
}
