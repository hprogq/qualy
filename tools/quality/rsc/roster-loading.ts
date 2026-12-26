import fs from 'node:fs/promises'
import path from 'node:path'
import type { Browser, BrowserContext } from 'playwright'
import { repoRoot } from '../../lib/manifest.ts'
import { holdPoints } from './host.ts'
import { hydrated } from './reader.ts'

/**
 * The people of a round while their reads are slow: the outline of the list
 * comes as html, whoever is opened over it is the page's own business and no
 * new document, and nothing of a row moves when the points arrive.
 */
export async function acceptRosterLoading({
  browser,
  context,
  site,
  address,
  person,
  check,
}: {
  browser: Browser
  context: BrowserContext
  site: string
  /** the roster of the round */
  address: string
  /** somebody on it */
  person: string
  check: (name: string, ok: boolean, detail?: unknown) => void
}) {
  let unhydrated: BrowserContext | undefined
  try {
    // Start on a different page: a direct document load has a complete
    // matched route, while an unvisited page first comes from discovery.
    const interactive = await context.newPage()
    const renders: string[] = []
    interactive.on('request', (request) => {
      if (new URL(request.url()).pathname.endsWith('.rsc')) renders.push(request.url())
    })
    await interactive.goto(site + address.replace(/\/results$/, ''))
    await interactive.locator(`a[href="${address}"]`).first().click()
    const row = interactive.locator(`[data-testid="claims-table"] [data-row="${person}"]`)
    await row.waitFor()
    const entered = renders.length
    const sheet = interactive.getByTestId('person-sheet')
    // beside the list somebody is no step of the way back
    await row.getByTestId('open-person').click()
    await sheet.waitFor()
    await interactive.keyboard.press('Escape')
    await sheet.waitFor({ state: 'detached' })
    // over it, in the hand, they are one
    await interactive.setViewportSize({ width: 390, height: 844 })
    await interactive.getByTestId('people-list').getByRole('button').first().click()
    await sheet.waitFor()
    await interactive.goBack()
    await sheet.waitFor({ state: 'detached' })
    await interactive.goForward()
    await sheet.waitFor()
    check(
      'keeps somebody opened over the roster, and the way back, local after entering from another page',
      entered > 0 && renders.length === entered,
      { entering: entered, after: renders.length },
    )
    await interactive.close()

    const directory = path.join(repoRoot, 'node_modules/.cache/rsc-roster-preview')
    await fs.mkdir(directory, { recursive: true })
    await context.addCookies([{ name: 'acceptance_fault', value: 'roster-slow', url: site }])
    const slow = await fetch(site + address, {
      headers: {
        cookie: (await context.cookies()).map(({ name, value }) => `${name}=${value}`).join('; '),
      },
      signal: AbortSignal.timeout(15_000),
    })
    const reader = slow.body!.getReader()
    const decoder = new TextDecoder()
    let outline = ''
    try {
      while (!outline.includes('data-slot="outline"')) {
        const part = await reader.read()
        if (part.done) break
        outline += decoder.decode(part.value, { stream: true })
      }
      check(
        'streams the outline of a slow roster as real html, before its people',
        slow.ok &&
          /<div\b[^>]*data-slot="outline"/.test(outline) &&
          !outline.includes('data-testid="claims-table"'),
        {
          status: slow.status,
          bytes: outline.length,
        },
      )
    } finally {
      await reader.cancel()
    }
    unhydrated = await browser.newContext({
      storageState: await context.storageState(),
      javaScriptEnabled: false,
      viewport: { width: 1440, height: 900 },
    })
    for (const width of [1440, 390]) {
      const page = await unhydrated.newPage()
      await page.setViewportSize({ width, height: 844 })
      await page.goto(site + address)
      check(
        `keeps the outline of a slow roster visible without hydration (${String(width)}px)`,
        await page.locator('[data-slot="outline"]').filter({ visible: true }).first().isVisible(),
      )
      await page.screenshot({
        path: path.join(directory, `before-hydration-${String(width)}.png`),
        animations: 'disabled',
      })
      await page.close()
    }
    await unhydrated.close()
    unhydrated = undefined

    // nobody's points are known until the page has been seen without them
    const known = holdPoints()
    await context.addCookies([{ name: 'acceptance_fault', value: 'points-slow', url: site }])
    const points = await context.newPage()
    await points.setViewportSize({ width: 1440, height: 900 })
    await points.emulateMedia({ reducedMotion: 'no-preference' })
    await points.addInitScript(`(() => {
      globalThis.__pointPaints = []
      const ids = new WeakMap()
      let serial = 0
      const sample = () => {
        const row = document.querySelector('[data-testid="claims-table"] [data-row="${person}"]')
        if (row && row.getBoundingClientRect().width > 0) {
          if (!ids.has(row)) ids.set(row, ++serial)
          const rect = row.getBoundingClientRect()
          let steady = true
          for (let parent = row; parent; parent = parent.parentElement) {
            const css = getComputedStyle(parent)
            if (css.opacity !== '1' || css.transform !== 'none') steady = false
          }
          globalThis.__pointPaints.push({
            id: ids.get(row), x: rect.x, y: rect.y, width: rect.width, height: rect.height, steady,
            scored: /\\d\\.\\d/.test(row.lastElementChild.previousElementSibling?.textContent + row.lastElementChild.textContent),
          })
        }
        requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
    })()`)
    const errors: string[] = []
    points.on('pageerror', (error) => errors.push(error.message))
    points.on('console', (message) => {
      if (/hydration|hydrated/i.test(message.text())) errors.push(message.text())
    })
    await points.goto(site + address)
    await points.locator(`[data-testid="claims-table"] [data-row="${person}"]`).waitFor()
    await hydrated(points)
    known()
    interface Paint {
      readonly id: number
      readonly x: number
      readonly y: number
      readonly width: number
      readonly height: number
      readonly steady: boolean
      readonly scored: boolean
    }
    await points
      .locator(`[data-testid="claims-table"] [data-row="${person}"]`)
      .filter({ hasText: /\d\.\d/ })
      .waitFor()
    await points.evaluate(
      'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
    )
    const paints = await points.evaluate<readonly Paint[]>('globalThis.__pointPaints')
    const first = paints[0]
    const last = paints.at(-1)
    check(
      'keeps the rows of a roster in place when the points arrive with motion enabled',
      first !== undefined &&
        !first.scored &&
        last?.scored === true &&
        paints.every(
          (one) =>
            one.id === first.id &&
            one.steady &&
            (['x', 'y', 'width', 'height'] as const).every(
              (side) => Math.abs(one[side] - first[side]) < 0.1,
            ),
        ) &&
        errors.length === 0,
      { first, last, errors },
    )
    await points.close()
  } finally {
    await unhydrated?.close()
    await context.close()
  }
}
