import type { Page } from 'playwright'
import { describe, expect, it } from 'vitest'
import { browsing, claims, press, signIn, stack, submitSignIn } from './support.ts'

// A session that ends while somebody is reading: the next load sends them to
// sign in, and signing in brings them back to the page they were on - not to
// the front page, where they would have to find their way back.

const BATCH = stack.round

/**
 * Comes back to a tab, again until the page has noticed: what it read a few
 * seconds ago is not read again, and a journey is quicker than a person who
 * has been away.
 */
const comesBackTo = async (page: Page, noticed: () => Promise<boolean>) => {
  for (let time = 0; time < 40 && !(await noticed()); time += 1) {
    await page.evaluate(() =>
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true })),
    )
    await page.waitForTimeout(500)
  }
}

describe('a session that has ended', () => {
  const session = browsing()

  it('asks the reader to sign in again and returns them to where they were', async () => {
    const page = session.page()
    await signIn(page, 'student')
    const where = `/assessment/batches/${BATCH}/my-result`
    await page.goto(where)
    await page.getByRole('heading', { level: 1 }).first().waitFor()

    // the session is gone - signed out elsewhere, expired, a cleared browser
    await page.context().clearCookies()
    await page.reload()
    await page.waitForURL((url) => url.pathname.startsWith('/login'), { timeout: 30_000 })

    await signIn(page, 'student', { here: true })
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 30_000 }).toBe(where)
  })
})

// A session that ends while the page is open and something is typed on it:
// the page stays where it is, locked under a question, and signing in again
// happens in a tab of its own. Coming back before signing in shows the same
// wait, not the sign-in page and not a second question; signing in there
// carries the page on - the typing still in it, the refused call made again.
describe('a session that ends under an open page', () => {
  const session = browsing()

  it('keeps the page and what was typed while the reader signs in again elsewhere', async () => {
    const page = session.page()
    await signIn(page, 'student')
    const where = `/assessment/batches/${BATCH}/my-entries`
    await page.goto(where)
    await claims(page).first().waitFor()
    const search = page.getByRole('searchbox', { name: '搜索申报内容或项目' })
    // typed before the page answers it is lost, and is typed again; a claim that
    // was opened out of the whole list would not be on the one that is looked for
    const all = await claims(page).count()
    for (let time = 0; time < 5 && (await claims(page).count()) === all; time += 1) {
      await search.fill('')
      await search.fill('成绩')
      await expect
        .poll(() => claims(page).count(), { timeout: 5_000 })
        .not.toBe(all)
        .catch(() => {})
    }
    expect(await claims(page).count()).toBeLessThan(all)

    const answers: { url: string; status: number }[] = []
    page.on('response', (response) => {
      if (new URL(response.url()).pathname.startsWith('/api/')) {
        answers.push({ url: response.url(), status: response.status() })
      }
    })

    // the session is gone while the reader is away, and the next thing they
    // ask of the page, one of their claims, is refused
    await page.context().clearCookies()
    const lost = page.getByTestId('session-recovery')
    await press(claims(page).first(), lost)
    await expect.poll(() => lost.getAttribute('data-state'), { timeout: 20_000 }).toBe('expired')
    expect(new URL(page.url()).pathname).toBe(where)
    // but for pictures: their elements ask for them, and for whichever the claim shows by then
    const refused = answers
      .filter(({ status, url }) => status === 401 && !url.includes('/api/contents/'))
      .map(({ url }) => url)
    expect(refused.length).toBeGreaterThan(0)

    const opening = page.context().waitForEvent('page')
    await page.getByTestId('session-sign-in').click()
    const signInTab = await opening
    await signInTab.waitForLoadState()
    expect(new URL(signInTab.url()).searchParams.get('resume')).toBe('1')

    // back on the page before signing in: the same wait, nothing else
    await page.bringToFront()
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await page.waitForTimeout(1_500)
    expect(new URL(page.url()).pathname).toBe(where)
    expect(await page.getByTestId('session-recovery').count()).toBe(1)
    expect(await lost.getAttribute('data-state')).toBe('waiting')

    // signing in there closes that tab, or says the page carries on
    await signInTab.bringToFront()
    await submitSignIn(signInTab, 'student')
    await Promise.race([
      signInTab.waitForEvent('close', { timeout: 30_000 }),
      signInTab.getByTestId('sign-in-resumed').waitFor({ timeout: 30_000 }),
    ])

    await page.bringToFront()
    await expect.poll(() => lost.count(), { timeout: 20_000 }).toBe(0)
    expect(new URL(page.url()).pathname).toBe(where)
    // the claim they asked for has opened over the page; what they typed is under it
    const claim = page.getByRole('dialog')
    await claim.waitFor()
    await page.keyboard.press('Escape')
    await claim.waitFor({ state: 'detached' })
    expect(await search.inputValue()).toBe('成绩')
    // every refused call was made again, and answered
    await expect
      .poll(
        () =>
          refused.every((url) =>
            answers.some((answer) => answer.url === url && answer.status < 300),
          ),
        { timeout: 20_000 },
      )
      .toBe(true)
  })

  // Somebody else signs in, in the tab opened for it: the page cannot carry
  // on as them and says so, and the sign-in tab becomes theirs. It used to
  // go home under the visitor's manifest it still held, where home is the
  // sign-in page, which found somebody signed in and went home again - over
  // and over until the tab crashed.
  it('hands the sign-in tab to whoever signed in when it was somebody else', async () => {
    const page = session.page()
    await signIn(page, 'student')
    await page.goto(`/assessment/batches/${BATCH}/my-entries`)
    await page.getByRole('heading', { level: 1 }).first().waitFor()
    await page.context().clearCookies()
    const lock = page.getByTestId('session-recovery')
    await comesBackTo(page, async () => (await lock.count()) > 0)
    await expect.poll(() => lock.getAttribute('data-state'), { timeout: 20_000 }).toBe('expired')

    const opening = page.context().waitForEvent('page')
    await page.getByTestId('session-sign-in').click()
    const signInTab = await opening
    let asked = 0
    signInTab.on('request', (request) => {
      if (new URL(request.url()).pathname.endsWith('/auth/session')) asked += 1
    })
    await submitSignIn(signInTab, 'counsellor')

    // the page that waited is the student's, and can only reload
    await expect.poll(() => lock.getAttribute('data-state'), { timeout: 20_000 }).toBe('switched')
    // the sign-in tab is the counsellor's now, somewhere past the sign-in page
    await expect
      .poll(() => new URL(signInTab.url()).pathname, { timeout: 20_000 })
      .not.toMatch(/^\/login/)
    const settled = asked
    await signInTab.waitForTimeout(3_000)
    expect(asked - settled).toBeLessThanOrEqual(1)
    expect(new URL(signInTab.url()).pathname).not.toMatch(/^\/login/)
  })
})

// Somebody else signs in in another tab, and this page never saw the session
// go: signing in there tells this tab, which asks who is signed in and finds
// it is not the reader any more. The page stays where it was, locked with only
// a reload, and asks nothing more as the new account.
describe('a page whose account changed in another tab', () => {
  const session = browsing()

  it('is locked at once and sends nothing as the new account', async () => {
    const page = session.page()
    await signIn(page, 'student')
    const where = `/assessment/batches/${BATCH}/my-result`
    await page.goto(where)
    await page.getByRole('heading', { level: 1 }).first().waitFor()

    // in another tab: signed out, and signed in again as somebody else
    const other = await page.context().newPage()
    await page.context().clearCookies()
    await signIn(other, 'counsellor')

    const lock = page.getByTestId('session-recovery')
    await expect.poll(() => lock.getAttribute('data-state'), { timeout: 20_000 }).toBe('switched')
    expect(new URL(page.url()).pathname).toBe(where)

    const asked: string[] = []
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.startsWith('/api/')) asked.push(request.url())
    })
    // coming back to it asks everything again, and none of it goes out
    await page.bringToFront()
    await page.evaluate(() => {
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
      window.dispatchEvent(new Event('focus'))
    })
    await page.waitForTimeout(2_000)
    expect(asked).toEqual([])
    expect(await lock.getAttribute('data-state')).toBe('switched')
  })
})
