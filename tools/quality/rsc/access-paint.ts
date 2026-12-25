import type { BrowserContext } from 'playwright'

/** The same marks in the same places, before and after JavaScript takes over, at each width. */
export async function acceptAccessPaint({
  context,
  address,
  check,
}: {
  context: BrowserContext
  address: string
  check: (name: string, ok: boolean, detail?: unknown) => void
}) {
  try {
    // the table, the table with its units folded away, and the list of a phone
    for (const [width, shape] of [
      [1920, 'staff-table'],
      [1024, 'staff-table'],
      [390, 'people-list'],
    ] as const) {
      const page = await context.newPage()
      await page.setViewportSize({ width, height: 1000 })
      let release!: () => void
      const scripts = new Promise<void>((resolve) => {
        release = resolve
      })
      await page.route('**/*', async (route) => {
        if (route.request().resourceType() === 'script') await scripts
        await route.continue()
      })
      const errors: string[] = []
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('console', (message) => {
        if (/hydration|hydrated/i.test(message.text())) errors.push(message.text())
      })
      try {
        await page.goto(address, { waitUntil: 'commit' })
        await page.getByTestId(shape).filter({ visible: true }).waitFor()
        const snapshot = () =>
          page.evaluate<{
            shape: string | null
            rect: { x: number; y: number; width: number; height: number }
            marks: { of: string | null; icons: number }[]
          }>(`(() => {
          const list = [...document.querySelectorAll('[data-testid="staff-table"], [data-testid="people-list"]')]
            .find(node => node.getBoundingClientRect().width > 0)
          return {
            shape: list.getAttribute('data-testid'),
            rect: list.getBoundingClientRect().toJSON(),
            marks: [...list.querySelectorAll('[data-mark]')].map(mark => ({
              of: mark.getAttribute('data-mark'), icons: mark.querySelectorAll('svg').length,
            })),
          }
        })()`)
        await page.evaluate('document.fonts.ready.then(() => true)')
        const before = await snapshot()
        release()
        await page.waitForFunction(
          () => (globalThis as { __routerInitialized?: boolean }).__routerInitialized === true,
        )
        await page.evaluate(
          'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
        )
        const after = await snapshot()
        check(
          `keeps the marks of a round's staff where they were drawn at ${width}px`,
          before.shape === shape &&
            after.shape === shape &&
            before.marks.length > 0 &&
            JSON.stringify(before.marks) === JSON.stringify(after.marks) &&
            (['x', 'y', 'width', 'height'] as const).every(
              (key) => Math.abs(before.rect[key] - after.rect[key]) < 0.1,
            ) &&
            errors.length === 0,
          { before, after, errors },
        )
      } finally {
        release()
        await page.close()
      }
    }
  } finally {
    await context.close()
  }
}
