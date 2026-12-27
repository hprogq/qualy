import type { Browser } from 'playwright'
import { painted, signedInContext } from './reader.ts'
import { check, site } from './run.ts'

/**
 * What a phone has at the head of its window, from the html alone: on a page a
 * navigation leads to, what is around it and the way out of that; on one opened
 * from there, the way back and its own name instead. Before any script has run
 * there is one head, and the ways lead where they say.
 */
export const headOfAPhone = async (
  browser: Browser,
  { list, around, under }: { list: string; around: string; under: string },
) => {
  const context = await signedInContext(browser, 'admin', { javaScriptEnabled: false, width: 390 })
  try {
    const page = await context.newPage()
    const out = page.getByTestId('leave-round')
    const back = page.locator('[data-slot="folio-under"] a')
    const at = () => new URL(page.url()).pathname + new URL(page.url()).search
    await page.goto(`${site}${around}`)
    check(
      'has the way out of a round at the head of a phone without JavaScript',
      (await painted(out)) && !(await painted(back)),
    )
    await page.goto(`${site}${under}`)
    check(
      'gives the head of a phone to a page under another without JavaScript',
      (await painted(back)) && !(await painted(out)),
    )
    await back.filter({ visible: true }).click()
    await page.waitForLoadState()
    check('leads back from it without JavaScript', at() === around && (await painted(out)), at())
    await out.filter({ visible: true }).click()
    await page.waitForLoadState()
    check('leads out of the round without JavaScript', at() === list, at())
  } finally {
    await context.close()
  }
}
