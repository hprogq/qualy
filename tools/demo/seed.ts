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
import { Pool } from 'pg'
import { seed as bootstrap } from '../fixtures/seed.ts'
import { demoUrl, describeTarget, requireEmpty } from './target.ts'
import { runOverDemo, runSeedingHooks } from './runtime.ts'
import { Timeline, rewrite } from './timeline.ts'
import { FORMULAS } from './formulas.ts'
import { SEED, Story, cst, makeRandom, principalOf } from './seed/context.ts'
import { buildWorld } from './seed/world.ts'
import { draftFormula, publishFormula, shareVersion } from './seed/formulas.ts'
import { runTerm } from './seed/term.ts'
import { TERM_PLANS, dayAt } from './seed/term/plan.ts'
import { betweenTerms, handOver, type Away } from './seed/movements.ts'
import type { Student } from './seed/world.ts'
import {
  arrangeSignInPage,
  PERSONA_PASSWORD_REQUIRED,
  openPersonaAccounts,
  personaPassword,
} from './seed/personas.ts'
import { publishStory } from './seed/publications.ts'
import { runSelection } from './seed/selection.ts'
import { episodeHostOf, seedOptionsOf, termsToSeed } from './options.ts'
import { EPISODE_KINDS, episodesOf } from './seed/episodes.ts'
import { STAGING, shutDoors } from './seed/stages.ts'
import { writeSignIns } from './seed/telemetry.ts'
import { privateIdentityOf } from './seed/private-identity.ts'
import { runSecondaryCollege } from './seed/secondary.ts'
import { productRootFor } from '@qualy/assembly'
import { compileMessages } from '@qualy/message-build'
import { installProductMessages } from '@qualy/text/node'
import { manifestPath } from '../lib/manifest.ts'
import { demoAccountsFrom } from './accounts.ts'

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
const startedAt = Date.now()

const pool = new Pool({ connectionString: url })
const timeline = new Timeline(new Pool({ connectionString: url, max: 1 }))
await timeline.begin()

// the tenant, its root and its administrator: the bootstrap every
// deployment starts from, in the summer before the first term
const client = await pool.connect()
let tenantId = ''
let adminId = ''
try {
  await timeline.record(cst('2023-08-18T10:00:00'), async () => {
    await client.query('begin')
    // the school's own name, which the bootstrap keeps once a tenant has one
    await client.query(`insert into tenants (slug, name) values ($1, '大连外国语大学')`, [
      process.env.QUALY_DEFAULT_TENANT || 'default',
    ])
    await bootstrap(client, {
      adminEmail: accounts.presenters.admin.email,
      adminPassword,
    })
    await client.query('commit')
  })
  tenantId = (await client.query<{ id: string }>('select id from tenants')).rows[0]!.id
  adminId = (
    await client.query<{ id: string }>('select id from users where email = $1', [
      accounts.presenters.admin.email,
    ])
  ).rows[0]!.id
} finally {
  client.release()
}

const random = makeRandom(SEED)
const admin = principalOf(tenantId, adminId)
/** whoever runs the college's rounds, once the world has them */
let lead = ''
const story = new Story(timeline, cst('2023-08-18T10:05:00'))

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

const program = Effect.gen(function* () {
  yield* story.step(runSeedingHooks)

  // the school takes the system on in February 2024, ahead of the first
  // assessment it runs in it
  story.set(cst('2024-02-19T09:30:00'))
  const world = yield* buildWorld({ tenantId, admin, story, random, accounts })
  lead = world.staff.manager.id
  console.log(`world: ${world.students.length} students, ${world.classes.size} classes`)
  yield* arrangeSignInPage(world, story)
  // the students a visitor signs in as stay in the cohort from start to end
  const personaStudent = world.cast.student

  // the assessment lead writes the formulas the first term needs
  story.set(cst('2024-02-22T15:00:00'))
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
  story.set(cst('2024-02-26T10:20:00'))
  for (const key of SHARED_FORMULAS) {
    yield* shareVersion(tenantId, functions.get(key)!.functionId, 1, [world.college], author, story)
  }
  // and the system administrator's own: one published and offered to the
  // college, which the lead finds among the formulas shared with them, and
  // one still a draft
  story.set(cst('2024-03-04T16:10:00'))
  const hours = yield* publishFormula(tenantId, 'service-hours', admin, story)
  yield* shareVersion(tenantId, hours.functionId, 1, [world.root], admin, story)
  yield* draftFormula(tenantId, 'language-band', admin, story)
  const schoolAuthor = principalOf(tenantId, world.staff.schoolFormulaAuthor.id)
  const shared = yield* publishFormula(tenantId, 'per-count', schoolAuthor, story)
  yield* shareVersion(tenantId, shared.functionId, 1, [world.root], schoolAuthor, story)

  const away: Away[] = []
  let leaving: Student[] = []
  const history: { batchId: string; term: string; status: 'active' | 'archived' }[] = []
  for (const { plan, index } of terms) {
    const started = Date.now()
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
    const eligible = world.students.filter(
      (student) =>
        student.classKey.startsWith('2023-') &&
        !away.some((one) => one.student.id === student.id) &&
        ![...world.classLeads.values()].flat().includes(student.id) &&
        !world.majorLeads.includes(student.id) &&
        !world.personas.has(student.id),
    )
    const onLeave = [...eligible].sort((a, b) => a.activity - b.activity).slice(0, plan.onLeave)
    const outcome = yield* runTerm({
      world,
      plan,
      episodes: episodesOf(plan.term, episodeHost),
      versions,
      story,
      random,
      onLeave,
      persona: personaStudent,
      active: plan.term === '25-26-2',
    })
    history.push({
      batchId: outcome.batchId,
      term: plan.term,
      status: plan.term === '25-26-2' ? 'active' : 'archived',
    })
    leaving = onLeave
    console.log(
      `${plan.term}: ${outcome.participants.size} participants, ${[...outcome.counts.entries()]
        .map(([label, n]) => `${label} ${n}`)
        .join(', ')} (${Math.round((Date.now() - started) / 1000)}s)`,
    )
  }

  // the demonstration accounts open, a few weeks before the selection
  story.set(new Date(startedAt - 27 * 86_400_000))
  const personas = yield* openPersonaAccounts(world, story, accountsPassword, accounts)

  yield* runSecondaryCollege(world, story)

  const selection = yield* runSelection({
    world,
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
})

await runOverDemo(url, program as Effect.Effect<void, unknown, never>)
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
  `done in ${Math.round((Date.now() - startedAt) / 1000)}s: ${timeline.windows.length} steps, ${moved} timestamps placed in the story`,
)
