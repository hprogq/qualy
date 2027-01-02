import { isIP } from 'node:net'
import { Context, Effect } from 'effect'
import { HttpServerRequest, HttpServerResponse } from 'effect/http'
import { HEALTH_LIVE_PATH, HEALTH_READY_PATH } from '@qualy/api-kit'
import { localeOfRequest } from '@qualy/api-kit/locale'
import { RequestContext } from '@qualy/api-kit/request'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { QUALY_RELEASE_ENDPOINT } from '@qualy/release-contract'

// An address that is none of this deployment's.
//
// Somebody came by the machine's IP address, or by a name that only happens to
// point here. There is no tenant to speak for and nothing to show, so the
// answer is the one for a page that is not there, before anybody is asked who
// they are. A browser is told so on a page of its own, which names neither the
// product nor where it is: whoever pointed their name here is not helped along.
// What a deployment is checked by has no tenant: whether it is up and which
// release it serves are answered at any address.
//
// An address beneath the deployment's own that no tenant has, or could have,
// is a different matter: somebody mistyped theirs, and the application tells
// them so, with the way to the ones there are.

const ANYWHERE: ReadonlySet<string> = new Set([
  HEALTH_LIVE_PATH,
  HEALTH_READY_PATH,
  QUALY_RELEASE_ENDPOINT,
])

const pathOf = (url: string) => url.split(/[?#]/, 1)[0]!

const WORDS = {
  'zh-CN': { title: '无法访问此页面', hint: '网址可能有误，请核对后重试' },
  'en-US': {
    title: "This page can't be opened",
    hint: 'The address may be wrong. Check it and try again',
  },
} satisfies Record<SupportedLocale, { title: string; hint: string }>

const page = (locale: SupportedLocale) => {
  const { title, hint } = WORDS[locale]
  return `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="robots" content="noindex"><title>${title}</title><style>body{box-sizing:border-box;display:flex;flex-direction:column;align-items:center;min-height:100vh;min-height:100dvh;margin:0;padding:40px 24px;background:light-dark(#fcfcfb,#11100e);color:light-dark(#1b1a17,#e9e7e4);font:14px/1.6 system-ui,sans-serif;text-align:center}body::before{content:"";flex:1}body::after{content:"";flex:2}h1{margin:0 0 8px;font-size:20px;line-height:1.4;font-weight:600}p{margin:0;color:light-dark(#6b6966,#918f8c)}</style></head><body><h1>${title}</h1><p>${hint}</p></body></html>`
}

const notFoundPage = (locale: SupportedLocale) =>
  HttpServerResponse.text(page(locale), {
    status: 404,
    contentType: 'text/html; charset=utf-8',
    headers: {
      'cache-control': 'no-store',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
      'x-content-type-options': 'nosniff',
      vary: 'accept, accept-language, cookie',
    },
  })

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
      if (addressed.kind !== 'nowhere' || addressed.beneath) return httpApp
      const request = Context.getUnsafe(fiber.context, HttpServerRequest.HttpServerRequest)
      if (ANYWHERE.has(pathOf(request.url))) return httpApp
      const answer = request.headers['accept']?.includes('text/html')
        ? notFoundPage(localeOfRequest(request))
        : notFound
      const name = (publicHost ?? '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '')
      if (told || isIP(name) === 0) return Effect.succeed(answer)
      told = true
      return Effect.as(
        Effect.logInfo(
          `somebody came by the IP address ${name}, which is no tenant's, and was told it is not found; QUALY_TENANT names the one it should be`,
        ),
        answer,
      )
    })
}
