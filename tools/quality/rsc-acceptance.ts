import fs from 'node:fs'
import path from 'node:path'
import { Effect, Fiber } from 'effect'
import { type Browser, chromium } from 'playwright'
import { repoRoot } from '../lib/manifest.ts'
import { type QualyServer, startQualyServer } from '../lib/qualy-server.ts'
import { acceptItemEditor } from './rsc/item-editor.ts'
import {
  acceptAddressMovedWhileTakenOver,
  acceptRapidBack,
  acceptRapidBackAcrossDocuments,
} from './rsc/rapid-back.ts'
import { acceptRosterLoading } from './rsc/roster-loading.ts'
import { acceptRouteErrors } from './rsc/route-errors.ts'
import { acceptShellHandoff } from './rsc/shell-handoff.ts'
import { acceptTitleNavigation } from './rsc/title-navigation.ts'
import {
  batchListFirstScreen,
  hydrationPositions,
  pageFirstScreen,
  recoveryLinkHydration,
  shellFirstPaint,
} from './rsc/first-screens.ts'
import { mountHandler } from './rsc/host.ts'
import { overviewFirstScreen } from './rsc/overview-screen.ts'
import { hydrated, signedInContext } from './rsc/reader.ts'
import { cancellation, cookies, publicAssetNames, refusals } from './rsc/requests.ts'
import { accounts, apiPort, check, dist, results, site } from './rsc/run.ts'
import { changedHands, loginMethodsUnread, ownSessionChanges, sessionWent } from './rsc/sessions.ts'
import {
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
//   node tools/quality/rsc-acceptance.ts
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
  await refusals()
  await cookies(scratch)
  await cancellation()
  browser = await chromium.launch({
    ignoreDefaultArgs: ['--hide-scrollbars'],
    args: ['--disable-features=OverlayScrollbar'],
  })
  await underPolicy(browser)
  await loginMethodsUnread(browser)
  await changedHands(browser)
  await ownSessionChanges(browser)
  await acceptRouteErrors({
    context: await signedInContext(browser, 'admin'),
    site,
    hydrated,
    check,
  })
  await sessionWent(browser)
  const batch = await batchFor(scratch)
  await batchListFirstScreen(browser, batch)
  await overviewFirstScreen(browser, batch)
  const editing = await batchFor(scratch, 'RSC editor acceptance')
  await acceptItemEditor({
    context: await signedInContext(browser, 'admin'),
    site,
    batchId: editing,
    hydrated,
    check,
  })
  const started = await startedBatchFor(scratch)
  await acceptTitleNavigation({
    context: await signedInContext(browser, 'student'),
    site,
    batchId: started,
    hydrated,
    check,
  })
  await pageFirstScreen(browser, {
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
  })
  await pageFirstScreen(browser, {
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
  })
  await pageFirstScreen(browser, {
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
  })
  await pageFirstScreen(browser, {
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
  })
  await pageFirstScreen(browser, {
    name: 'item settings with a warning',
    who: 'admin',
    address: `/assessment/batches/${started}/items`,
    content: 'page-notices',
    staticNotice: 'items-unreachable-notice',
    withAdminNotices: true,
    reads: [/\/review-alerts(?:\?|$)/],
  })
  const { id: person } = await scratch.row<{ id: string }>(
    `select p.id from batch_participants p join users u on u.id = p.user_id
      where p.batch_id = $1 and u.email = $2`,
    [started, accounts.student.email],
  )
  await acceptShellHandoff({ context: await signedInContext(browser, 'student'), site, check })
  await acceptRapidBack({
    context: await signedInContext(browser, 'admin'),
    site,
    batchId: started,
    check,
  })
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
      person: people.first,
      check,
    })
  }
  await acceptRosterLoading({
    browser,
    context: await signedInContext(browser, 'admin'),
    site,
    address: `/assessment/batches/${started}/results`,
    person,
    check,
  })
  await pageFirstScreen(browser, {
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
  })
  await pageFirstScreen(browser, {
    name: 'the claims of a round',
    who: 'admin',
    address: `/assessment/batches/${started}/claims`,
    content: 'desk-empty',
    reads: [/\/claims\/contents(?:\?|$)/, /\/claims\?/, /\/items(?:\?|$)/],
  })
  await pageFirstScreen(browser, {
    name: 'the stages of a round',
    who: 'admin',
    address: `/assessment/batches/${started}/phases`,
    content: 'stages-body',
    reads: [/\/phases(?:\?|$)/, /\/items(?:\?|$)/, /\/score-groups(?:\?|$)/],
  })
  await pageFirstScreen(browser, {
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
  })
  await publishedIn(started)
  await pageFirstScreen(browser, {
    name: 'a publication as its people read it',
    who: 'student',
    address: `/assessment/batches/${started}/published`,
    content: 'publication',
    // that they have it before them is the one thing the page says itself
    reads: [/\/publications(?:\/[^?]*)?\/mine(?:\/|\?|$)/, /\/publications\/[0-9a-f-]+\/people\?/],
  })
  await pageFirstScreen(browser, {
    name: 'the publications of a round, for whoever runs it',
    who: 'admin',
    address: `/assessment/batches/${started}/publications`,
    content: 'results-tab',
    reads: [
      /\/publications\?/,
      /\/publications\/[0-9a-f-]+(?:\?|$)/,
      /\/publications\/[0-9a-f-]+\/(?:units|results|accounts)(?:\?|$)/,
    ],
  })
  await pageFirstScreen(browser, {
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
  })
  await reviewerIn(scratch, started)
  await pageFirstScreen(browser, {
    name: 'the staff of a round',
    who: 'admin',
    address: `/assessment/batches/${started}/access`,
    content: 'open-person',
    reads: [/\/access(?:\?|$)/, /\/access\/people\?/],
  })
  await pageFirstScreen(browser, {
    name: 'the steps of review and who does them',
    who: 'admin',
    address: `/assessment/batches/${started}/access?tab=duties`,
    content: 'duties-body',
    reads: [/\/access(?:\?|$)/, /\/access\/duties\?/],
  })
  await pageFirstScreen(browser, {
    name: 'the review queue',
    who: 'student',
    address: `/assessment/batches/${started}/reviews`,
    content: 'desk-empty',
    reads: [/\/review(?:\?|$)/, /\/review\/queue\?/, /\/timeline(?:\?|$)/],
  })
  await pageFirstScreen(browser, {
    name: "the reader's rounds",
    who: 'student',
    address: '/account/batches',
    content: 'person-batches',
    reads: [/^\/assessment\/me\/batches(?:\?|$)/],
  })
  await hydrationPositions(browser, batch)
  await shellFirstPaint(browser)
  await recoveryLinkHydration(browser)
  await grantSurfaces(browser, scratch, batch)
  await guardedNavigation(browser, batch)
  await frozenLiveChannels(browser, batch)
  await pluginEntries(browser, scratch, batch)
}

let server: QualyServer | undefined
let host: ReturnType<typeof Effect.runFork> | undefined
let browser: Browser | undefined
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
      QUALY_MAIL_DEFAULT_BACKEND: 'smtp',
      NODE_ENV: undefined,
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
  await browser?.close().catch(() => {})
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
