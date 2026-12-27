import assert from 'node:assert/strict'
import type { BrowserContext, Page } from 'playwright'

/** either shell's rail, which folds in the one as it was folded in the other */
const RAIL = '[data-testid="workspace-rail"], [data-testid="side-nav"]'
/** as wide as a folded one stands */
const FOLDED = 88

/** Let the inline document script and CSS run, but hold the client runtime. */
async function firstPaint(
  context: BrowserContext,
  url: string,
  ready: (page: Page) => Promise<unknown>,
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
      globalThis.__railWidth = () => shown(${JSON.stringify(RAIL)})?.getBoundingClientRect().width
      const frames = []
      let running = true
      const read = () => {
        if (!running) return
        const frame = globalThis.__railWidth()
        if (frame !== undefined) frames.push(frame)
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
    await page.locator(RAIL).filter({ visible: true }).first().waitFor()
    assert.equal(await page.evaluate<number>('globalThis.__railWidth()'), FOLDED)
    release()
    await ready(page)
    await page.waitForLoadState('networkidle')
    const frames = await page.evaluate<number[]>('globalThis.__finishLayoutTrace()')
    assert.ok(frames.length > 1)
    assert.deepEqual([...new Set(frames)], [FOLDED])
    assert.equal(await page.evaluate<number>('globalThis.__layoutPrefReads()'), 1)
    assert.deepEqual(errors, [])
  } finally {
    release()
    await page.close()
  }
}

/** `page` stands in a round, whose rail folds; the other address stands in the other shell */
export async function checkLayoutPreferences(page: Page, roundUrl: string, otherUrl: string) {
  await page.setViewportSize({ width: 1600, height: 1000 })
  const toggle = { name: 'Toggle sidebar' }
  await page.getByTestId('workspace-rail').getByRole('button', toggle).click()
  const context = await page
    .context()
    .browser()!
    .newContext({
      locale: 'en-US',
      viewport: { width: 1600, height: 1000 },
      storageState: await page.context().storageState(),
    })
  try {
    for (const url of [roundUrl, otherUrl]) {
      await firstPaint(context, url, (next) =>
        next
          .locator(RAIL)
          .filter({ visible: true })
          .getByRole('button', { ...toggle, expanded: false })
          .waitFor(),
      )
    }
    console.log('layout preferences: one read, first paint and delayed hydration passed')
  } finally {
    await context.close()
  }
}
