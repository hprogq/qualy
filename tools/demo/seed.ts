// The demonstration dataset, from an empty database to three years of
// history and a selection in progress.
//
//   pnpm demo:reset-db
//   QUALY_DEMO_DATABASE_URL=postgres://qualy:qualy@localhost:5434/qualy_demo pnpm demo:seed
//
// Everything goes through the product's own services (tools/demo/runtime.ts
// says how), at the moment the story says it happened (tools/demo/timeline.ts
// says how that is placed afterwards). Chance is seeded: the same run gives
// the same database.

import { Effect } from 'effect'
import { sql } from 'kysely'
import { runSql } from '@qualy/plugin-database/testkit'
import fs from 'node:fs'
import { serialize } from 'node:v8'
import { Pool } from 'pg'
import { seedTenant } from '../fixtures/seed.ts'
import { demoUrl, describeTarget, requireEmpty } from './target.ts'
import { runOverDemo, runSeedingHooks } from './runtime.ts'
import { Timeline, rewrite } from './timeline.ts'
import { branch, type Branch, bringBack, copyAs, tidyBranches } from './branches.ts'
import { CALENDAR, daysFrom } from './calendar.ts'
import type { BranchAnswer, BranchInput } from './seed-branch.ts'
import { FORMULAS } from './formulas.ts'
import { SEED, Story, makeRandom, principalOf } from './seed/context.ts'
import { buildWorld } from './seed/world.ts'
import { draftFormula, publishFormula, shareVersion } from './seed/formulas.ts'
import { TERM_PLANS, dayAt } from './seed/term/plan.ts'
import { betweenTerms, handOver, type Away } from './seed/movements.ts'
import type { Student } from './seed/world.ts'
import {
  arrangeSignInPage,
  PERSONA_PASSWORD_REQUIRED,
  openPersonaAccounts,
  personaPassword,
} from './seed/personas.ts'
import { amendLibrary, fillLibrary, leaveLibraryOpen, openLibrary } from './seed/library.ts'
import { publishStory } from './seed/publications.ts'
import { CLOSED, COMPANY, EXPIRED, runCompany, shutOthers } from './seed/others.ts'
import { fillToday } from './seed/today.ts'
import { runSelection } from './seed/selection.ts'
import { episodeHostOf, seedOptionsOf, termsToSeed } from './options.ts'
import { EPISODE_KINDS, episodesOf } from './seed/episodes.ts'
import { STAGING, shutDoors } from './seed/stages.ts'
import { writeSignIns } from './seed/telemetry.ts'
import { privateIdentityOf } from './seed/private-identity.ts'
import { productRootFor } from '@qualy/assembly'
import { compileMessages } from '@qualy/message-build'
import { installProductMessages } from '@qualy/text/node'
import { manifestPath } from '../lib/manifest.ts'
import { DEMO_TENANT, demoAccountsFrom } from './accounts.ts'

const accounts = demoAccountsFrom(process.env)
const url = demoUrl()
privateIdentityOf()
// the one account that can change how everybody signs in: never a committed value
const adminPassword = process.env.QUALY_DEMO_ADMIN_PASSWORD
if (adminPassword === undefined || adminPassword.length < 15) {
  throw new Error(
    'QUALY_DEMO_ADMIN_PASSWORD must name the demo system administrator’s password (15 characters or more)',
  )
}
// the accounts the demonstration signs in as: not a committed value either
const accountsPassword = personaPassword()
if (accountsPassword === undefined) throw new Error(PERSONA_PASSWORD_REQUIRED)
// demo:check takes the same two flags, to know what this run left out
const { stage, migrationBefore } = seedOptionsOf(process.argv.slice(2))
// QUALY_DEMO_TERMS stops after that many terms, or seeds only the terms it
// names, each after the movements just before it but none of the terms it
// skips; QUALY_DEMO_EPISODES=first plays every episode in the first of them.
// Both are for working on the scenario, and are refused before anything is
// written when they cannot play.
const terms = termsToSeed(process.env.QUALY_DEMO_TERMS, TERM_PLANS)
const episodeHost = episodeHostOf(
  process.env.QUALY_DEMO_EPISODES,
  terms.map(({ plan }) => plan.term),
  (term) => shutDoors(STAGING[term], EPISODE_KINDS),
)
await requireEmpty(url)
await compileMessages({ manifestPath: manifestPath() })
await installProductMessages(productRootFor(manifestPath()))
console.log(`seeding ${describeTarget(url)}`)
const startedAt = CALENDAR.now.getTime()
const realStart = Date.now()
/** a moment some days before one the school's calendar names */
const before = (day: string, days: number, time: string) => dayAt(daysFrom(day, -days), 0, time)

const openPool = (max?: number) => new Pool({ connectionString: url, ...(max && { max }) })
const timeline = new Timeline(() => openPool(1))
await timeline.begin()

// the tenant, its root and its administrator: what every one begins with,
// made by the product in the summer before the first term
await timeline.record(before(CALENDAR.first.material.start, 14, '10:00'), () =>
  runOverDemo(
    url,
    seedTenant({
      slug: DEMO_TENANT,
      name: '大连外国语大学',
      adminEmail: accounts.presenters.admin.email,
      adminPassword,
    }) as Effect.Effect<unknown, unknown, never>,
  ),
)
const lookup = openPool(1)
const [made] = (
  await lookup.query<{ tenant: string; admin: string }>(
    `select t.id as tenant, u.id as admin from tenants t join users u on u.tenant_id = t.id
      where t.slug = $1 and u.email = $2`,
    [DEMO_TENANT, accounts.presenters.admin.email],
  )
).rows
await lookup.end()
if (made === undefined) throw new Error(`the tenant ${DEMO_TENANT} was not made`)
const { tenant: tenantId, admin: adminId } = made

const random = makeRandom(SEED)
const admin = principalOf(tenantId, adminId)
/** whoever runs the college's rounds, once the world has them */
let lead = ''
const story = new Story(timeline, before(CALENDAR.first.material.start, 14, '10:05'))

/** formulas written for the selection, a few weeks before it opens */
const LATER_FORMULAS = ['scaled']

/** the lead's formulas offered to the college once they are first published */
const SHARED_FORMULAS = ['identity', 'competition', 'research', 'sport']

const publishRemaining = (
  tenantId: string,
  author: ReturnType<typeof principalOf>,
  story: Story,
  versions: Map<string, string[]>,
  functions: Map<string, { functionId: string; draftRevision: number }>,
  now: number,
) =>
  Effect.gen(function* () {
    story.set(new Date(now - 25 * 86_400_000))
    for (const key of LATER_FORMULAS) {
      const published = yield* publishFormula(tenantId, key, author, story, 1)
      versions.set(key, [...published.versionIds])
      functions.set(key, {
        functionId: published.functionId,
        draftRevision: published.draftRevision,
      })
    }
    // a run cut short before the second term has not yet published the
    // competition formula's second version, which the selection uses
    const competition = functions.get('competition')!
    if ((versions.get('competition') ?? []).length < 2) {
      const next = yield* publishFormula(tenantId, 'competition', author, story, 2, {
        ...competition,
        published: 1,
      })
      versions.set('competition', [...versions.get('competition')!, ...next.versionIds])
    }
    return versions
  })

/** a part of the story that changes the school itself, which everything after it finds so */
const told = <A>(part: Effect.Effect<A, unknown, unknown>) =>
  runOverDemo(
    url,
    Effect.andThen(story.step(runSeedingHooks), part) as Effect.Effect<A, unknown, never>,
  )

const opening = Effect.gen(function* () {
  // the school takes the system on ahead of the first assessment it runs in it
  story.set(before(CALENDAR.first.opens, 11, '09:30'))
  const world = yield* buildWorld({ tenantId, admin, story, random, accounts })
  lead = world.staff.manager.id
  console.log(`world: ${world.students.length} students, ${world.classes.size} classes`)
  yield* arrangeSignInPage(world, story)

  const library = yield* openLibrary(world, story)

  // the assessment lead writes the formulas the first term needs
  story.set(before(CALENDAR.first.opens, 8, '15:00'))
  const author = principalOf(tenantId, world.staff.manager.id)
  const versions = new Map<string, string[]>()
  const functions = new Map<string, { functionId: string; draftRevision: number }>()
  for (const spec of FORMULAS) {
    if (LATER_FORMULAS.includes(spec.key)) continue
    const published = yield* publishFormula(tenantId, spec.key, author, story, 1)
    versions.set(spec.key, [...published.versionIds])
    functions.set(spec.key, {
      functionId: published.functionId,
      draftRevision: published.draftRevision,
    })
  }

  // the formulas every term leans on, offered to the college's other authors
  // as first published - what the lead shares is a version, never a draft
  story.set(before(CALENDAR.first.opens, 4, '10:20'))
  for (const key of SHARED_FORMULAS) {
    yield* shareVersion(tenantId, functions.get(key)!.functionId, 1, [world.college], author, story)
  }
  // and the system administrator's own: one published and offered to the
  // college, which the lead finds among the formulas shared with them, and
  // one still a draft
  story.set(before(CALENDAR.first.opens, -3, '16:10'))
  const hours = yield* publishFormula(tenantId, 'service-hours', admin, story)
  yield* shareVersion(tenantId, hours.functionId, 1, [world.root], admin, story)
  yield* draftFormula(tenantId, 'language-band', admin, story)
  const schoolAuthor = principalOf(tenantId, world.staff.schoolFormulaAuthor.id)
  const shared = yield* publishFormula(tenantId, 'per-count', schoolAuthor, story)
  yield* shareVersion(tenantId, shared.functionId, 1, [world.root], schoolAuthor, story)

  return { world, library, versions, functions, author }
})
const { world, library, versions, functions, author } = await told(opening)
// the student a visitor signs in as stays in the cohort from start to end
const personaStudent = world.cast.student

const branches: Branch<BranchAnswer>[] = []
/** plays a part that reads the school as it stands now and changes nothing of it */
const aside = async (name: string, input: BranchInput) => {
  await timeline.rest()
  branches.push(await branch(url, name, new URL('./seed-branch.ts', import.meta.url), input))
}
const sent = () => {
  const { nextName: _, ...rest } = world
  return rest
}

const away: Away[] = []
let leaving: Student[] = []
const seeded: { readonly term: string; readonly status: 'active' | 'archived' }[] = []
for (const { plan, index } of terms) {
  await told(
    Effect.gen(function* () {
      if (index > 0) {
        // the summer or the winter before it, by its place among all the terms
        story.set(dayAt(plan.day, -20, '10:00'))
        yield* betweenTerms({ world, index, away, leaving, random, story })
      }
      if (plan.term !== '23-24-1' && versions.get('competition')!.length < 2) {
        // the new rules make team places step down by 0.1
        story.set(dayAt(plan.day, -9, '16:00'))
        const competition = functions.get('competition')!
        const next = yield* publishFormula(tenantId, 'competition', author, story, 2, {
          ...competition,
          published: 1,
        })
        versions.set('competition', [...versions.get('competition')!, ...next.versionIds])
      }
      if (plan.term === '24-25-1' || plan.term === '25-26-1') {
        story.set(dayAt(plan.day, -12, '14:00'))
        yield* handOver(world, random, story, away)
      }
      yield* amendLibrary(world, story, library, plan.term)
    }),
  )
  const eligible = world.students.filter(
    (student) =>
      student.classKey.startsWith('2023-') &&
      !away.some((one) => one.student.id === student.id) &&
      ![...world.classLeads.values()].flat().includes(student.id) &&
      !world.majorLeads.includes(student.id) &&
      !world.personas.has(student.id),
  )
  const onLeave = [...eligible].sort((a, b) => a.activity - b.activity).slice(0, plan.onLeave)
  const active = plan.term === '25-26-2'
  await aside(`term_${plan.term}`, {
    kind: 'term',
    world: sent(),
    term: {
      plan,
      episodes: episodesOf(plan.term, episodeHost),
      versions,
      library,
      onLeave,
      persona: personaStudent,
      active,
    },
  })
  seeded.push({ term: plan.term, status: active ? 'active' : 'archived' })
  leaving = onLeave
}

// the demonstration accounts open, a few weeks before the selection
story.set(new Date(startedAt - 27 * 86_400_000))
const personas = await told(openPersonaAccounts(world, story, accountsPassword, accounts))
await aside('secondary', { kind: 'secondary', world: sent() })

// and what was told aside comes back, one after the other
const history: { batchId: string; term: string; status: 'active' | 'archived' }[] = []
const main = openPool(2)
let steps = 0
// one that fails is heard of at once, whichever is waited for
const answers = await Promise.all(branches.map((one) => one.done))
for (const [order, one] of branches.entries()) {
  const answer = answers[order]!
  const changed = await bringBack(main, one)
  steps += answer.steps
  const counts = answer.outcome
    ? `${answer.outcome.participants.size} participants, ${[...answer.outcome.counts].map(([label, n]) => `${label} ${n}`).join(', ')} `
    : ''
  console.log(`${one.name}: ${counts}(${answer.seconds}s)`)
  if (changed.size > 0) {
    throw new Error(
      `${one.name} changed what it found: ${[...changed].map(([table, n]) => `${table} ${n}`).join(', ')}`,
    )
  }
  const term = seeded[order]
  if (answer.outcome && term) history.push({ batchId: answer.outcome.batchId, ...term })
}
await main.end()
await tidyBranches(url, branches)

// for working on what follows without the semesters again: the school as it is
// now, beside a copy of the database (QUALY_DEMO_FROM goes on from both)
if (process.env.QUALY_DEMO_KEEP) {
  fs.writeFileSync(
    process.env.QUALY_DEMO_KEEP,
    serialize({ world: sent(), library, versions, functions, history, away, personas }),
    { mode: 0o600 },
  )
  await timeline.rest()
  await copyAs(url, `${new URL(url).pathname.slice(1)}_kept`)
}

const closing = Effect.gen(function* () {
  yield* fillLibrary(world, story, library)
  const selection = yield* runSelection({
    world,
    library,
    versions: yield* publishRemaining(tenantId, author, story, versions, functions, startedAt),
    story,
    random,
    history,
    options: { stage, migrationBefore },
    now: new Date(startedAt),
    personas,
    away: new Set(away.map((one) => one.student.id)),
  })
  console.log(
    `selection (${stage}${migrationBefore ? ', route change left for the demo' : ''}): ${selection.applicants.length} applicants, ${[
      ...selection.counts.entries(),
    ]
      .map(([label, n]) => `${label} ${n}`)
      .join(', ')}`,
  )
  yield* leaveLibraryOpen(world, story, library)
  const running = history.find(({ status }) => status === 'active')
  if (running !== undefined) {
    yield* fillToday({
      world,
      story,
      library,
      versions,
      accounts,
      running: running.batchId,
      password: accountsPassword,
    })
  }
})

await told(closing)

// the other tenants: each made as the first was, and only one of them in use
for (const [index, { slug, name }] of [COMPANY, CLOSED, EXPIRED].entries()) {
  await timeline.record(before(CALENDAR.today, 61 - index, '09:00'), () =>
    runOverDemo(
      url,
      seedTenant({
        slug,
        name,
        adminEmail: accounts.presenters.admin.email,
        adminPassword,
      }) as Effect.Effect<unknown, unknown, never>,
    ),
  )
}
const company = await told(
  Effect.map(
    runSql<{ tenant: string; admin: string }>(sql`
      select t.id as tenant, u.id as admin from tenants t join users u on u.tenant_id = t.id
       where t.slug = ${COMPANY.slug} and u.email = ${accounts.presenters.admin.email}`),
    ({ rows }) => rows[0]!,
  ),
)
await told(
  Effect.andThen(
    runCompany({ tenantId: company.tenant, adminId: company.admin, story }),
    shutOthers(story),
  ),
)
await timeline.rest()
const pool = openPool()
const moved = await rewrite(pool, timeline)
// what was published of each round, as copies of moments the story now has
const published = await runOverDemo(
  url,
  publishStory({ tenantId, lead, now: new Date(startedAt) }) as Effect.Effect<
    number,
    unknown,
    never
  >,
)
console.log(`${published} publications made`)
const signIns = await writeSignIns(pool)
console.log(`${signIns} sign-ins written`)
console.log(
  'Demo sign-in credentials remain in the private environment file; no public account list was generated.',
)
await pool.end()
console.log(
  `done in ${Math.round((Date.now() - realStart) / 1000)}s: ${steps + timeline.windows.length} steps, ${moved} timestamps placed in the story`,
)
