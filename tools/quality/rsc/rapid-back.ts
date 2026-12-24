import type { BrowserContext } from 'playwright'

/**
 * The back key pressed faster than the pages arrive must still end on a
 * whole page: every interrupted navigation given up, the one the history
 * stands on drawn, no outline left waiting and no progress bar left running.
 */
export async function acceptRapidBack({
  context,
  site,
  batchId,
  check,
}: {
  context: BrowserContext
  site: string
  batchId: string
  check: (name: string, ok: boolean, detail?: unknown) => void
}) {
  const page = await context.newPage()
  const console: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') console.push(message.text())
  })
  page.on('pageerror', (error) => console.push(`pageerror: ${error.message}`))
  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    const sections = ['', '/results', '/phases', '/items', '/access', '/settings']
    await page.goto(`${site}/assessment/batches/${batchId}`, { waitUntil: 'networkidle' })
    // a history several sections deep, each one arrived at in full
    for (const section of sections.slice(1)) {
      const href = `/assessment/batches/${batchId}${section}`
      await page.evaluate(
        `document.querySelector('[data-testid="workspace-rail"] a[href="${href}"]')?.click()`,
      )
      await page.waitForURL(`**/assessment/batches/${batchId}${section}`)
      await page.waitForLoadState('networkidle')
    }
    // every page now slow to arrive, as a busy server or a development
    // build makes it, so each press lands while the last is still on its way
    await page.route('**/*.rsc*', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 400))
      await route.continue().catch(() => undefined)
    })
    // then the back key, again and again, faster than any page can arrive
    for (let press = 0; press < 5; press += 1) {
      await page.evaluate('history.back()')
      await page.waitForTimeout(20)
    }
    const expected = `/assessment/batches/${batchId}${sections[sections.length - 6]}`
    // what the reader is left looking at once everything has had its time
    let settled = { pathname: '', running: true, outlines: 0, mainText: 0 }
    const deadline = Date.now() + 15_000
    while (Date.now() < deadline) {
      settled = await page.evaluate<typeof settled>(`({
        pathname: location.pathname,
        running: document.querySelector('[role="progressbar"]') !== null,
        outlines: [...document.querySelectorAll('main [data-slot="skeleton"]')].filter((one) =>
          one.checkVisibility(),
        ).length,
        mainText: document.querySelector('main')?.textContent?.trim().length ?? 0,
      })`)
      if (!settled.running && settled.outlines === 0 && settled.mainText > 0) break
      await page.waitForTimeout(250)
    }
    check(
      'settles on a whole page after the back key is pressed faster than pages arrive',
      settled.pathname === expected &&
        !settled.running &&
        settled.outlines === 0 &&
        settled.mainText > 0,
      { expected, settled, console: console.slice(-20) },
    )
  } finally {
    await page.close()
    await context.close()
  }
}

/**
 * The same, across two documents: one person's page reached inside the app,
 * then another typed into the address bar - a document of its own - and the
 * back key pressed faster than either can arrive. The reader must end on the
 * page the history stands on, drawn whole.
 */
export async function acceptRapidBackAcrossDocuments({
  context,
  site,
  people,
  check,
}: {
  context: BrowserContext
  site: string
  /** two people the reader may open */
  people: readonly [string, string]
  check: (name: string, ok: boolean, detail?: unknown) => void
}) {
  const page = await context.newPage()
  const heard: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') heard.push(message.text())
  })
  page.on('pageerror', (error) => heard.push(`pageerror: ${error.message}`))
  // every document and page read, how it ended, for telling a read that
  // never landed from one that was never asked
  const wire: string[] = []
  const t0 = Date.now()
  const at = () => String(Date.now() - t0)
  page.on('request', (one) => {
    if (one.isNavigationRequest() || one.url().includes('.rsc'))
      wire.push(
        `${at()} ask ${one.isNavigationRequest() ? 'doc' : 'rsc'} ${new URL(one.url()).pathname}`,
      )
  })
  page.on('requestfinished', (one) => {
    if (one.isNavigationRequest() || one.url().includes('.rsc'))
      wire.push(`${at()} done ${new URL(one.url()).pathname}`)
  })
  page.on('requestfailed', (one) => {
    if (one.isNavigationRequest() || one.url().includes('.rsc'))
      wire.push(`${at()} failed ${new URL(one.url()).pathname} ${one.failure()?.errorText ?? ''}`)
  })
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) wire.push(`${at()} frame ${new URL(frame.url()).pathname}`)
  })
  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${site}/organization/users`, { waitUntil: 'networkidle' })
    const first = `/organization/users/${people[0]}`
    // inside the app, as the list's own row would take the reader there
    await page.evaluate(`window.__reactRouterDataRouter.navigate('${first}')`)
    await page.waitForURL(`**${first}`)
    await page.waitForLoadState('networkidle')
    // the address bar: a document of its own
    await page.goto(`${site}/organization/users/${people[1]}`, { waitUntil: 'networkidle' })
    for (let press = 0; press < 3; press += 1) {
      await page.evaluate('history.back()').catch(() => undefined)
      await page.waitForTimeout(30)
    }
    let settled = { pathname: '', running: true, outlines: 0, mainText: 0 }
    const deadline = Date.now() + 15_000
    while (Date.now() < deadline) {
      settled = await page
        .evaluate<typeof settled>(`({
          pathname: location.pathname,
          running: document.querySelector('[role="progressbar"]') !== null,
          outlines: [...document.querySelectorAll('main [data-slot="skeleton"]')].filter((one) =>
            one.checkVisibility(),
          ).length,
          mainText: document.querySelector('main')?.textContent?.trim().length ?? 0,
        })`)
        .catch(() => settled)
      if (!settled.running && settled.outlines === 0 && settled.mainText > 0) break
      await page.waitForTimeout(250)
    }
    const waiting = await page
      .evaluate<string[]>(`[...document.querySelectorAll('main [data-slot="skeleton"]')]
        .filter((one) => one.checkVisibility())
        .map((one) => one.closest('[data-testid]')?.getAttribute('data-testid') ?? '?')`)
      .catch(() => [])
    const navigation = await page
      .evaluate<string>(`performance.getEntriesByType('navigation')[0]?.type ?? ''`)
      .catch(() => '')
    check(
      'settles on a whole page after rapid back across a typed address',
      !settled.running && settled.outlines === 0 && settled.mainText > 0,
      { settled, waiting, navigation, wire, console: heard.slice(-20) },
    )
  } finally {
    await page.close()
    await context.close()
  }
}

/**
 * Somewhere else asked for in the few milliseconds a document is being taken
 * over: the address moved after the payload has arrived and before the router
 * hears the history, once before the router is made and once right after; or
 * the router asked before the page around it knows whose it is. A back key
 * lands there once in a while on its own; here it is put there.
 */
export async function acceptAddressMovedWhileTakenOver({
  context,
  site,
  person,
  check,
}: {
  context: BrowserContext
  site: string
  /** somebody the reader may open */
  person: string
  check: (name: string, ok: boolean, detail?: unknown) => void
}) {
  try {
    for (const when of ['before', 'after', 'asked'] as const) {
      const page = await context.newPage()
      const heard: string[] = []
      page.on('pageerror', (error) => heard.push(error.message))
      try {
        await page.setViewportSize({ width: 1440, height: 900 })
        // the router reads and then writes this name as it is made
        await page.addInitScript(`(() => {
          if (location.pathname !== '/organization/users/${person}' || sessionStorage.getItem('moved')) return
          const move = () => {
            if (sessionStorage.getItem('moved')) return
            sessionStorage.setItem('moved', '1')
            history.replaceState(history.state, '', '/organization/users')
          }
          let router
          Object.defineProperty(window, '__reactRouterDataRouter', {
            configurable: true,
            get: () => { if ('${when}' === 'before') move(); return router },
            set: (made) => {
              router = made
              if ('${when}' !== 'asked') return move()
              sessionStorage.setItem('moved', '1')
              void made.navigate('/organization/users')
            },
          })
        })()`)
        await page.goto(`${site}/organization/users/${person}`, { waitUntil: 'commit' })
        const read = () =>
          page
            .evaluate<{ pathname: string; outlines: number; people: number; moved: boolean }>(`({
              pathname: location.pathname,
              moved: sessionStorage.getItem('moved') !== null,
              outlines: [...document.querySelectorAll('main [data-slot="skeleton"]')].filter((one) =>
                one.checkVisibility(),
              ).length,
              people: document.querySelectorAll('main [data-testid="roster-row"]').length,
            })`)
            .catch(() => ({ pathname: '', outlines: -1, people: 0, moved: false }))
        let seen = await read()
        const deadline = Date.now() + 10_000
        while (
          Date.now() < deadline &&
          !(
            seen.moved &&
            seen.pathname === '/organization/users' &&
            seen.outlines === 0 &&
            seen.people > 0
          )
        ) {
          await page.waitForTimeout(100)
          seen = await read()
        }
        check(
          when === 'asked'
            ? 'goes where it was asked to before the page knew whose it is'
            : `draws the page of an address that moved ${when} the router was made`,
          seen.moved &&
            seen.pathname === '/organization/users' &&
            seen.outlines === 0 &&
            seen.people > 0 &&
            heard.length === 0,
          { seen, heard },
        )
      } finally {
        await page.close()
      }
    }
  } finally {
    await context.close()
  }
}
