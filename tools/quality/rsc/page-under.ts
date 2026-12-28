import type { Browser } from 'playwright'
import { hydrated, painted, signedInContext } from './reader.ts'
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

/**
 * The pages of an application on a phone, from the html alone: the first of them
 * lists the others with how it stands with each, one of them begins with the way
 * back to it, and what a page begins with there is in the html as well. And the
 * first page stays where a phone opened it that has never been here, whose html is
 * for a desk too: a desk is taken on from there.
 */
export const levelsOfAPhone = async (browser: Browser) => {
  const context = await signedInContext(browser, 'admin', { javaScriptEnabled: false, width: 390 })
  try {
    const page = await context.newPage()
    const at = () => new URL(page.url()).pathname
    const users = page.locator('main a[href="/organization/users"]').filter({ visible: true })
    const back = page.locator('[data-slot="folio-under"] a').filter({ visible: true })
    await page.goto(`${site}/organization`)
    const row = (await painted(users)) ? await users.first().innerText() : ''
    check('lists the pages of an application on a phone without JavaScript', row !== '')
    check('says how many people there are beside the page of them', /\d/.test(row), row)
    await users.first().click()
    await page.waitForLoadState()
    const contents = page.getByTestId('people-contents')
    check(
      'begins the page of people with the units they stand at, under a way back',
      at() === '/organization/users' &&
        (await painted(back)) &&
        (await painted(contents.locator('button[data-line*="-"]'))),
      at(),
    )
    await back.first().click()
    await page.waitForLoadState()
    check('leads back to the first page without JavaScript', at() === '/organization', at())
  } finally {
    await context.close()
  }
  for (const [width, ends] of [
    [390, '/organization'],
    [1280, '/organization/tree'],
  ] as const) {
    const never = await signedInContext(browser, 'admin', { width })
    try {
      const page = await never.newPage()
      const at = () => new URL(page.url()).pathname
      await page.goto(`${site}/organization`)
      await hydrated(page)
      await page.waitForURL((url) => url.pathname === ends, { timeout: 5_000 }).catch(() => {})
      await page.waitForTimeout(300)
      check(
        `opens an application at its own address where it begins there (${width}px)`,
        at() === ends,
        at(),
      )
    } finally {
      await never.close()
    }
  }
}
