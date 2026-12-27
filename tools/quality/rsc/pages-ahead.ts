import type { Browser, Page } from 'playwright'
import { PAGES_AHEAD_PATH, pagesAheadHref, type PageAhead } from '@qualy/ui-contract'
import { hydrated, manifestOf, pageOf, sessionOf, signedInContext } from './reader.ts'
import { IDENTITY_HEADER, PROTOCOL_HEADER, RELEASE_HEADER } from './requests.ts'
import { check, site } from './run.ts'

// Going from page to page without the server being asked for one of them: what a
// navigation leads to is fetched while the page on screen has nothing else to do,
// and put up from that at the press (docs/adr/0012-rsc-data-mode.md).

/** as wide as a desk, with the rail of the workspace beside the page */
const RAIL = '[data-testid="workspace-rail"] a[href]'

const RECOVERY = '[data-release-recovery]'

/** what the page on screen still waits for, as far as it can be seen */
const greyIn = (page: Page) =>
  page.evaluate<number>(
    `[...document.querySelectorAll('main [data-slot="skeleton"], main [data-slot="spinner"]')].filter((one) => one.checkVisibility()).length`,
  )

const settled = async (page: Page) => {
  const until = Date.now() + 10_000
  while (Date.now() < until && (await greyIn(page)) > 0) await page.waitForTimeout(50)
  return (await greyIn(page)) === 0
}

/** opens a page and stays until what its navigation leads to is here, code and all */
const openedWith = async (page: Page, address: string) => {
  const answered = page.waitForResponse(
    (response) => new URL(response.url()).pathname === PAGES_AHEAD_PATH,
    { timeout: 15_000 },
  )
  await page.goto(site + address)
  await hydrated(page)
  const response = await answered
  await page.waitForLoadState('networkidle')
  // a line of what is fetched after another, with a moment of nothing in between
  let last = Date.now()
  const heard = () => {
    last = Date.now()
  }
  page.on('request', heard)
  const until = Date.now() + 15_000
  while (Date.now() < until && Date.now() - last < 1_500) await page.waitForTimeout(50)
  page.off('request', heard)
  return response
}

const everyPage = async (browser: Browser, batch: string) => {
  const context = await signedInContext(browser, 'admin')
  try {
    const page = await context.newPage()
    const wrong: string[] = []
    page.on('pageerror', (error) => wrong.push(error.message))
    const overview = `/assessment/batches/${batch}`
    const response = await openedWith(page, overview)
    const lines = (await response.text()).split('\n').map((line) => JSON.parse(line) as PageAhead)
    const rail = await page.evaluate<string[]>(
      `[...document.querySelectorAll('${RAIL}')].map((link) => link.getAttribute('href'))`,
    )
    check(
      'fetches every page of the navigation ahead, privately and in one request',
      rail.length > 5 &&
        rail.every((href) => lines.some(({ pathname, framed }) => pathname === href && !framed)) &&
        lines.every(({ code, flight }) => code.named.length > 0 && flight.length > 0) &&
        response.headers()['cache-control'] === 'private, no-store',
      { rail, lines: lines.map(({ pathname, framed }) => `${pathname} ${String(framed)}`) },
    )
    let drawn = 0
    await page.route(/\.rsc(?:\?|$)/, (route) => {
      drawn += 1
      return route.abort('failed')
    })
    await page.evaluate('window.__same = true')
    const twice: string[] = []
    const unfinished: string[] = []
    for (const href of rail.filter((one) => one !== overview)) {
      const asked = new Map<string, number>()
      const hear = (request: { url(): string; method(): string }) => {
        const url = new URL(request.url())
        if (!url.pathname.startsWith('/api/') || request.method() !== 'GET') return
        const name = url.pathname + url.search
        asked.set(name, (asked.get(name) ?? 0) + 1)
      }
      page.on('request', hear)
      await page.locator(`${RAIL}[href="${href}"]`).first().click()
      await page.waitForURL(site + href)
      if (!(await settled(page))) unfinished.push(href)
      await page.waitForTimeout(250)
      page.off('request', hear)
      for (const [name, times] of asked) if (times > 1) twice.push(`${href}: ${name}`)
    }
    check(
      'opens every page of the navigation without asking the server for one',
      drawn === 0 && unfinished.length === 0 && wrong.length === 0,
      { drawn, unfinished, wrong },
    )
    check('reads what each of them shows once', twice.length === 0, twice)
    check(
      'keeps the document through all of it',
      (await page.evaluate<boolean>('window.__same === true')) &&
        (await page.getByTestId('route-error').count()) === 0,
    )
  } finally {
    await context.close()
  }
}

/** a page is there before anything it shows is, and says so in its own shape */
const beforeItsReads = async (browser: Browser, batch: string) => {
  const context = await signedInContext(browser, 'admin', { width: 390 })
  try {
    const page = await context.newPage()
    const overview = `/assessment/batches/${batch}`
    await openedWith(page, overview)
    let answer = () => {}
    const held = new Promise<void>((resolve) => {
      answer = resolve
    })
    await page.route('**/api/**', async (route) => {
      await held
      await route.continue().catch(() => {})
    })
    const stages = `${overview}/phases`
    const pressed = Date.now()
    await page.locator(`[data-testid="bottom-bar"] a[href="${stages}"]`).click()
    await page.waitForURL(site + stages, { timeout: 5_000 })
    const outline = page.locator('main [data-slot="skeleton"]').filter({ visible: true }).first()
    await outline.waitFor({ timeout: 5_000 }).catch(() => {})
    const took = Date.now() - pressed
    const grey = await greyIn(page)
    const heading = await page.locator('main').getByRole('heading').first().textContent()
    answer()
    check(
      'puts a page up in its own shape before anything it reads is there',
      took < 1_500 && grey > 0 && (heading ?? '') !== '' && (await settled(page)),
      { took, grey, heading },
    )
  } finally {
    await context.close()
  }
}

/** the network goes while a page is only being read */
const cutOff = async (browser: Browser, batch: string) => {
  const context = await signedInContext(browser, 'admin')
  try {
    const page = await context.newPage()
    let gone = false
    let missed = 0
    await page.route('**/assets/**', (route) => {
      if (!gone) return route.continue()
      missed += 1
      return route.abort('internetdisconnected')
    })
    await page.goto(`${site}/assessment/batches/${batch}`)
    await hydrated(page)
    gone = true
    await page.waitForTimeout(3_500)
    const links = page.locator(RAIL)
    for (const at of [2, 4]) {
      await links.nth(at).hover()
      await page.waitForTimeout(250)
    }
    check(
      'does not stop a page over code that nobody opened yet',
      missed > 0 && (await page.locator(RECOVERY).count()) === 0,
      { missed },
    )
    gone = false
    const href = (await links.nth(4).getAttribute('href'))!
    await links.nth(4).click()
    await page.waitForURL(site + href)
    check(
      'fetches it with the press once the network is back',
      (await settled(page)) && (await page.locator(RECOVERY).count()) === 0,
    )
  } finally {
    await context.close()
  }
}

/** what somebody may not open is not told to them, and nothing to a page that says nothing of itself */
const onlyTheirs = async () => {
  const cookie = await sessionOf('student')
  const { release, protocol } = await pageOf()
  const headers = {
    cookie,
    [RELEASE_HEADER]: release,
    [PROTOCOL_HEADER]: protocol,
    [IDENTITY_HEADER]: (await manifestOf(cookie)).identity!,
  }
  const asked = pagesAheadHref([
    { pathname: '/organization/users', framed: true },
    { pathname: '/account', framed: true },
    { pathname: '/nowhere', framed: false },
  ])
  const answer = await fetch(site + asked, { headers })
  const pages = (await answer.text())
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as PageAhead)
  check(
    'names the pages ahead that are the reader\u2019s, and says nothing of the others',
    answer.status === 200 && pages.length === 1 && pages[0]?.pathname === '/account',
    { status: answer.status, pages: pages.map(({ pathname }) => pathname) },
  )
  const again = await fetch(
    site + pagesAheadHref([{ pathname: '/account', framed: true }], pages[0]?.stamp),
    {
      headers,
    },
  )
  check('has nothing to send while nothing has changed', again.status === 204, again.status)
  const unsaid = await fetch(site + asked, { headers: { cookie } })
  await unsaid.body?.cancel()
  const other = await fetch(`${site}${PAGES_AHEAD_PATH}?page=//elsewhere.example/a`, { headers })
  await other.body?.cancel()
  check(
    'answers no page that does not say whose it is, and no other question',
    unsaid.status === 409 && other.status === 400,
    { unsaid: unsaid.status, other: other.status },
  )
}

export const acceptPagesAhead = async (browser: Browser, batch: string) => {
  await onlyTheirs()
  await Promise.all([
    everyPage(browser, batch),
    beforeItsReads(browser, batch),
    cutOff(browser, batch),
  ])
}
