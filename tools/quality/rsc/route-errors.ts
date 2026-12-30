import fs from 'node:fs/promises'
import path from 'node:path'
import type { BrowserContext, Page } from 'playwright'
import { primaryNavigation } from '@qualy/ui-contract'
import { repoRoot } from '../../lib/manifest.ts'

interface NavigationEntry {
  readonly target: { readonly kind: string; readonly path?: string }
}

/** A real failed Flight navigation, using the production build and its authorized links. */
export const acceptRouteErrors = async ({
  context,
  site,
  hydrated,
  check,
}: {
  readonly context: BrowserContext
  readonly site: string
  readonly hydrated: (page: Page) => Promise<unknown>
  readonly check: (name: string, ok: boolean, detail?: unknown) => void
}) => {
  try {
    await context.addCookies([{ name: 'qualy.locale', value: 'zh-CN', url: site }])
    const projection = (await (await context.request.get(`${site}/api/app/manifest`)).json()) as {
      collections: Record<string, NavigationEntry[]>
      pages: readonly { readonly path: string; readonly title?: string }[]
    }
    const paths = (projection.collections[primaryNavigation.key] ?? []).flatMap(({ target }) =>
      target.kind === 'page' && target.path !== undefined && !target.path.includes(':')
        ? [target.path]
        : [],
    )
    // the third is one nobody was on: a page just left is kept, and is not asked for again
    const [from, to, unseen] = [...new Set(paths)]
    if (from === undefined || to === undefined || unseen === undefined)
      throw new Error('Route error acceptance needs three authorized navigation entries')
    const page = await context.newPage()
    let documents = 0
    page.on('request', (request) => {
      if (request.isNavigationRequest()) documents++
    })
    await page.goto(`${site}${from}`)
    await hydrated(page)
    // the line is down until the reader is told so: a page and its frame are
    // asked for apart, and what a pointer near a link asks ahead fails unseen
    let attempts = 0
    let down = true
    await page.route(/\.rsc(?:\?|$)/, (route) => {
      attempts++
      return down ? route.abort('failed') : route.continue()
    })
    await page
      .locator(`a[href=${JSON.stringify(to)}]`)
      .first()
      .click()
    const error = page.getByTestId('route-error')
    await error.waitFor({ state: 'visible' })
    down = false
    check(
      'shows the product offline state for a failed RSC navigation, and no number for it',
      (await error.locator('[data-slot="resource-state"]').getAttribute('data-state')) ===
        'offline' && (await error.locator('[data-problem-reference]').count()) === 0,
    )
    const text = await page.locator('body').innerText()
    check(
      'keeps router diagnostics and implementation paths out of the error page',
      !/Unexpected Application Error|Hey developer|rendered-fetch\.ts|TypeError:/.test(text),
    )
    check(
      'keeps the document identity and styles on the route error',
      (await page.locator('html').getAttribute('data-release')) !== null &&
        (await page.evaluate<string>(
          "getComputedStyle(document.querySelector('[data-testid=route-error] h1')).fontSize",
        )) === '20px',
    )
    await page.evaluate('document.fonts.ready')
    const directory = path.join(repoRoot, 'node_modules/.cache/rsc-error-preview')
    await fs.mkdir(directory, { recursive: true })
    await page.screenshot({ path: path.join(directory, 'light.png'), animations: 'disabled' })
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.locator('html[data-mode="dark"][data-mantine-color-scheme="dark"]').waitFor()
    await page.screenshot({ path: path.join(directory, 'dark.png'), animations: 'disabled' })
    await error.getByRole('button', { name: '重试' }).click()
    await error.waitFor({ state: 'hidden' })
    check(
      'retries a failed RSC navigation successfully without a document reload',
      attempts >= 2 && documents === 1 && new URL(page.url()).pathname === to,
    )
    const realDocument = await context.request.get(`${site}${to}`)
    const routeTitle = projection.pages.find(({ path }) => path === to)?.title
    if (routeTitle !== undefined) {
      const title = `${routeTitle} - Qualy`
      const head = (await realDocument.text()).split('</head>', 1)[0] ?? ''
      const firstTitle = /<title>([^<]*)<\/title>/.exec(head)?.[1]
      check(
        'sends the authorized localized title in the original document head',
        firstTitle === title,
      )
      await page.waitForFunction((expected) => {
        const doc = (globalThis as { document?: { title: string } }).document
        return doc?.title === expected
      }, title)
      check('keeps the route title in sync after client navigation', (await page.title()) === title)
    }
    const requestId = realDocument.headers()['x-qualy-request-id']
    check(
      'the production document response carries a server request reference',
      typeof requestId === 'string' && /^[0-9a-f-]{36}$/i.test(requestId),
    )
    await page.unroute(/\.rsc(?:\?|$)/)
    await page.route(/\.rsc(?:\?|$)/, (route) =>
      route.fulfill({
        status: 503,
        headers: { 'x-qualy-request-id': requestId ?? '', 'content-type': 'text/html' },
        body: 'Unavailable',
      }),
    )
    await page
      .locator(`a[href=${JSON.stringify(unseen)}]`)
      .first()
      .click()
    const serverReference = page.locator('[data-problem-reference] code')
    await serverReference.waitFor()
    check(
      'the route failure shows the request reference from the response',
      (await serverReference.textContent()) === requestId,
    )

    await acceptMissingDocumentCode({ context, site, address: from, hydrated, check })

    const older = await context.newPage()
    await older.addInitScript('window.ReadableStream = undefined')
    await older.goto(`${site}${from}`)
    check(
      'missing browser capabilities show a standalone upgrade notice',
      (await older.locator('#qualy-browser-notice').isVisible()) &&
        !(await older.locator('#root').isVisible()),
    )
    const noticeLayout = await older.evaluate<{
      coversViewport: boolean
      centered: boolean
      background: string
    }>(`(() => {
      const notice = document.querySelector('#qualy-browser-notice')
      const rect = notice.getBoundingClientRect()
      const heading = notice.querySelector('h1').getBoundingClientRect()
      const hint = notice.querySelector('p').getBoundingClientRect()
      return {
        coversViewport: rect.left === 0 && rect.top === 0 && rect.right === innerWidth && rect.bottom === innerHeight,
        centered: Math.abs((heading.top + hint.bottom) / 2 - innerHeight / 2) < 2,
        background: getComputedStyle(notice).backgroundColor,
      }
    })()`)
    check(
      'the browser upgrade notice covers the viewport and centers its content',
      noticeLayout.coversViewport &&
        noticeLayout.centered &&
        noticeLayout.background === 'rgb(250, 250, 250)',
      noticeLayout,
    )
    await older.close()

    const browser = context.browser()
    if (browser !== null) {
      const withoutScripts = await browser.newContext({ javaScriptEnabled: false })
      try {
        const still = await withoutScripts.newPage()
        await still.goto(`${site}/login`)
        check(
          'disabled scripting has its own notice without hiding the server HTML',
          (await still.locator('.qualy-scripts-off').isVisible()) &&
            (await still.locator('#root').isVisible()),
        )
      } finally {
        await withoutScripts.close()
      }
    }
  } finally {
    await context.close()
  }
}

/**
 * The code of the document does not come: none of it, or what starts the page alone, which
 * then cannot read what the server sent it. No page of the product can be drawn either
 * way, and the document puts up the one it has brought along (apps/web/src/rsc/last-resort.ts).
 */
const acceptMissingDocumentCode = async ({
  context,
  site,
  address,
  hydrated,
  check,
}: {
  readonly context: BrowserContext
  readonly site: string
  readonly address: string
  readonly hydrated: (page: Page) => Promise<unknown>
  readonly check: (name: string, ok: boolean, detail?: unknown) => void
}) => {
  const html = await (await context.request.get(`${site}${address}`)).text()
  // what the document starts with, and everything that imports
  const starts = [...html.matchAll(/\bimport\("(\/assets\/[^"]+\.js)"\)/g)].map(([, file]) => file!)
  const entry = new Set<string>()
  const follow = async (file: string): Promise<void> => {
    if (entry.has(file)) return
    entry.add(file)
    const code = await (await context.request.get(`${site}${file}`)).text()
    await Promise.all(
      [...code.matchAll(/(?:^|[;}])\s*(?:import|export)\b[^;'"()]*?["']\.\/([^"']+\.js)["']/g)].map(
        ([, next]) => follow(`/assets/${next!}`),
      ),
    )
  }
  await Promise.all(starts.map(follow))
  for (const [what, comes] of [
    ['none of its code came', new Set<string>()],
    ['the code of the document did not come', entry],
  ] as const) {
    const page = await context.newPage()
    let arrived = 0
    let dropped = 0
    await page.route('**/assets/**/*.js', (route) => {
      if (comes.has(new URL(route.request().url()).pathname)) {
        arrived++
        return route.continue()
      }
      dropped++
      return route.abort('failed')
    })
    const [document] = await Promise.all([
      page.waitForResponse((answer) => answer.request().isNavigationRequest()),
      page.goto(`${site}${address}`, { waitUntil: 'commit' }),
    ])
    const last = page.locator('[data-qualy-emergency]')
    const shown = await last.waitFor({ timeout: 10_000 }).then(
      () => true,
      () => false,
    )
    const text = await page.locator('body').innerText()
    check(
      `puts up its own error page where ${what}`,
      starts.length > 0 &&
        dropped > 0 &&
        arrived >= comes.size &&
        shown &&
        !/Application Error|TypeError/.test(text),
      { starts, arrived, dropped, text: text.slice(0, 200) },
    )
    const number = last.locator('[data-problem-reference] code')
    check(
      `and quotes the request the document came on where ${what}`,
      shown && (await number.textContent()) === document.headers()['x-qualy-request-id'],
    )
    await page.unroute('**/assets/**/*.js')
    const back = shown
      ? await last
          .locator('[data-emergency-primary]')
          .click()
          .then(() => hydrated(page))
          .then(
            () => page.locator('[data-qualy-emergency]').count(),
            () => -1,
          )
      : -1
    check(`and is left for the page itself once its code comes, where ${what}`, back === 0, back)
    await page.close()
  }
}
