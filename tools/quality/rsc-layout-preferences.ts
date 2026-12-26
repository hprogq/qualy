import assert from 'node:assert/strict'
import type { BrowserContext, Page } from 'playwright'

/** what of a page stands where a reader's kept preferences put it */
type Layout = {
  rail: number | undefined
  side: number | undefined
  main: number | undefined
  handle: number | undefined
}

/** Let the inline document script and CSS run, but hold the client runtime. */
async function firstPaint(
  context: BrowserContext,
  url: string,
  ready: (page: Page) => Promise<unknown>,
  expected: { rail?: number; side?: number },
) {
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (/hydrat(?:ed|ion|ing)|content security policy/i.test(message.text()))
      errors.push(message.text())
  })
  let release!: () => void
  let seen!: () => void
  const delayed = new Promise<void>((resolve) => {
    release = resolve
  })
  const requested = new Promise<void>((resolve) => {
    seen = resolve
  })
  try {
    await page.route(
      (target) => target.pathname.includes('virtual:vite-rsc/entry-browser'),
      async (route) => {
        seen()
        await delayed
        await route.continue()
      },
    )
    await page.addInitScript(`(() => {
      const get = Storage.prototype.getItem
      let reads = 0
      Storage.prototype.getItem = function (key) {
        if (this === localStorage && key === 'qualy.ui') reads++
        return get.call(this, key)
      }
      globalThis.__layoutPrefReads = () => reads
      const shown = (selector) =>
        [...document.querySelectorAll(selector)].find(
          (node) => node.checkVisibility() && node.getBoundingClientRect().width > 0,
        )
      globalThis.__layout = () => {
        const rail = shown('[data-testid="workspace-rail"]')
        const split = shown('[data-split]')
        if (!rail && !split) return null
        const handle = split?.querySelector('[data-testid="split-handle"]')
        return {
          rail: rail?.getBoundingClientRect().width,
          side: split?.firstElementChild.getBoundingClientRect().width,
          main: split?.lastElementChild.getBoundingClientRect().left,
          handle: handle?.getBoundingClientRect().left,
        }
      }
      const frames = []
      let running = true
      const read = () => {
        if (!running) return
        const frame = globalThis.__layout()
        if (frame) frames.push(frame)
        requestAnimationFrame(read)
      }
      globalThis.__finishLayoutTrace = () => { running = false; return frames }
      requestAnimationFrame(read)
    })()`)
    await page.goto(url, { waitUntil: 'commit' })
    await Promise.race([
      requested,
      new Promise<never>((_, reject) => {
        const timer = setTimeout(
          () => reject(new Error('The browser entry was not intercepted')),
          15_000,
        )
        timer.unref()
        void requested.then(() => clearTimeout(timer))
      }),
    ])
    const drawn = page.locator(
      expected.side === undefined ? '[data-testid="workspace-rail"]' : '[data-split]',
    )
    await drawn.filter({ visible: true }).first().waitFor()
    const before = await page.evaluate<Layout>('globalThis.__layout()')
    assert.equal(before.rail, expected.rail)
    assert.equal(before.side, expected.side)
    if (expected.side !== undefined) {
      const handle = page.getByTestId('split-handle')
      assert.equal(await handle.getAttribute('aria-valuenow'), null)
      assert.equal(await handle.isVisible(), true)
      assert.equal(await handle.isEnabled(), false)
    }
    release()
    await ready(page)
    await page.waitForLoadState('networkidle')
    const frames = await page.evaluate<Layout[]>('globalThis.__finishLayoutTrace()')
    assert.ok(frames.length > 1)
    for (const frame of frames) assert.deepEqual(frame, before)
    assert.equal(await page.evaluate<number>('globalThis.__layoutPrefReads()'), 1)
    assert.deepEqual(errors, [])
  } finally {
    release()
    await page.close()
  }
}

/** `page` stands in a round, whose rail folds; the users have a tree of their own width */
export async function checkLayoutPreferences(page: Page, roundUrl: string, usersUrl: string) {
  await page.setViewportSize({ width: 1600, height: 1000 })
  const toggle = { name: 'Toggle sidebar' }
  await page.getByTestId('workspace-rail').getByRole('button', toggle).click()
  await page.goto(usersUrl, { waitUntil: 'networkidle' })
  await page.getByTestId('split-handle').press('ArrowRight')
  await page.locator('[data-testid="split-handle"][aria-valuenow="316"]').waitFor()

  const context = await page
    .context()
    .browser()!
    .newContext({
      locale: 'en-US',
      viewport: { width: 1600, height: 1000 },
      storageState: await page.context().storageState(),
    })
  try {
    await firstPaint(
      context,
      roundUrl,
      (next) =>
        next
          .getByTestId('workspace-rail')
          .getByRole('button', { ...toggle, expanded: false })
          .waitFor(),
      { rail: 88 },
    )
    await firstPaint(
      context,
      usersUrl,
      (next) => next.locator('[data-testid="split-handle"][aria-valuenow="316"]').waitFor(),
      { side: 316 },
    )
    console.log('layout preferences: one read, first paint and delayed hydration passed')
  } finally {
    await context.close()
  }
}
