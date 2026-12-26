import type { Browser } from 'playwright'
import {
  holdActivity,
  overviewFixtureHits,
  overviewFixtureKey,
  overviewFixtures,
  slowActivityReads,
} from './host.ts'
import {
  browserSessions,
  hydrated,
  inPage,
  manifestOf,
  pageOf,
  painted,
  signedInContext,
  sessionOf,
} from './reader.ts'
import { IDENTITY_HEADER, PROTOCOL_HEADER, RELEASE_HEADER } from './requests.ts'
import { check, site } from './run.ts'
import { ownReads } from './sessions.ts'

// The round's front page as it is first drawn: fast, slow and restored. Read
// by somebody who manages the round and reviews in it, so what waits, what
// was decided lately and the note of its managers are all there.

/** what the reader decided lately: still on its way, or here */
const judged = (reading: boolean) =>
  `[data-testid=desk-judged]${reading ? '[aria-busy=true]' : ':not([aria-busy])'}`

/** the batch overview's first screen, as the server draws it and the page takes it over */
export const overviewFirstScreen = async (
  browser: Browser,
  {
    running: batch,
    planned,
  }: {
    /** a round in its stage, which the reader manages and reviews in */
    readonly running: string
    /** one whose plan nobody has made yet */
    readonly planned: string
  },
) => {
  const address = `/assessment/batches/${batch}`
  const missing = '/assessment/batches/01a1b345-0000-7000-8000-000000000000'
  const firstReads = [`/assessment/batches/${batch}`, '/timeline', '/me/overview', '/me/activity']

  // Read the desk and what was decided lately through the real API as this
  // user first. Their captured answers remove database timing from the fast
  // SSR assertion, without replacing the authorization check.
  const still = await signedInContext(browser, 'admin', { javaScriptEnabled: false })
  const cookie = browserSessions.get('admin')
  if (cookie === undefined) throw new Error('the overview fixture has no session')
  const identity = (await manifestOf(cookie)).identity
  if (identity === undefined) throw new Error('the overview fixture has no authenticated identity')
  const release = await pageOf()
  const apiPaths = [
    `/api/assessment/batches/${batch}/me/overview`,
    `/api/assessment/batches/${batch}/me/activity?perspective=reviewer&about=own&limit=5`,
  ]
  overviewFixtures.clear()
  overviewFixtureHits.clear()
  for (const path of apiPaths) {
    const response = await fetch(`${site}${path}`, {
      headers: {
        cookie,
        [IDENTITY_HEADER]: identity,
        [PROTOCOL_HEADER]: release.protocol,
        [RELEASE_HEADER]: release.release,
      },
    })
    if (!response.ok) throw new Error(`overview fixture read failed (${response.status})`)
    const text = await response.text()
    const value = JSON.parse(text) as { items?: unknown[] }
    if (path.includes('/me/activity') && (!Array.isArray(value.items) || value.items.length !== 0))
      throw new Error('overview fixture activity is not empty')
    overviewFixtures.set(overviewFixtureKey(new URL(path, site)), text)
  }

  // the screen is in the html's own elements, scripts or none
  await still.addCookies([{ name: 'acceptance_fixture', value: 'overview-fast', url: site }])
  const html = await still.newPage()
  await html.goto(`${site}${address}`)
  const drawn = await Promise.all([
    ...['batch-note', 'stage-now', 'desk-clear'].map((id) => painted(html.getByTestId(id))),
    painted(html.locator(judged(false))),
  ])
  check("draws the overview's first screen in the html", drawn.every(Boolean), drawn)
  check(
    'uses each authenticated fast overview fixture during SSR',
    apiPaths.every(
      (path) => (overviewFixtureHits.get(overviewFixtureKey(new URL(path, site))) ?? 0) > 0,
    ),
    Object.fromEntries(overviewFixtureHits),
  )
  const rail = html.getByTestId('workspace-rail')
  check(
    'paints the account and authorized workspace rail without JavaScript',
    (await painted(html.getByRole('button', { name: '系统管理员' }))) &&
      (await painted(rail.locator(`a[href="${address}/items"]`))),
  )
  // the note is the server's own: drawn there from its markup, styled by
  // rules compiled in the server component environment
  const strong = html.getByTestId('batch-note').locator('strong').first()
  const weight = (await painted(strong))
    ? await strong.evaluate(
        (node) =>
          (
            globalThis as unknown as {
              getComputedStyle(element: unknown): { readonly fontWeight: string }
            }
          ).getComputedStyle(node).fontWeight,
      )
    : null
  check("draws the batch's note on the server with its own styles", weight === '600', weight)
  // what the workspace's rail may show is the workspace's to prepare, so a
  // page of the batch with no server entry of its own is drawn with it too
  await html.goto(`${site}${address}/phases`)
  check(
    'paints the authorized workspace rail on a batch page with no server entry',
    await painted(html.getByTestId('workspace-rail').locator(`a[href="${address}/items"]`)),
  )
  await html.goto(`${site}${missing}`)
  check(
    'draws a batch that is not there as not there in the html',
    await html.locator('[data-slot=resource-state][data-state=missing]').isVisible(),
  )
  await still.close()

  // A genuinely slow activity read is still the real API, held by the
  // test proxy until its skeleton has been observed. Without scripts its skeleton stays; with scripts the real
  // answer eventually replaces it after the streamed handoff.
  {
    const staticContext = await signedInContext(browser, 'admin', { javaScriptEnabled: false })
    await staticContext.addCookies([
      { name: 'acceptance_fixture', value: 'overview-slow', url: site },
      { name: 'acceptance_fault', value: 'activity-slow', url: site },
    ])
    const staticPage = await staticContext.newPage()
    const before = slowActivityReads
    const releaseStatic = holdActivity()
    const response = await staticPage.goto(`${site}${address}`, { waitUntil: 'commit' })
    // the page follows the frame it stands in as one part, which only a script
    // puts in its place: without one the outline of it stays
    const waits = staticPage.locator('[data-slot="outline"]').filter({ visible: true }).first()
    await waits.waitFor({ timeout: 10_000 }).finally(releaseStatic)
    await staticPage.waitForLoadState('load')
    const shown = await Promise.all([
      painted(staticPage.getByTestId('workspace-rail')),
      painted(waits),
      painted(staticPage.locator('.qualy-scripts-off')),
    ])
    check(
      'keeps the overview shell and script notice when activity is slow without JavaScript',
      response?.status() === 200 && slowActivityReads > before && shown.every(Boolean),
      { status: response?.status(), slowReads: slowActivityReads - before, shown },
    )
    await staticContext.close()

    const context = await signedInContext(browser, 'admin')
    await context.addCookies([
      { name: 'acceptance_fixture', value: 'overview-slow', url: site },
      { name: 'acceptance_fault', value: 'activity-slow', url: site },
    ])
    const page = await context.newPage()
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message.slice(0, 200)))
    const beforeClient = slowActivityReads
    const releaseClient = holdActivity()
    const navigation = await page.goto(`${site}${address}`, { waitUntil: 'commit' })
    const bones = await page
      .locator(judged(true))
      .waitFor({ state: 'visible', timeout: 10000 })
      .then(
        () => true,
        () => false,
      )
      .finally(releaseClient)
    const settled = await page
      .locator(judged(false))
      .waitFor({ state: 'visible', timeout: 15000 })
      .then(
        () => true,
        () => false,
      )
    check(
      'renders the real slow activity after JavaScript takes over',
      navigation?.status() === 200 &&
        slowActivityReads > beforeClient &&
        bones &&
        settled &&
        errors.length === 0,
      {
        status: navigation?.status(),
        slowReads: slowActivityReads - beforeClient,
        bones,
        settled,
        errors,
      },
    )
    await context.close()
  }
  overviewFixtures.clear()

  // the page does not ask again for what the html was drawn from; what the
  // live channel sets off is the channel's, after it has spoken
  for (const [at, which, width, timezoneId] of [
    [address, '1400px', 1400, undefined],
    [address, '390px, America/New_York', 390, 'America/New_York'],
    [missing, 'a batch not there', 1400, undefined],
  ] as const) {
    const context = await signedInContext(browser, 'admin', {
      width,
      ...(timezoneId === undefined ? {} : { timezoneId }),
    })
    const page = await context.newPage()
    const mismatches: string[] = []
    page.on('console', (message) => {
      if (/hydrat/i.test(message.text())) mismatches.push(message.text().slice(0, 300))
    })
    page.on('pageerror', (error) => mismatches.push(error.message.slice(0, 300)))
    const asked = await ownReads(page, at)
    const subject = at === missing ? [missing] : firstReads
    const again = asked.filter((url) => subject.some((read) => url.split('?')[0]!.endsWith(read)))
    check(
      `takes the overview over without asking again (${which})`,
      again.length === 0 && mismatches.length === 0,
      { again, mismatches },
    )
    await context.close()
  }

  // the batch's live channel goes on as before: a plan written elsewhere
  // reaches the open page without a reload
  {
    const context = await signedInContext(browser, 'admin')
    const page = await context.newPage()
    await ownReads(page, `/assessment/batches/${planned}`)
    await inPage(page, 'window.__same = true')
    const admin = await sessionOf('admin')
    const written = await fetch(`${site}/api/assessment/batches/${planned}/phases`, {
      method: 'PUT',
      headers: { cookie: admin, 'content-type': 'application/json' },
      body: JSON.stringify({
        phases: [{ phaseKey: 'acceptance-submission', displayName: 'Acceptance submission' }],
      }),
    })
    // the timetable is behind the strip of the round, which only one with stages has
    const plan = page.getByTestId('stage-key')
    const arrived = await plan
      .click({ timeout: 10_000 })
      .then(() => page.getByText('Acceptance submission').first().waitFor({ timeout: 5_000 }))
      .then(
        () => true,
        () => false,
      )
    const same = await inPage<boolean>(page, 'window.__same === true')
    check(
      'brings a plan written elsewhere into the open overview',
      written.status === 200 && arrived && same,
      { written: written.status, arrived, same },
    )
    await context.close()
  }

  // a session that goes after the document started: the render still draws
  // the page, without the desk it could not read, and the page's own read of
  // the desk meets the lapse and hands it to the session's recovery
  {
    const context = await signedInContext(browser, 'admin')
    await context.addCookies([{ name: 'acceptance_fault', value: 'session', url: site }])
    const page = await context.newPage()
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message.slice(0, 200)))
    const response = await page.goto(`${site}${address}`)
    await hydrated(page)
    const state = await page
      .getByTestId('session-recovery')
      .getAttribute('data-state', { timeout: 10_000 })
      .catch(() => null)
    const note = await page.getByTestId('batch-note').isVisible()
    check(
      'hands a session lost after the document started to the recovery',
      response?.status() === 200 && state !== null && note && errors.length === 0,
      { status: response?.status(), state, note, errors },
    )
    await context.close()
  }
}
