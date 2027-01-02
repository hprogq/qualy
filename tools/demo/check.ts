// A look at what the seeded demo database scores, through the product's own
// scorer: per batch, the spread of totals and of each section over a sample
// of participants, so a run can be judged against the real cohort's (whose
// medians sat around 71 to 75). Then what the two students a visitor signs
// in as have in every batch, and what each demonstration account opens onto
// (situations.ts): the run fails when any of it came out empty.
//
//   QUALY_DEMO_DATABASE_URL=… node tools/demo/check.ts [sample=80] [--stage=…] [--migration-state=before]
//
// The two flags are demo:seed's own: a run seeded with the selection still
// in its filing phase, or with the route change left for the demonstration,
// is checked without the situations those leave out.

import { Effect } from 'effect'
import { sql } from 'kysely'
import { Assessment } from '@qualy/plugin-assessment/testkit'
import { runSql } from '@qualy/plugin-database/testkit'
import { demoUrl, openPool } from './target.ts'
import { runOverDemo, runSeedingHooks } from './runtime.ts'
import { positionalOf, seedOptionsOf } from './options.ts'
import { principalOf } from './seed/context.ts'
import {
  judgeSituations,
  judgeStandings,
  personaSituations,
  personaStandings,
} from './situations.ts'
import { TERM_PLANS } from './seed/term/plan.ts'
import { checkFeatures } from './features.ts'
import { checkDemoCoverage } from './coverage.ts'
import { productRootFor } from '@qualy/assembly'
import { compileMessages } from '@qualy/message-build'
import { installProductMessages } from '@qualy/text/node'
import { manifestPath } from '../lib/manifest.ts'
import { demoAccountsFrom } from './accounts.ts'

const accounts = demoAccountsFrom(process.env)
const url = demoUrl()
const argv = process.argv.slice(2)
const options = seedOptionsOf(argv)
const sample = Number(positionalOf(argv)[0] ?? 80)

const quantile = (sorted: readonly number[], q: number) =>
  sorted.length === 0 ? NaN : sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!

await compileMessages({ manifestPath: manifestPath() })
await installProductMessages(productRootFor(manifestPath()))
await runOverDemo(
  url,
  Effect.gen(function* () {
    yield* runSeedingHooks
    const assessment = yield* Assessment
    const lead = (
      (yield* runSql(sql`
        select u.id, u.tenant_id from users u
        where u.email = ${accounts.presenters.admin.email}`)) as {
        rows: { id: string; tenant_id: string }[]
      }
    ).rows[0]
    if (lead === undefined) {
      return yield* Effect.die(
        new Error('The baseline has no administrator at QUALY_DEMO_EMAIL_DOMAIN'),
      )
    }
    const as = principalOf(lead.tenant_id, lead.id)
    const batches = (
      (yield* runSql(
        sql`select id, name, status from assessment_batches where tenant_id = ${lead.tenant_id} order by created_at`,
      )) as {
        rows: { id: string; name: string; status: string }[]
      }
    ).rows
    for (const batch of batches) {
      const people = (
        (yield* runSql(sql`
          select id from batch_participants where batch_id = ${batch.id} and status = 'active'
          order by id`)) as { rows: { id: string }[] }
      ).rows
      const step = Math.max(1, Math.floor(people.length / sample))
      const totals: number[] = []
      const sections = new Map<string, number[]>()
      for (let i = 0; i < people.length; i += step) {
        const result = yield* assessment.getParticipantResult(
          lead.tenant_id,
          batch.id,
          people[i]!.id,
          as,
        )
        totals.push(Number(result.total))
        for (const group of result.groups.filter((one) => one.depth === 1)) {
          const list = sections.get(group.name) ?? []
          list.push(Number(group.final))
          sections.set(group.name, list)
        }
      }
      totals.sort((a, b) => a - b)
      const spread = (values: number[]) => {
        const sorted = [...values].sort((a, b) => a - b)
        return `p10 ${quantile(sorted, 0.1).toFixed(2)} · median ${quantile(sorted, 0.5).toFixed(2)} · p90 ${quantile(sorted, 0.9).toFixed(2)}`
      }
      console.log(
        `${batch.name} [${batch.status}] ${people.length} people, sampled ${totals.length}`,
      )
      console.log(`  total     ${spread(totals)}`)
      for (const [name, values] of sections) console.log(`  ${name.padEnd(8)} ${spread(values)}`)
    }

    // What those scores rest on, counted over every claim rather than
    // sampled: a claim standing on a concluded round says what that round
    // concluded, it stands on the newest of its determinations, and no
    // round is open over a claim that does not point at it. A baseline that
    // breaks any of these shows a visitor an appeal upheld on a claim that
    // never moved.
    const broken = (
      (yield* runSql(sql`
        select
          (select count(*)::int from entries e
            join review_instances ri
              on ri.tenant_id = e.tenant_id and ri.id = e.current_review_instance_id
            where ri.state = 'completed'
              and e.status <> 'voided'
              and ((ri.outcome = 'approved' and e.status <> 'approved')
                or (ri.outcome = 'rejected' and e.status not in ('rejected', 'draft'))))
            as verdicts,
          (select count(*)::int from entries e
            where exists (
              select 1 from entry_recognitions r
              where r.tenant_id = e.tenant_id and r.supersedes_id = e.current_recognition_id))
            as determinations,
          (select count(*)::int from review_instances ri
            join entries e on e.tenant_id = ri.tenant_id and e.id = ri.entry_id
            where ri.state in ('active', 'blocked', 'awaiting_supplement')
              and e.current_review_instance_id is distinct from ri.id)
            as orphans,
          -- an ask is for a file, so a visitor who opens its answer sees
          -- what the answer talks about
          (select count(*)::int from review_supplement_requests r
            where not exists (
              select 1 from jsonb_array_elements(r.requirements) asked
               where asked->>'kind' = 'file'))
            as textonly,
          (select count(*)::int from review_supplement_requests r
            join review_supplement_responses rr
              on rr.tenant_id = r.tenant_id and rr.request_id = r.id
            where not exists (
              select 1 from review_supplement_attachments ra
               where ra.tenant_id = rr.tenant_id and ra.response_id = rr.id))
            as bare,
          -- and what comes back is not, byte for byte, a picture the claim
          -- was already filed with
          (select count(*)::int from review_supplement_requests r
            join review_instances ri on ri.tenant_id = r.tenant_id and ri.id = r.review_instance_id
            join entry_revisions er on er.tenant_id = ri.tenant_id and er.id = ri.revision_id
            join review_supplement_responses rr
              on rr.tenant_id = r.tenant_id and rr.request_id = r.id
            join review_supplement_attachments ra
              on ra.tenant_id = rr.tenant_id and ra.response_id = rr.id
            join storage_attachments answer
              on answer.tenant_id = ra.tenant_id and answer.id = ra.attachment_id
            where exists (
              select 1 from jsonb_array_elements_text(coalesce(er.payload->'proof', '[]'::jsonb)) filed(id)
                join storage_attachments original
                  on original.tenant_id = er.tenant_id and original.id = filed.id::uuid
               where original.integrity_value = answer.integrity_value))
            as repeated,
          -- and staff decide in the day, between 08:00 and 23:00 Beijing time
          -- (seed/context.ts, awake)
          (select count(*)::int from review_events re
            where re.kind in ('approved', 'rejected', 'escalated', 'opinion-approved',
                              'opinion-rejected', 'supplement-requested', 'reopened',
                              'returned-for-revision', 'rerouted')
              and extract(hour from re.created_at at time zone 'Asia/Shanghai') not between 8 and 22)
          + (select count(*)::int from review_votes v
              where extract(hour from v.created_at at time zone 'Asia/Shanghai') not between 8 and 22)
          + (select count(*)::int from entry_events ee
              where ee.kind in ('recognition-corrected', 'approval-revoked', 'rejection-overturned',
                                'revision-required', 'voided-by-staff')
                and extract(hour from ee.created_at at time zone 'Asia/Shanghai') not between 8 and 22)
            as night`)) as {
        rows: {
          verdicts: number
          determinations: number
          orphans: number
          textonly: number
          bare: number
          repeated: number
          night: number
        }[]
      }
    ).rows[0]!
    console.log(
      `claims off their verdict ${broken.verdicts} · behind their determination ${broken.determinations} · open rounds nobody stands on ${broken.orphans}`,
    )
    console.log(
      `asks for no file ${broken.textonly} · answers without the file ${broken.bare} · answers repeating the filed picture ${broken.repeated}`,
    )
    console.log(`staff decisions between 23:00 and 08:00 ${broken.night}`)
    // and nobody on a roster opens onto an empty result: every student has
    // what the college imports, and the selection's roster is the students
    // who applied
    const empty = (
      (yield* runSql(sql`
        select count(*)::int as n from batch_participants p
          join assessment_batches b on b.tenant_id = p.tenant_id and b.id = p.batch_id
         where p.status = 'active' and b.status <> 'draft' and b.tenant_id = ${lead.tenant_id}
           and not exists (
             select 1 from entries e
              where e.tenant_id = p.tenant_id and e.participant_id = p.id
                and e.status not in ('draft', 'voided'))`)) as { rows: { n: number }[] }
    ).rows[0]!.n
    console.log(`people on a roster with nothing on their result ${empty}`)
    if (
      broken.verdicts +
        broken.determinations +
        broken.orphans +
        broken.textonly +
        broken.bare +
        broken.repeated +
        broken.night +
        empty >
      0
    ) {
      process.exitCode = 1
    }

    // the two students a visitor signs in as, batch by batch
    const { batches: named, standings } = yield* personaStandings(accounts)
    console.log('\nthe demonstration students, batch by batch (claims of their own, total):')
    for (const name of named) {
      const cells = standings
        .filter((one) => one.batch === name)
        .map((one) => `${one.account} ${one.claims}, ${one.total ?? '-'}`)
      console.log(`  ${name}: ${cells.join('; ')}`)
    }
    const problems = judgeStandings(named, standings)
    if (problems.length > 0) {
      console.log(`\nthe demonstration students:\n  ${problems.join('\n  ')}`)
      process.exitCode = 1
    }

    // what each demonstration account opens onto; a run stopped short of
    // the last term (QUALY_DEMO_TERMS) is not asked for what only it writes
    const lastTerm = batches.some((batch) => batch.name === TERM_PLANS.at(-1)!.name)
    const situations = yield* personaSituations(accounts)
    const { missing, notExpected } = judgeSituations(situations, { ...options, lastTerm })
    console.log(
      `\nwhat the demonstration accounts open onto (selection at ${options.stage}${options.migrationBefore ? ', route change left for the demonstration' : ''}):`,
    )
    for (const one of situations) {
      const note = notExpected.includes(one) ? '  (not seeded by this run)' : ''
      console.log(
        `  ${one.account.padEnd(10)} ${String(one.count).padStart(4)}  ${one.label}${note}`,
      )
    }
    if (missing.length > 0) {
      console.log(
        `\nmissing:\n  ${missing.map((one) => `${one.account}: ${one.label}`).join('\n  ')}`,
      )
      process.exitCode = 1
    }
    console.log('\neverything there is an example of:')
    const pool = openPool(url)
    const nothing = yield* Effect.promise(() =>
      checkFeatures(
        pool,
        {
          admin: accounts.presenters.admin.email,
          retired: accounts.retired.email,
          student: accounts.presenters.student.email,
          'class-lead': accounts.presenters.classLead.email,
          counsellor: accounts.presenters.counsellor.email,
          lead: accounts.presenters.lead.email,
        },
        false,
      ),
    )
    yield* Effect.promise(() => pool.end())
    if (nothing.length > 0) {
      console.log(
        `\nnothing to show for:\n  ${nothing.map(({ who, what }) => `${who}: ${what}`).join('\n  ')}`,
      )
      process.exitCode = 1
    }
    console.log('\naccount and active-batch coverage:')
    if ((yield* checkDemoCoverage(accounts)).length > 0) process.exitCode = 1
  }) as Effect.Effect<void, unknown, never>,
)
