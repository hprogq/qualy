import type { Browser } from 'playwright'
import { hydrated } from './reader.ts'
import { accounts, addressOf, check, entrance, tenant } from './run.ts'

// Which tenant somebody is at, by the address they came to.

/**
 * The deployment's own address, where somebody says which tenant is
 * theirs: the server draws it with the list in it, and choosing one is going
 * to where that one is signed in to. A session counts there and at no other
 * address, and an address no tenant has says so.
 */
export const choosingATenant = async (browser: Browser) => {
  const drawn = await browser.newContext({ javaScriptEnabled: false })
  const first = await drawn.newPage()
  const document = await first.goto(entrance)
  // each is a link, which leads there with no code of the page's own
  const offered = first.getByTestId('tenant')
  const named = await offered.first().innerText()
  const leads = await offered.first().getAttribute('href')
  check(
    'draws the tenants in the first document of the entrance',
    named.startsWith(tenant) && leads === addressOf(tenant),
    { status: document?.status(), named, leads },
  )
  await drawn.close()

  const context = await browser.newContext()
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (/hydrat|Minified React error|content security policy/i.test(message.text()))
      errors.push(message.text())
  })
  await page.goto(entrance)
  await hydrated(page)
  await page.getByTestId('tenant').first().click()
  const chosen = await page.waitForURL(`${addressOf(tenant)}/login`).then(
    () => true,
    () => false,
  )
  await hydrated(page)
  check('goes from the entrance to the one that was chosen', chosen && errors.length === 0, {
    url: page.url(),
    errors,
  })
  const remembered = await context.cookies(entrance)
  check(
    'remembers it at the entrance, and nowhere else',
    remembered.some(({ name }) => name === 'qualy_tenant') &&
      !(await context.cookies(addressOf('another'))).some(({ name }) => name === 'qualy_tenant'),
  )

  // signed in there, and nowhere beside it
  const signedIn = await context.request.post(`${addressOf(tenant)}/api/auth/local/local/login`, {
    data: accounts.student,
    headers: { origin: addressOf(tenant) },
  })
  const viewerAt = async (site: string) =>
    ((await (await context.request.get(`${site}/api/app/manifest`)).json()) as { viewer: string })
      .viewer
  check(
    'keeps a session to the address it was made at',
    signedIn.ok() &&
      (await viewerAt(addressOf(tenant))) === 'authenticated' &&
      (await viewerAt(entrance)) === 'anonymous' &&
      (await viewerAt(addressOf('another'))) === 'anonymous',
    { signedIn: signedIn.status() },
  )

  const nobody = await page.goto(`${addressOf('another')}/assessment/batches`)
  await hydrated(page)
  const back = await page.locator('main a, a').first().getAttribute('href')
  check(
    'says that an address no tenant has leads nowhere, and where they are',
    nobody?.status() === 404 && back === entrance && errors.length === 0,
    { status: nobody?.status(), back, errors },
  )
  await context.close()
}
