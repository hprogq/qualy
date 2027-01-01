import type { Browser } from 'playwright'
import { hydrated } from './reader.ts'
import { accounts, addressOf, check, entrance, institution } from './run.ts'

// Which institution somebody is at, by the address they came to.

/**
 * The deployment's own address, where somebody says which institution is
 * theirs: the server draws it with the list in it, and choosing one is going
 * to where that one is signed in to. A session counts there and at no other
 * address, and an address no institution has says so.
 */
export const choosingAnInstitution = async (browser: Browser) => {
  const drawn = await browser.newContext({ javaScriptEnabled: false })
  const first = await drawn.newPage()
  const document = await first.goto(entrance)
  // the field holds a name as its value, which the document carries
  const offered = await first.getByRole('combobox').inputValue()
  check('draws the institutions in the first document of the entrance', offered === institution, {
    status: document?.status(),
    offered,
  })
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
  await page.locator('form button[type="submit"]').click()
  const chosen = await page.waitForURL(`${addressOf(institution)}/login`).then(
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
    remembered.some(({ name }) => name === 'qualy_institution') &&
      !(await context.cookies(addressOf('another'))).some(
        ({ name }) => name === 'qualy_institution',
      ),
  )

  // signed in there, and nowhere beside it
  const signedIn = await context.request.post(
    `${addressOf(institution)}/api/auth/local/local/login`,
    { data: accounts.student, headers: { origin: addressOf(institution) } },
  )
  const viewerAt = async (site: string) =>
    ((await (await context.request.get(`${site}/api/app/manifest`)).json()) as { viewer: string })
      .viewer
  check(
    'keeps a session to the address it was made at',
    signedIn.ok() &&
      (await viewerAt(addressOf(institution))) === 'authenticated' &&
      (await viewerAt(entrance)) === 'anonymous' &&
      (await viewerAt(addressOf('another'))) === 'anonymous',
    { signedIn: signedIn.status() },
  )

  const nobody = await page.goto(`${addressOf('another')}/assessment/batches`)
  await hydrated(page)
  const back = await page.locator('main a, a').first().getAttribute('href')
  check(
    'says that an address no institution has leads nowhere, and where they are',
    nobody?.status() === 404 && back === entrance && errors.length === 0,
    { status: nobody?.status(), back, errors },
  )
  await context.close()
}
