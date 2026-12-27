import type { BrowserContext } from 'playwright'

/** A POP across layouts must keep the outgoing chrome intact until replacement. */
export async function acceptShellHandoff({
  context,
  site,
  check,
}: {
  context: BrowserContext
  site: string
  check: (name: string, ok: boolean, detail?: unknown) => void
}) {
  const page = await context.newPage()
  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${site}/account/batches`, { waitUntil: 'networkidle' })
    const own = page.getByTestId('own-rounds')
    const into = async () => {
      await own.locator('tbody tr').first().click()
      await page.getByTestId('round-head').waitFor()
    }
    const asked: string[] = []
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.endsWith('.rsc')) asked.push(request.url())
    })
    // what was left a moment ago is still here, and nobody is asked for it
    await into()
    asked.length = 0
    await page.goBack()
    await own.waitFor()
    check('goes back to a page that was left a moment ago by itself', asked.length === 0, asked)
    // a new document holds nothing of it: the server is asked, and takes its time
    await into()
    await page.reload({ waitUntil: 'networkidle' })
    await page.getByTestId('round-head').waitFor()
    await page.route('**/account/batches.rsc*', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 300))
      await route.continue()
    })
    await page.evaluate(`(() => {
      globalThis.__handoff = { done: false, frames: [] }
      const sample = () => {
        const rail = document.querySelector('[data-testid="workspace-rail"]')
        const bar = document.querySelector('[data-testid="round-head"]')
        globalThis.__handoff.frames.push({
          workspace: rail?.checkVisibility() === true,
          bar: bar?.checkVisibility() === true,
          name: bar?.querySelector('[data-testid="round-name"]')?.textContent?.trim(),
          bones: document.querySelector('[data-testid="head-bones"]')?.checkVisibility() === true,
        })
        if (!globalThis.__handoff.done) requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
    })()`)
    await page.goBack()
    await own.waitFor()
    const frames = await page.evaluate<
      { workspace: boolean; bar: boolean; name?: string; bones: boolean }[]
    >(`(() => {
      globalThis.__handoff.done = true
      return globalThis.__handoff.frames
    })()`)
    const outgoing = frames.filter((frame) => frame.workspace)
    check(
      'preserves the outgoing batch chrome through account history navigation',
      outgoing.length > 0 && outgoing.every((frame) => frame.bar && !!frame.name && !frame.bones),
      frames,
    )
  } finally {
    await page.close()
    await context.close()
  }
}
