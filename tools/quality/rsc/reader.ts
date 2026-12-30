import type { Browser, Locator, Page } from 'playwright'
import { QUALY_LOCALE_COOKIE } from '@qualy/api-kit'
import { CURRENT_CLIENT_PROTOCOL } from '@qualy/release-contract'
import { PAGES_AHEAD_PATH } from '@qualy/ui-contract'
import { accounts, site } from './run.ts'

// A reader of the site: signed in, holding a page, and waiting for it.

/**
 * Code run in the page, as source: this program is type-checked for node,
 * and what runs in a browser is the browser's to type.
 */
export const inPage = <A>(page: Page, source: string) => page.evaluate<A>(source)

/** resolves once the page's react has taken the document over */
export const hydrated = (page: Page) =>
  // a function, not source: a predicate given as a string is evaluated in the
  // page, which the policy under test rightly refuses
  page.waitForFunction(
    () =>
      typeof (globalThis as { __reactRouterDataRouter?: unknown }).__reactRouterDataRouter ===
      'object',
    undefined,
    { timeout: 15_000 },
  )

export const signIn = async (who: keyof typeof accounts): Promise<string> => {
  const response = await fetch(`${site}/api/auth/local/local/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(accounts[who]),
  })
  if (response.status !== 200) throw new Error(`${who} could not sign in: ${response.status}`)
  const line = response.headers.getSetCookie().find((cookie) => cookie.includes('qualy_session='))
  if (line === undefined) throw new Error(`${who} signed in without a session cookie`)
  return line.split(';', 1)[0]!
}

export const manifestOf = async (cookie: string) =>
  (await (await fetch(`${site}/api/app/manifest`, { headers: { cookie } })).json()) as {
    viewer: string
    identity?: string
  }

/** the release and protocol a page of this build says on its navigations */
export const pageOf = async () => {
  const html = await (await fetch(`${site}/login`)).text()
  const release = /data-release="([^"]+)"/.exec(html)?.[1]
  if (release === undefined) throw new Error('the document names no release')
  return { release, protocol: String(CURRENT_CLIENT_PROTOCOL) }
}

// Contexts that only exercise a signed-in page can share a session. The
// sign-in and sign-out checks create their own sessions through the form.
export const browserSessions = new Map<keyof typeof accounts, string>()

/** the session everything but a sign-in itself goes by: too many of those, and one is asked for a challenge */
export const sessionOf = async (who: keyof typeof accounts): Promise<string> => {
  const cookie = browserSessions.get(who) ?? (await signIn(who))
  browserSessions.set(who, cookie)
  return cookie
}

/** a browser signed in as `who`, with the document's own scripts on or off */
export const signedInContext = async (
  browser: Browser,
  who: keyof typeof accounts,
  options: {
    readonly javaScriptEnabled?: boolean
    readonly width?: number
    readonly timezoneId?: string
    readonly locale?: string
    /**
     * False for a reader whose pages are drawn by the server at the press, as they
     * are wherever they could not be fetched ahead of it.
     */
    readonly ahead?: boolean
  } = {},
) => {
  const context = await browser.newContext({
    javaScriptEnabled: options.javaScriptEnabled ?? true,
    viewport: { width: options.width ?? 1400, height: 900 },
    ...(options.timezoneId === undefined ? {} : { timezoneId: options.timezoneId }),
    ...(options.locale === undefined ? {} : { locale: options.locale }),
  })
  if (options.ahead === false)
    await context.route(
      (url) => url.pathname === PAGES_AHEAD_PATH,
      (route) => route.abort('failed'),
    )
  const cookie = await sessionOf(who)
  await context.addCookies([
    { name: 'qualy_session', value: cookie.slice('qualy_session='.length), url: site },
    ...(options.locale === undefined
      ? []
      : [{ name: QUALY_LOCALE_COOKIE, value: options.locale, url: site }]),
  ])
  return context
}

// Playwright's visibility check treats opacity: 0 as visible. A server
// document must paint its content even when the browser cannot hydrate it.
// A part that is a different tree at another width is in the html twice, the
// stylesheet showing one (AtWidth): the one shown is what has to be painted.
export const painted = async (located: Locator): Promise<boolean> => {
  const element = located.filter({ visible: true }).first()
  return (await element.count()) > 0 && paintedOne(element)
}

/** the same of what comes in with a movement of its own: it is there once that is under way */
export const paintedSoon = async (located: Locator): Promise<boolean> => {
  const until = Date.now() + 2_000
  while (!(await painted(located))) {
    if (Date.now() > until) return false
    await located.page().waitForTimeout(40)
  }
  return true
}

export const paintedOne = async (element: Locator): Promise<boolean> =>
  (await element.isVisible()) &&
  (await element.evaluate((node) => {
    type Ancestor = { readonly parentElement: Ancestor | null }
    const browser = globalThis as unknown as {
      getComputedStyle(element: Ancestor): { readonly opacity: string }
    }
    for (
      let ancestor = node as unknown as Ancestor | null;
      ancestor;
      ancestor = ancestor.parentElement
    ) {
      if (browser.getComputedStyle(ancestor).opacity === '0') return false
    }
    return true
  }))
