import fs from 'node:fs'
import path from 'node:path'
import type { Browser, Page } from 'playwright'
import { QUALY_ACTIVITY_HEADER, QUALY_LOCALE_COOKIE, QUALY_LOCALE_HEADER } from '@qualy/api-kit'
import { repoRoot } from '../../lib/manifest.ts'
import { hydrated, inPage, painted, paintedOne, paintedSoon, signedInContext } from './reader.ts'
import { accounts, check, site } from './run.ts'
import { ownReads } from './sessions.ts'

// First screens: what the server's own document already says, and that nothing
// of it moves once the page takes over.

export const batchListFirstScreen = async (browser: Browser, batch: string) => {
  const list = '/assessment/batches'
  const overview = `${list}/${batch}`
  const row = `[data-testid="round-row"][data-round="${batch}"]`
  const staticContext = await signedInContext(browser, 'admin', { javaScriptEnabled: false })
  const html = await staticContext.newPage()
  await html.goto(`${site}${list}?q=RSC%20acceptance&status=draft&page=1`)
  check('paints the filtered batch list without JavaScript', await painted(html.locator(row)))
  await html.goto(`${site}${list}?page=1`)
  check(
    'paints the account menu on the batch list without JavaScript',
    await painted(html.getByRole('button', { name: '系统管理员' })),
  )
  const listControls = (page: Page) =>
    inPage<{ view: string | null; key: string; border: string }>(
      page,
      `(() => {
      const key = document.querySelector('[data-view][aria-pressed="true"]')
      const search = document.querySelector('[data-slot="search-field"]')
      return { view: key.getAttribute('data-view'),
        key: getComputedStyle(key).backgroundColor,
        border: getComputedStyle(search).borderTopColor,
      }
    })()`,
    )
  const firstControls = await listControls(html)
  const malformed = await html.goto(`${site}${list}?q=${'x'.repeat(101)}`)
  check('keeps the batch list reachable with an invalid search', malformed?.status() === 200)
  await staticContext.close()

  const context = await signedInContext(browser, 'admin')
  const page = await context.newPage()
  const duplicateReads: string[] = []
  page.on('request', (request) => {
    const { pathname } = new URL(request.url())
    if (
      ['/api/assessment/rounds', '/api/assessment/rounds/front', '/api/auth/session'].includes(
        pathname,
      )
    ) {
      duplicateReads.push(pathname)
    }
  })
  await page.goto(`${site}${list}?page=1`)
  await hydrated(page)
  const finalControls = await listControls(page)
  check(
    'paints the chosen view and the search border before hydration',
    firstControls.view === 'list' &&
      finalControls.view === 'list' &&
      firstControls.key !== 'rgba(0, 0, 0, 0)' &&
      firstControls.key === finalControls.key &&
      firstControls.border !== 'rgba(0, 0, 0, 0)' &&
      firstControls.border === finalControls.border,
    { firstControls, finalControls },
  )
  await inPage(page, 'window.__same = true')
  const locale = await inPage<string>(page, 'document.documentElement.lang')
  const otherLocale = locale === 'zh-CN' ? 'en-US' : 'zh-CN'
  await context.addCookies([{ name: QUALY_LOCALE_COOKIE, value: otherLocale, url: site }])
  let requestedLocale: string | undefined
  let releaseProbe!: () => void
  const pendingProbe = new Promise<void>((resolve) => {
    releaseProbe = resolve
  })
  const manifestProbe = (url: URL) => url.pathname === '/api/app/manifest'
  await page.route(manifestProbe, async (route) => {
    await pendingProbe
    await route.continue()
  })
  let resume!: () => void
  const pending = new Promise<void>((resolve) => {
    resume = resolve
  })
  await page.route(
    (url) => url.pathname.startsWith(overview),
    async (route) => {
      if (new URL(route.request().url()).pathname.endsWith('.rsc')) {
        requestedLocale = route.request().headers()[QUALY_LOCALE_HEADER]
      }
      await pending
      await route.continue()
    },
  )
  try {
    const probing = page.waitForRequest((request) => manifestProbe(new URL(request.url())))
    await inPage(
      page,
      `(() => {
      const channel = new BroadcastChannel('qualy:session')
      channel.postMessage({ type: 'changed' })
      channel.close()
      document.addEventListener('click', () => performance.mark('qualy-test-click'), {
        capture: true, once: true,
      })
    })()`,
    )
    const probe = await probing
    await page.locator(row).getByRole('link').first().click()
    const progress = page.getByRole('progressbar').filter({ visible: true })
    const indicating = await progress
      .first()
      .waitFor({ timeout: 3_000 })
      .then(
        () => true,
        () => false,
      )
    check(
      'keeps the batch list on screen and indicates a pending navigation',
      indicating && (await painted(page.locator(row))),
    )
    check(
      'dispatches the RSC navigation without waiting for a background session probe',
      requestedLocale === locale && probe.headers()[QUALY_ACTIVITY_HEADER] === undefined,
    )
    check(
      'takes the batch list over without asking again',
      duplicateReads.length === 0,
      duplicateReads,
    )
  } finally {
    releaseProbe()
    resume()
  }
  await page.waitForURL(`${site}${overview}`)
  await page.getByTestId('batch-note').waitFor()
  const timing = await inPage(
    page,
    `(() => {
    const click = performance.getEntriesByName('qualy-test-click')[0]?.startTime
    const rsc = performance.getEntriesByType('resource').find((entry) =>
      new URL(entry.name).pathname === ${JSON.stringify(overview + '.rsc')}
    )
    return click === undefined ? null : {
      clickToFetchMs: rsc && Math.round(rsc.startTime - click),
      fetchToResponseMs: rsc?.responseStart && Math.round(rsc.responseStart - rsc.startTime),
      clickToOverviewMs: Math.round(performance.now() - click),
    }
  })()`,
  )
  console.log('rsc-acceptance: deliberately held navigation', timing)

  check(
    'shows the overview in the same document after navigation',
    (await paintedSoon(page.getByTestId('batch-note'))) &&
      (await inPage<boolean>(page, 'window.__same === true')),
  )
  check(
    'an open RSC document keeps its own language after the locale cookie changes',
    requestedLocale === locale &&
      (await inPage<string>(page, 'document.documentElement.lang')) === locale,
  )
  await context.close()
}

/**
 * A page's first screen, drawn by the server and taken over by the page: its
 * own content is painted before any of the application's own code runs -
 * the html, and the parts the server streamed after it, which React's own
 * inline scripts put in place - and once the page
 * is the reader's it asks for none of what the server read for it - until
 * the batch's live channel says otherwise, or for a few seconds where there
 * is none. In a phone's width in another time zone too, where what the
 * device says and the server cannot is the browser's to add, without the
 * tree disagreeing with the html.
 */
export const pageFirstScreen = async (
  browser: Browser,
  page: {
    readonly name: string
    readonly who: keyof typeof accounts
    readonly address: string
    /** the test id of the page's own content */
    readonly content: string
    /** the reads the server made for the page, by their api path and query */
    readonly reads: readonly RegExp[]
  },
) => {
  const still = await signedInContext(browser, page.who)
  const html = await still.newPage()
  // the application's modules never arrive: what is on screen is the server's
  await html.route('**/assets/**/*.js', (route) => route.abort())
  const documentResponse = await html.goto(`${site}${page.address}`)
  await html.waitForLoadState('load')
  // The stream may have delivered its hidden segment just before the load
  // event. React's inline script places it on a later animation frame, still
  // without the client entry. A segment left hidden must fail this check.
  const content = html.getByTestId(page.content).filter({ visible: true }).first()
  const drawn = await content.waitFor({ state: 'visible', timeout: 1_000 }).then(
    () => paintedOne(content),
    () => false,
  )
  if (!drawn) {
    const folder = path.join(repoRoot, 'node_modules/.cache/rsc-first-screen')
    fs.mkdirSync(folder, { recursive: true })
    const name = page.name.replaceAll(/[^a-z0-9]+/gi, '-')
    fs.writeFileSync(path.join(folder, `${name}-server.html`), await documentResponse!.text())
    fs.writeFileSync(path.join(folder, `${name}-browser.html`), await html.content())
    await html.screenshot({ path: path.join(folder, `${name}.png`) })
  }
  // what was on screen instead, to say why when it was not
  const instead = drawn
    ? []
    : await html.locator('[data-testid]').evaluateAll((nodes) =>
        (
          nodes as unknown as {
            getClientRects(): { readonly length: number }
            getAttribute(name: string): string | null
          }[]
        )
          .filter((node) => node.getClientRects().length > 0)
          .map((node) => node.getAttribute('data-testid')),
      )
  await still.close()
  for (const [width, timezoneId] of [
    [1400, undefined],
    [390, 'America/New_York'],
  ] as const) {
    const context = await signedInContext(browser, page.who, {
      width,
      ...(timezoneId === undefined ? {} : { timezoneId }),
    })
    const tab = await context.newPage()
    const mismatches: string[] = []
    tab.on('console', (message) => {
      if (/hydrat/i.test(message.text())) mismatches.push(message.text().slice(0, 300))
    })
    tab.on('pageerror', (error) => mismatches.push(error.message.slice(0, 300)))
    const asked = await ownReads(tab, page.address)
    const again = asked.filter((url) => page.reads.some((read) => read.test(url)))
    check(
      `draws ${page.name} in the html and takes it over without asking again (${width}px)`,
      drawn && again.length === 0 && mismatches.length === 0,
      { drawn, again, mismatches, ...(drawn ? {} : { instead }) },
    )
    await context.close()
  }
}

/** in a low window the rail of a round begins at the page that is open, before any script and after it */
export const railBegins = async (browser: Browser, batch: string) => {
  const viewport = { width: 1440, height: 460 }
  const place = (page: Page) =>
    inPage<{ at: number; longer: boolean; seen: boolean; faded: boolean }>(
      page,
      `(() => {
      const list = document.querySelector('[data-testid="rail-entries"]')
      const [room, open] = [list, list.querySelector('[data-rail-mark]')].map((one) =>
        one.getBoundingClientRect())
      return {
        at: list.scrollTop,
        longer: list.scrollHeight > list.clientHeight,
        seen: open.top >= room.top && open.bottom <= room.bottom + 1,
        faded: getComputedStyle(list).maskImage !== 'none',
      }
    })()`,
    )
  const address = `${site}/assessment/batches/${batch}/settings`
  const still = await signedInContext(browser, 'admin', { javaScriptEnabled: false })
  const awake = await signedInContext(browser, 'admin')
  try {
    const drawn = await still.newPage()
    await drawn.setViewportSize(viewport)
    await drawn.goto(address)
    const first = await place(drawn)
    const page = await awake.newPage()
    await page.setViewportSize(viewport)
    await page.goto(address)
    await hydrated(page)
    await inPage(page, 'new Promise((resolve) => setTimeout(resolve, 200))')
    const later = await place(page)
    check(
      'begins the rail of a round at the page that is open, and leaves it there',
      first.longer && first.at > 0 && first.seen && first.faded && later.at === first.at,
      { first, later },
    )
  } finally {
    await still.close()
    await awake.close()
  }
}

export const hydrationPositions = async (browser: Browser, batch: string) => {
  const context = await signedInContext(browser, 'admin')
  try {
    const list = '/assessment/batches'
    const overview = `${list}/${batch}`
    const plan = await context.request.put(`${site}/api${overview}/phases`, {
      data: { phases: [{ phaseKey: 'hydration-position', displayName: '复审审核期' }] },
    })
    if (!plan.ok()) throw new Error(`could not prepare the layout fixture: ${plan.status()}`)
    const { phases } = (await plan.json()) as { phases: readonly { id: string }[] }
    const started = await context.request.put(`${site}/api${overview}/phase`, {
      data: { to: phases[0]?.id },
    })
    if (!started.ok()) throw new Error(`could not start the layout fixture: ${started.status()}`)

    for (const address of [list, overview]) {
      const page = await context.newPage()
      const isList = address === list
      const anchor = isList
        ? page.locator('[data-shell-head]').getByRole('button', { name: '系统管理员' })
        : page.getByTestId('stage-key')
      const label = isList ? 'account trigger and the round in front' : 'current-stage control'
      const targets = isList
        ? // drawn for a desk and for a phone, one of which is on screen
          [
            anchor,
            ...['front-dial', 'enter-round'].map((id) =>
              page.getByTestId(id).filter({ visible: true }),
            ),
          ]
        : [anchor, page.getByTestId('stage-left').filter({ visible: true })]
      let release!: () => void
      const scripts = new Promise<void>((resolve) => {
        release = resolve
      })
      await page.route('**/*', async (route) => {
        if (route.request().resourceType() === 'script') await scripts
        await route.continue()
      })
      try {
        await page.clock.setFixedTime(new Date())
        await page.goto(`${site}${address}`, { waitUntil: 'commit' })
        await Promise.all(targets.map((target) => target.waitFor()))
        await inPage(page, 'document.fonts.ready.then(() => true)')
        const gutter = await inPage<number>(
          page,
          `(() => {
          const main = document.querySelector('main')
          const { borderLeftWidth, borderRightWidth } = getComputedStyle(main)
          return main.offsetWidth - main.clientWidth - parseFloat(borderLeftWidth) - parseFloat(borderRightWidth)
        })()`,
        )
        const before = await Promise.all(targets.map((target) => target.boundingBox()))
        release()
        await page.waitForFunction(
          () => (globalThis as { __routerInitialized?: boolean }).__routerInitialized === true,
        )
        await inPage(
          page,
          'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
        )
        const after = await Promise.all(targets.map((target) => target.boundingBox()))
        const close = after.every((box, index) => {
          const first = before[index]
          return (
            box !== null &&
            first != null &&
            (['x', 'y', 'width', 'height'] as const).every(
              (key) => Math.abs(box[key] - first[key]) <= 0.0625,
            )
          )
        })
        // both fill their room from the html on, so no gutter is kept for them
        check(`keeps the ${label} in place through hydration`, gutter === 0 && close, {
          gutter,
          before,
          after,
        })
      } finally {
        release()
        await page.close()
      }
    }
  } finally {
    await context.close()
  }
}

export const shellFirstPaint = async (browser: Browser) => {
  for (const [width, locale] of [
    [1440, 'zh-CN'],
    [390, 'zh-CN'],
    [1440, 'en-US'],
    [390, 'en-US'],
  ] as const) {
    const context = await signedInContext(browser, 'admin', { width, locale })
    try {
      let organizationNames: readonly string[] | undefined
      for (const address of ['/library/formulas', '/organization/tree', '/organization/users']) {
        const page = await context.newPage()
        const errors: string[] = []
        page.on('pageerror', (error) => errors.push(error.message))
        let resume!: () => void
        const scripts = new Promise<void>((resolve) => {
          resume = resolve
        })
        await page.route('**/*', async (route) => {
          if (route.request().resourceType() === 'script') await scripts
          await route.continue()
        })
        try {
          await page.goto(site + address, { waitUntil: 'commit' })
          const heading = page.getByRole('heading', { level: 1 })
          // on a phone each of them is a page under the first of its application, and
          // begins with a line of its own in the place of the product's
          const hand = width < 768
          const head = page
            .locator(hand ? '[data-slot="folio-under"]' : '[data-shell-head]')
            .filter({ visible: true })
            .first()
          const side = page.getByTestId('side-nav')
          await heading.waitFor()
          // drawn as a chart in a wide window, and in the hand as cards of the units
          // that stand under each other
          const treeRows = () =>
            inPage<readonly { name: string; says: string }[]>(
              page,
              `[...document.querySelectorAll('[data-testid="structure-chart"] [data-unit], [data-testid="structure-contents"] [data-line*="-"]')]
                .filter(row => row.getClientRects().length > 0)
                .map(row => ({
                  name: (row.querySelector('span span span') ?? row.querySelector('span')).textContent,
                  says: row.textContent,
                }))`,
            )
          if (address === '/organization/tree')
            await page
              .getByTestId('structure-chart')
              .or(page.getByTestId('structure-contents').locator('[data-line*="-"]'))
              .filter({ visible: true })
              .first()
              .waitFor()
          const rowsBefore = address === '/organization/tree' ? await treeRows() : null
          // the units among the contents, each with how many stand there
          const units = '[data-slot="folio-line"][data-line*="-"]'
          const unitLines = () =>
            inPage<readonly { name: string; says: string }[]>(
              page,
              `[...document.querySelectorAll('${units}')]
                .filter(line => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-/.test(line.dataset.line))
                .map(line => ({
                  name: line.querySelector('[data-line-key] > span').textContent,
                  says: line.textContent,
                }))`,
            )
          if (address === '/organization/users' && width >= 1280) {
            await page.locator(units).first().waitFor()
          }
          const usersBefore =
            address === '/organization/users' && width >= 1280 ? await unitLines() : null
          await inPage(page, 'document.fonts.ready.then(() => true)')
          const before = await Promise.all([heading.boundingBox(), head.boundingBox()])
          const sidebar = await side.isVisible()
          resume()
          await hydrated(page)
          await inPage(
            page,
            'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
          )
          const after = await Promise.all([heading.boundingBox(), head.boundingBox()])
          const stable = before.every((first, index) => {
            const last = after[index]
            return (
              first !== null &&
              last != null &&
              (['x', 'y', 'width', 'height'] as const).every(
                (key) => Math.abs(first[key] - last[key]) <= 0.0625,
              )
            )
          })
          check(
            `keeps the shell geometry during hydration (${address}, ${width}px, ${locale})`,
            stable &&
              sidebar === width >= 1024 &&
              (await side.isVisible()) === sidebar &&
              errors.length === 0,
            { before, after, sidebar, errors },
          )
          if (rowsBefore !== null) {
            const rowsAfter = await treeRows()
            // read down as the contents of the page, as the users' are
            if (width >= 1280) organizationNames = (await unitLines()).map((line) => line.name)
            const documentLocale = await page.locator('html').getAttribute('data-locale')
            check(
              `keeps organization rows and counts through hydration (${width}px, ${locale})`,
              rowsBefore.length > 0 &&
                JSON.stringify(rowsBefore) === JSON.stringify(rowsAfter) &&
                documentLocale === locale &&
                errors.length === 0,
              { before: rowsBefore, after: rowsAfter, documentLocale, errors },
            )
          }
          if (usersBefore !== null) {
            const usersAfter = await unitLines()
            check(
              `keeps the users organization order and counts through hydration (${locale})`,
              usersBefore.length > 0 &&
                JSON.stringify(usersBefore) === JSON.stringify(usersAfter) &&
                errors.length === 0,
              { before: usersBefore, after: usersAfter, errors },
            )
            check(
              `uses the same organization order on the structure and users pages (${locale})`,
              JSON.stringify(organizationNames) ===
                JSON.stringify(usersAfter.map((row) => row.name)),
              { structure: organizationNames, users: usersAfter },
            )
          }
        } finally {
          resume()
          await page.close()
        }
      }
    } finally {
      await context.close()
    }
  }
}

export const recoveryLinkHydration = async (browser: Browser) => {
  const context = await browser.newContext()
  try {
    for (const path of [
      '/reset-password#token=invalid-fixture-token',
      '/confirm-email#token=invalid-fixture-token&purpose=verify',
    ]) {
      const page = await context.newPage()
      const errors: string[] = []
      const requested: string[] = []
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('request', (request) => requested.push(request.url()))
      const response = await page.goto(site + path)
      const html = await response?.text()
      await hydrated(page)
      const state = path.startsWith('/confirm-email')
        ? page.getByTestId('confirm-state')
        : page.getByRole('heading', { name: /链接已失效|Link.*expired/ })
      await state.waitFor({ timeout: 10_000 })
      check(
        `hydrates a recovery link whose token stays in the fragment (${path.split('#')[0]})`,
        response?.status() === 200 && errors.length === 0,
        errors,
      )
      check(
        `keeps a recovery credential out of document requests and HTML (${path.split('#')[0]})`,
        !requested.some((url) => url.includes('invalid-fixture-token')) &&
          html !== undefined &&
          !html.includes('invalid-fixture-token'),
      )
      await page.close()
    }
  } finally {
    await context.close()
  }
}

/**
 * The appearance somebody chose, on the page it is chosen on: said by the html of the
 * next document, and by the page that takes it over.
 */
export const appearanceFirstPaint = async (browser: Browser) => {
  const context = await signedInContext(browser, 'admin', { width: 1280 })
  try {
    const address = `${site}/account/profile`
    const page = await context.newPage()
    await page.goto(address)
    await hydrated(page)
    await page.locator('[data-look="dark"]').click()
    await page.waitForFunction(`document.cookie.includes('qualy-theme=dark')`)
    await page.close()
    const next = await context.newPage()
    const errors: string[] = []
    next.on('pageerror', (error) => errors.push(error.message))
    let resume!: () => void
    const scripts = new Promise<void>((resolve) => {
      resume = resolve
    })
    await next.route('**/*', async (route) => {
      if (route.request().resourceType() === 'script') await scripts
      await route.continue()
    })
    const chosen = () =>
      inPage<string | undefined>(
        next,
        `document.querySelector('[data-look] input:checked')?.closest('[data-look]').dataset.look`,
      )
    await next.goto(address, { waitUntil: 'commit' })
    await next.locator('[data-look]').first().waitFor()
    const before = await chosen()
    resume()
    await hydrated(next)
    const after = await chosen()
    check(
      'shows the chosen appearance from the html on',
      before === 'dark' && after === 'dark' && errors.length === 0,
      { before, after, errors },
    )
  } finally {
    await context.close()
  }
}
