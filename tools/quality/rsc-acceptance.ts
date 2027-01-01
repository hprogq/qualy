import fs from 'node:fs'
import path from 'node:path'
import { Effect, Fiber } from 'effect'
import { type Browser, chromium } from 'playwright'
import { repoRoot } from '../lib/manifest.ts'
import { type QualyServer, startQualyServer } from '../lib/qualy-server.ts'
import {
  acceptAddressMovedWhileTakenOver,
  acceptRapidBack,
  acceptRapidBackAcrossDocuments,
} from './rsc/rapid-back.ts'
import { acceptQuestionPages } from './rsc/question-pages.ts'
import { acceptRosterLoading } from './rsc/roster-loading.ts'
import { acceptRouteErrors } from './rsc/route-errors.ts'
import { acceptShellHandoff } from './rsc/shell-handoff.ts'
import { acceptTitleNavigation } from './rsc/title-navigation.ts'
import {
  appearanceFirstPaint,
  batchListFirstScreen,
  hydrationPositions,
  pageFirstScreen,
  railBegins,
  recoveryLinkHydration,
  shellFirstPaint,
} from './rsc/first-screens.ts'
import { headOfAPhone, levelsOfAPhone } from './rsc/page-under.ts'
import { mountHandler } from './rsc/host.ts'
import { overviewFirstScreen } from './rsc/overview-screen.ts'
import { acceptPagesAhead } from './rsc/pages-ahead.ts'
import { hydrated, signedInContext } from './rsc/reader.ts'
import { cancellation, cookies, publicAssetNames, refusals } from './rsc/requests.ts'
import {
  accounts,
  apiPort,
  check,
  dist,
  entrance,
  institution,
  results,
  site,
  step,
} from './rsc/run.ts'
import { choosingAnInstitution } from './rsc/institutions.ts'
import { changedHands, loginMethodsUnread, ownSessionChanges, sessionWent } from './rsc/sessions.ts'
import {
  askedFirst,
  frozenLiveChannels,
  grantSurfaces,
  guardedNavigation,
  pluginEntries,
  underPolicy,
} from './rsc/surfaces.ts'
import { batchFor, publishedIn, reviewerIn, seedInto, startedBatchFor } from './rsc/world.ts'

// The server-rendered document, accepted end to end on data of its own
// (docs/adr/0012-rsc-data-mode.md).
//
// Nothing here touches a developer's database or reads their .env: a scratch
// database is made from the committed lineage on the test server, seeded
// with an administrator and the demo accounts under passwords made for this
// run, and served by a backend started on exactly what this script passes.
// The production build of the server component handler (pnpm --filter
// @qualy/web-app build:rsc) is then mounted in an Effect http server the
// way a host would mount it - its own content security policy, enforced,
// with a nonce made for each response - and what a reader's browser and a
// reader's requests meet there is checked. Everything this script starts it
// stops, and the database goes last, failed run or not.
//
//   node tools/quality/rsc-acceptance.ts [words of the steps to make…]
//
// QUALY_TEST_DATABASE_URL names the test server (the compose stack's, on
// 5433, unless set); RSC_ACCEPTANCE_PORT the first of the two ports used.

if (!fs.existsSync(path.join(dist, 'rsc/index.js'))) {
  console.error(
    'rsc-acceptance: no build in apps/web/dist-rsc; run pnpm --filter @qualy/web-app build:rsc',
  )
  process.exit(1)
}

process.env['QUALY_TEST_DATABASE_URL'] ??= 'postgres://qualy:qualy@localhost:5433/qualy'
const { createTestContext } = await import('@qualy/plugin-database/testkit')

const checks = async () => {
  publicAssetNames()
  await step('requests refused', () => refusals())
  await step('cookies', () => cookies(scratch))
  await step('requests given up', () => cancellation())
  const browser = (opened = await chromium.launch({
    ignoreDefaultArgs: ['--hide-scrollbars'],
    args: ['--disable-features=OverlayScrollbar'],
  }))
  await step('the sign-in page', () => underPolicy(browser))
  await step('choosing an institution', () => choosingAnInstitution(browser))
  await step('the ways in unread', () => loginMethodsUnread(browser))
  await step('another session', () => changedHands(browser))
  await step('signing in and out', () => ownSessionChanges(browser))
  await step('a page that fails', async () =>
    acceptRouteErrors({
      context: await signedInContext(browser, 'admin', { ahead: false }),
      site,
      hydrated,
      check,
    }),
  )
  await step('a session that went', () => sessionWent(browser))
  const batch = await batchFor(scratch)
  await step('the list of rounds', () => batchListFirstScreen(browser, batch))
  await step('the front page of a round', async () => {
    const running = await startedBatchFor(scratch, 'RSC front page')
    await reviewerIn(scratch, running, 'admin')
    await overviewFirstScreen(browser, { running, planned: batch })
  })
  const editing = await batchFor(scratch, 'RSC question pages')
  await step('the pages of a question', async () =>
    acceptQuestionPages({
      context: await signedInContext(browser, 'admin'),
      site,
      batchId: editing,
      hydrated,
      check,
    }),
  )
  const started = await startedBatchFor(scratch)
  await step('the title of a page', async () =>
    acceptTitleNavigation({
      context: await signedInContext(browser, 'student', { ahead: false }),
      site,
      batchId: started,
      hydrated,
      check,
    }),
  )
  // everybody in it is scored for the first time once it runs, and a page that
  // is open then is told so: let that be over before pages are asked what they read
  {
    const context = await signedInContext(browser, 'student')
    const page = await context.newPage()
    await page.goto(`${site}/assessment/batches/${started}/my-result`)
    await page.getByTestId('score-total').waitFor()
    await page.waitForTimeout(2500)
    await context.close()
  }
  await step("the participant's account", () =>
    pageFirstScreen(browser, {
      name: "the participant's account",
      who: 'student',
      address: `/assessment/batches/${started}/my-result`,
      content: 'score-total',
      reads: [
        /\/me\/result(?:\?|$)/,
        /\/me\/result\/moves(?:\?|$)/,
        /\/items(?:\?|$)/,
        /\/me\/entries(?:\?|$)/,
        /\/me\/courses(?:\?|$)/,
        /\/score-groups(?:\?|$)/,
      ],
    }),
  )
  await step("the participant's filings", () =>
    pageFirstScreen(browser, {
      name: "the participant's filings",
      who: 'student',
      address: `/assessment/batches/${started}/my-entries`,
      // a round nothing was filed in yet says so
      content: 'claims-none',
      reads: [
        /\/me\/result(?:\?|$)/,
        /\/items(?:\?|$)/,
        /\/me\/entries(?:\?|$)/,
        /\/me\/courses(?:\?|$)/,
        /\/score-groups(?:\?|$)/,
        /\/timeline(?:\?|$)/,
      ],
    }),
  )
  await step("the participant's front page", () =>
    pageFirstScreen(browser, {
      name: "the participant's front page",
      who: 'student',
      address: `/assessment/batches/${started}`,
      content: 'desk-clear',
      reads: [
        /\/me\/overview(?:\?|$)/,
        /\/me\/activity\?/,
        /\/me\/result(?:\?|$)/,
        /\/timeline(?:\?|$)/,
      ],
    }),
  )
  await step('the roster', () =>
    pageFirstScreen(browser, {
      name: 'the roster',
      who: 'admin',
      address: `/assessment/batches/${started}/results`,
      content: 'roster-body',
      reads: [
        /\/roster(?:\?|$)/,
        /\/roster\/people\?/,
        /\/roster\/counts(?:\?|$)/,
        /\/timeline(?:\?|$)/,
      ],
    }),
  )
  await step('the questions of a round', () =>
    pageFirstScreen(browser, {
      name: 'the questions of a round',
      who: 'admin',
      address: `/assessment/batches/${editing}/items`,
      content: 'paper-table',
      reads: [
        /\/items(?:\?|$)/,
        /\/items\/standing(?:\?|$)/,
        /\/score-groups(?:\?|$)/,
        /\/item-options(?:\?|$)/,
        /\/access\/vacancies(?:\?|$)/,
        /\/review-alerts(?:\?|$)/,
      ],
    }),
  )
  const { id: person } = await scratch.row<{ id: string }>(
    `select p.id from batch_participants p join users u on u.id = p.user_id
      where p.batch_id = $1 and u.email = $2`,
    [started, accounts.student.email],
  )
  await step('from one frame to another', async () =>
    acceptShellHandoff({
      context: await signedInContext(browser, 'student', { ahead: false }),
      site,
      check,
    }),
  )
  await step('the pages ahead', () => acceptPagesAhead(browser, started))
  await step('going back fast', async () =>
    acceptRapidBack({
      context: await signedInContext(browser, 'admin', { ahead: false }),
      site,
      batchId: started,
      check,
    }),
  )
  {
    const people = await scratch.row<{ first: string; second: string }>(
      `select (select id from users where email = $1)::text as first,
              (select id from users where email = $2)::text as second`,
      [accounts.student.email, accounts.admin.email],
    )
    await acceptRapidBackAcrossDocuments({
      context: await signedInContext(browser, 'admin'),
      site,
      people: [people.first, people.second],
      check,
    })
    await acceptAddressMovedWhileTakenOver({
      context: await signedInContext(browser, 'admin'),
      site,
      check,
    })
  }
  await step('a slow roster', async () =>
    acceptRosterLoading({
      browser,
      context: await signedInContext(browser, 'admin'),
      site,
      address: `/assessment/batches/${started}/results`,
      person,
      check,
    }),
  )
  await step('one person on the roster', () =>
    pageFirstScreen(browser, {
      name: 'one person on the roster',
      who: 'admin',
      address: `/assessment/batches/${started}/results?participant=${person}`,
      // they open over the list, which is what the html has
      content: 'roster-body',
      reads: [
        /\/participants\/[0-9a-f-]+(?:\?|$)/,
        /\/participants\/[0-9a-f-]+\/result(?:\?|$)/,
        /\/claims\?/,
        /\/roster\/people\?/,
        /\/roster(?:\?|$)/,
      ],
    }),
  )
  await step('the claims of a round', () =>
    pageFirstScreen(browser, {
      name: 'the claims of a round',
      who: 'admin',
      address: `/assessment/batches/${started}/claims`,
      content: 'desk-empty',
      reads: [/\/claims\/contents(?:\?|$)/, /\/claims\?/, /\/items(?:\?|$)/],
    }),
  )
  await step('the stages of a round', () =>
    pageFirstScreen(browser, {
      name: 'the stages of a round',
      who: 'admin',
      address: `/assessment/batches/${started}/phases`,
      content: 'stages-body',
      reads: [/\/phases(?:\?|$)/, /\/items(?:\?|$)/, /\/score-groups(?:\?|$)/],
    }),
  )
  await step('the statistics of a round', () =>
    pageFirstScreen(browser, {
      name: 'the statistics of a round',
      who: 'admin',
      address: `/assessment/batches/${started}/statistics?top=30%25`,
      content: 'statistics-scores',
      reads: [
        /\/statistics(?:\?|$)/,
        /\/statistics\/scores(?:\?|$)/,
        /\/statistics\/groups\?share=30/,
        /\/statistics\/units\?/,
      ],
    }),
  )
  await publishedIn(started)
  await step('a publication as its people read it', () =>
    pageFirstScreen(browser, {
      name: 'a publication as its people read it',
      who: 'student',
      address: `/assessment/batches/${started}/published`,
      content: 'publication',
      // that they have it before them is the one thing the page says itself
      reads: [
        /\/publications(?:\/[^?]*)?\/mine(?:\/|\?|$)/,
        /\/publications\/[0-9a-f-]+\/people\?/,
      ],
    }),
  )
  await step('the publications of a round, for whoever runs it', () =>
    pageFirstScreen(browser, {
      name: 'the publications of a round, for whoever runs it',
      who: 'admin',
      address: `/assessment/batches/${started}/publications`,
      content: 'results-tab',
      reads: [
        /\/publications\?/,
        /\/publications\/[0-9a-f-]+(?:\?|$)/,
        /\/publications\/[0-9a-f-]+\/(?:units|results|accounts)(?:\?|$)/,
      ],
    }),
  )
  await step('what the office records in a round', () =>
    pageFirstScreen(browser, {
      name: 'what the office records in a round',
      who: 'admin',
      address: `/assessment/batches/${started}/record`,
      content: 'desk-empty',
      reads: [
        /\/office(?:\?|$)/,
        /\/office\/records\?/,
        /\/office\/counts(?:\?|$)/,
        /\/items(?:\?|$)/,
        /\/timeline(?:\?|$)/,
      ],
    }),
  )
  await step('the head of a phone', () =>
    headOfAPhone(browser, {
      list: '/assessment/batches',
      around: `/assessment/batches/${started}/record`,
      under: `/assessment/batches/${started}/record?item=all`,
    }),
  )
  await step('the pages of an application on a phone', () => levelsOfAPhone(browser))
  await reviewerIn(scratch, started)
  await step('the staff of a round', () =>
    pageFirstScreen(browser, {
      name: 'the staff of a round',
      who: 'admin',
      address: `/assessment/batches/${started}/access`,
      content: 'open-person',
      reads: [/\/access(?:\?|$)/, /\/access\/people\?/],
    }),
  )
  await step('the steps of review and who does them', () =>
    pageFirstScreen(browser, {
      name: 'the steps of review and who does them',
      who: 'admin',
      address: `/assessment/batches/${started}/access?tab=duties`,
      content: 'duties-body',
      reads: [/\/access(?:\?|$)/, /\/access\/duties\?/],
    }),
  )
  await step('the review queue', () =>
    pageFirstScreen(browser, {
      name: 'the review queue',
      who: 'student',
      address: `/assessment/batches/${started}/reviews`,
      content: 'desk-empty',
      reads: [/\/review(?:\?|$)/, /\/review\/queue\?/, /\/timeline(?:\?|$)/],
    }),
  )
  await step('the page of rounds', () =>
    pageFirstScreen(browser, {
      name: 'the page of rounds',
      who: 'admin',
      address: '/assessment/batches',
      content: 'enter-round',
      reads: [/^\/assessment\/rounds(?:[/?]|$)/],
    }),
  )
  await step("the reader's rounds", () =>
    pageFirstScreen(browser, {
      name: "the reader's rounds",
      who: 'student',
      address: '/account/batches',
      content: 'own-rounds',
      reads: [/^\/assessment\/me\/batches(?:\?|$)/],
    }),
  )
  // what another plugin does with people stands among the keys of the page
  await step('the list of users', () =>
    pageFirstScreen(browser, {
      name: 'the list of users',
      who: 'admin',
      address: '/organization/users',
      content: 'users-import',
      reads: [/^\/iam\/people\/(?:frame|table)(?:\?|$)/],
    }),
  )
  await step('the rail in a low window', () => railBegins(browser, batch))
  await step('positions through hydration', () => hydrationPositions(browser, batch))
  await step('the chosen appearance', () => appearanceFirstPaint(browser))
  await step('the first paint of a frame', () => shellFirstPaint(browser))
  await step('the way out of a failure', () => recoveryLinkHydration(browser))
  await step('who holds what', () => grantSurfaces(browser, scratch, batch))
  await step('a page with edits', () => guardedNavigation(browser, batch))
  await step('live channels', () => frozenLiveChannels(browser, batch))
  await step('every page of the plugins', () => pluginEntries(browser, scratch, batch))
  // the last: from here on somebody is led to another page than the one they ask for
  await step('what is asked before any page', () => askedFirst(browser))
}

let server: QualyServer | undefined
let host: ReturnType<typeof Effect.runFork> | undefined
let opened: Browser | undefined
const scratch = await createTestContext('rsc_acceptance')
let failure: unknown
try {
  // the one database this run may write: the scratch one it just made
  const name = new URL(scratch.url).pathname.slice(1)
  if (!name.startsWith('qualy_rsc_acceptance_')) throw new Error(`not a scratch database: ${name}`)
  await seedInto(scratch.url)
  server = startQualyServer({
    port: apiPort,
    mode: 'development',
    envFile: false,
    // its own mode, whatever this process runs react as
    env: {
      DATABASE_URL: scratch.url,
      QUALY_TENANT: institution,
      QUALY_PUBLIC_URL: entrance,
      // the host in front says which name its reader came to
      QUALY_TRUSTED_PROXIES: '127.0.0.1',
      QUALY_MAIL_DEFAULT_BACKEND: 'smtp',
      NODE_ENV: undefined,
      // models by name alone, for abilities to be there to open: nothing here
      // is ever sent to one, and the address is nobody's
      QUALY_LLM_BAILIAN_BASE_URL: 'https://models.invalid/compatible-mode/v1',
      QUALY_LLM_BAILIAN_API_KEY: 'acceptance',
      QUALY_LLM_TOKENHUB_API_KEY: 'acceptance',
      QUALY_LLM_MADE_UP_DATA: 'true',
      // the filing records the sign-in page sets in its foot, when a run
      // wants the page as a deployment that has them draws it
      ...Object.fromEntries(
        ['QUALY_ICP_RECORD', 'QUALY_MPS_RECORD', 'QUALY_MPS_RECORD_URL'].map((name) => [
          name,
          process.env[name],
        ]),
      ),
    },
  })
  await server.waitUntilReady()
  host = await mountHandler()
  if (process.env['RSC_ACCEPTANCE_HOLD'] === '1') {
    // the stack kept up for looking at by hand, until interrupted
    const batch = await batchFor(scratch)
    const started = await startedBatchFor(scratch)
    await reviewerIn(scratch, started)
    console.log(`rsc-acceptance: holding ${site}`)
    fs.writeFileSync(
      path.join(repoRoot, 'node_modules/.cache/rsc-acceptance.json'),
      JSON.stringify({ site, accounts, batch, started }),
    )
    await new Promise<void>((resolve) => process.once('SIGINT', () => resolve()))
  } else {
    await checks()
  }
} catch (error) {
  failure = error
} finally {
  await opened?.close().catch(() => {})
  if (host !== undefined) await Effect.runPromise(Fiber.interrupt(host)).catch(() => {})
  // the backend first: a database is not dropped from under its own server
  await server?.stop().catch(() => {})
  await scratch.dispose().catch((error: unknown) => {
    console.error('rsc-acceptance: drop failed', error)
    failure =
      failure === undefined
        ? error
        : new AggregateError([failure, error], 'acceptance and cleanup failed')
  })
}

for (const result of results) {
  console.log(
    `${result.ok ? 'pass' : 'FAIL'}  ${result.name}${result.detail ? `\n      ${result.detail}` : ''}`,
  )
}
if (failure !== undefined) {
  console.error('rsc-acceptance: stopped early', failure)
  if (server !== undefined) console.error(server.output().split('\n').slice(-30).join('\n'))
}
process.exit(failure === undefined && results.every((result) => result.ok) ? 0 : 1)
