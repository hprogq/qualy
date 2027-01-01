import type { Browser, BrowserContext, Page } from 'playwright'
import { QUALY_RENDER_REFUSED_HEADER } from '@qualy/release-contract'
import { hydrated, inPage } from './reader.ts'
import { accounts, check, site } from './run.ts'

// Sessions that change under an open page.

/** the ways in the page offers, in full or as tiles */
const wayIn = (page: Page) =>
  page.locator('[data-testid="sign-in-primary"], [data-testid="sign-in-tile"]')

/**
 * A sign-in page drawn by a server that could not read the ways in: it is
 * handed no login renderer rather than every one this build carries, asks
 * the server to draw it again, says the ways in are unavailable while they
 * are, and on a retry once they are back is drawn with the one it needs.
 */
export const loginMethodsUnread = async (browser: Browser) => {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } })
  await context.addCookies([{ name: 'acceptance_fault', value: 'login-methods', url: site }])
  const page = await context.newPage()
  const redraws: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname.startsWith('/login') && request.resourceType() === 'fetch')
      redraws.push(url.pathname + url.search)
  })
  await page.goto(`${site}/login`)
  await hydrated(page)
  const handed = await inPage<string>(page, `(self.__FLIGHT_DATA || []).join('')`)
  const unavailable = await page
    .getByTestId('sign-in-unavailable')
    .waitFor({ timeout: 10_000 })
    .then(
      () => true,
      () => false,
    )
  // a page and the frame it stands in are each asked for once, and not again
  // for as long as the ways in stay unread
  await page.waitForTimeout(3000)
  const again = new Set(redraws).size
  check(
    'hands no login renderer over when the ways in could not be read, and asks to be drawn again',
    handed.includes('"login":{}') &&
      unavailable &&
      again > 0 &&
      redraws.length === again &&
      (await wayIn(page).count()) === 0,
    { renderers: handed.includes('"login":{}') ? 'none' : 'some', unavailable, redraws },
  )
  await context.clearCookies({ name: 'acceptance_fault' })
  await page.getByTestId('sign-in-unavailable').getByRole('button').click()
  const way = wayIn(page).first()
  const back = await way.waitFor({ timeout: 10_000 }).then(
    () => true,
    () => false,
  )
  if (back) await way.click()
  const opened = back
    ? await page
        .getByLabel(/邮箱|email/i)
        .first()
        .waitFor({ timeout: 10_000 })
        .then(
          () => true,
          () => false,
        )
    : false
  check('draws the ways in with their renderers once they can be read again', back && opened, {
    back,
    opened,
  })
  await context.close()
}

/**
 * A navigation the router asks the server to render: to another page the
 * reader can open, by its address, as a link would. Answers where it went.
 */
const navigateElsewhere = async (page: Page): Promise<string> => {
  const here = new URL(page.url()).pathname
  // A router object exists before its React providers finish hydrating.
  // Exercise real input and event replay, not a call that bypasses both.
  for (const link of await page.locator('a[href^="/"]').all()) {
    const href = await link.getAttribute('href')
    if (href === null || !(await link.isVisible())) continue
    const to = new URL(href, page.url()).pathname
    if (to === here || to === '/login') continue
    await link.click()
    return to
  }
  throw new Error('no other page to go to from ' + here)
}

/** a signed-in page whose browser then signs somebody else in */
export const changedHands = async (browser: Browser) => {
  const context: BrowserContext = await browser.newContext()
  const page: Page = await context.newPage()
  await context.request.post(`${site}/api/auth/local/local/login`, { data: accounts.admin })
  await page.goto(`${site}/`)
  await hydrated(page)
  const before = page.url()
  // another tab of the same browser: the cookie is the student's now
  await context.request.post(`${site}/api/auth/local/local/login`, { data: accounts.student })
  await inPage(page, 'window.__same = true')
  const to = await navigateElsewhere(page)
  const state = await page
    .getByTestId('session-recovery')
    .getAttribute('data-state', { timeout: 10_000 })
    .catch(() => null)
  const same = await inPage<boolean>(page, 'window.__same === true')
  check(
    "locks the page when its navigation meets somebody else's session",
    state === 'switched' && same,
    {
      state,
      same,
      before,
      to,
      after: page.url(),
    },
  )
  await context.close()
}

/** a signed-in page whose session went */
export const sessionWent = async (browser: Browser) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  await context.request.post(`${site}/api/auth/local/local/login`, { data: accounts.admin })
  await page.goto(`${site}/`)
  await hydrated(page)
  await context.clearCookies()
  await inPage(page, 'window.__same = true')
  const to = await navigateElsewhere(page)
  const state = await page
    .getByTestId('session-recovery')
    .getAttribute('data-state', { timeout: 10_000 })
    .catch(() => null)
  const same = await inPage<boolean>(page, 'window.__same === true')
  check(
    'asks the same person back when a navigation finds the session gone',
    state === 'expired' && same,
    {
      state,
      same,
      to,
    },
  )
  await context.close()
}

/**
 * What the page asked the api for once it was the reader's, until the
 * batch's live channel said `sync`: the reads a page makes on its own,
 * apart from the ones the channel sets off. Ends when the channel speaks or
 * after a few seconds.
 */
export const ownReads = async (page: Page, address: string): Promise<readonly string[]> => {
  const asked: string[] = []
  let synced!: () => void
  const sync = new Promise<void>((resolve) => (synced = resolve))
  let spoken = false
  page.on('request', (request) => {
    const url = request.url()
    if (!spoken && url.includes('/api/')) asked.push(url.slice(url.indexOf('/api/') + 4))
  })
  page.on('websocket', (socket) =>
    socket.on('framereceived', (frame) => {
      if (String(frame.payload).includes('"sync"')) {
        spoken = true
        synced()
      }
    }),
  )
  await page.goto(`${site}${address}`)
  await hydrated(page)
  await Promise.race([sync, new Promise((resolve) => setTimeout(resolve, 5_000))])
  return [...asked]
}

/**
 * How often the document has come in with its own movement. It starts with
 * the first frame, which a busy machine may draw after the page has already
 * taken over, so it is waited for rather than read off at once.
 */
const entrances = async (page: Page): Promise<string> => {
  await page
    .waitForFunction('window.__documentEntries.length > 0', undefined, { timeout: 3_000 })
    .catch(() => undefined)
  return (await inPage<string[]>(page, 'window.__documentEntries')).join(', ')
}

export const ownSessionChanges = async (browser: Browser) => {
  const context = await browser.newContext({ locale: 'en-US' })
  try {
    await context.addInitScript(
      `window.__documentEntries = []; document.addEventListener('animationstart', (event) => { if (event.animationName === 'qualy-document-entrance') window.__documentEntries.push('faded in'); else if (event.target.hasAttribute('data-sheaf-opening')) window.__documentEntries.push('out of a sheet') }, true)`,
    )
    const page = await context.newPage()
    const list = '/assessment/batches'
    const refused: string[] = []
    page.on('response', (response) => {
      const marker = response.headers()[QUALY_RENDER_REFUSED_HEADER]
      if (marker !== undefined) refused.push(marker)
    })
    // filled in as soon as the form is there, and its scripts come after that
    let resume!: () => void
    const scripts = new Promise<void>((resolve) => (resume = resolve))
    await page.route('**/*', async (route) => {
      if (route.request().resourceType() === 'script') await scripts
      await route.continue()
    })
    await page.goto(`${site}/login?method=local&next=${encodeURIComponent(list)}`, {
      waitUntil: 'commit',
    })
    const typed = { '#email': accounts.admin.email, '#password': accounts.admin.password }
    for (const [box, words] of Object.entries(typed)) await page.locator(box).fill(words)
    resume()
    await hydrated(page)
    check(
      'does not animate an external first document',
      (await inPage<string[]>(page, 'window.__documentEntries')).length === 0,
    )
    // the eye answers once the form is the page's own, and draws the form anew
    await page.getByTestId('password-eye').click()
    await page.locator('#password[type="text"]').waitFor()
    const kept: string[] = []
    for (const box of Object.keys(typed)) kept.push(await page.locator(box).inputValue())
    check(
      'keeps what was typed before the page had taken over',
      kept.join() === Object.values(typed).join(),
      kept.map((words) => words.length),
    )
    await inPage(page, 'window.__same = true')
    await page.getByTestId('local-submit').click()
    await page.waitForURL(`${site}${list}`, { timeout: 12_000 })
    await hydrated(page)
    const signedIn = await entrances(page)
    check(
      'has the new document come out of the sheet it was signed in on',
      signedIn === 'out of a sheet',
      signedIn,
    )
    const account = page.getByRole('button', { name: '系统管理员' })
    await account.waitFor()
    check(
      'signs in through the form into a new document without an identity refusal',
      refused.length === 0 && !(await inPage<boolean>(page, 'window.__same === true')),
      refused,
    )

    await inPage(page, 'window.__same = true')
    await account.click()
    await page.getByRole('menuitem', { name: /^(Sign out|退出登录)$/ }).click()
    await page.getByTestId('confirm-accept').click()
    await page.waitForURL(`${site}/login`, { timeout: 12_000 })
    await hydrated(page)
    const signedOut = await entrances(page)
    check('fades the new document in after signing out', signedOut === 'faded in', signedOut)
    check(
      'signs out from the account menu into a fresh login document',
      refused.length === 0 &&
        !(await inPage<boolean>(page, 'window.__same === true')) &&
        !(await page.getByTestId('session-recovery').isVisible()) &&
        !(await page.getByRole('progressbar').isVisible()),
      refused,
    )
  } finally {
    await context.close()
  }
}
