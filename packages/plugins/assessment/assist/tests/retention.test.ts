import { randomUUID } from 'node:crypto'
import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Orm } from '@qualy/plugin-database/server'
import {
  createTestContext,
  databaseFor,
  postgresAvailable,
  runSql,
} from '@qualy/plugin-database/testkit'
import { entities } from '../src/db/entities.ts'
import { sweep } from '../src/server/retention.ts'

// What an institution may still have from the time before the assistant, and
// when it goes: the rules somebody pasted and the drafts nobody took after
// thirty days, the trace from a question to its draft never.

const ITEMS = 'assessment-assist.item-proposal'
const FORMULAS = 'assessment-assist.formula-candidate'

const one = <T>(result: { readonly rows: readonly T[] }): T => result.rows[0]!

/** a run as the old pipeline left it, with everything it kept beside it */
const left = (
  what: 'items' | 'formula',
  run: {
    readonly status?: string
    /** days ago */
    readonly created?: number
    readonly finished?: number | null
    readonly expires?: number | null
    /** an input that an earlier visit already took */
    readonly input?: boolean
    readonly adopted?: boolean
  } = {},
) =>
  Effect.gen(function* () {
    const tenant = randomUUID()
    const { created = 40, finished = 40, expires = finished === null ? null : finished - 30 } = run
    const ago = (days: number | null) =>
      days === null ? sql`null` : sql`now() - make_interval(secs => ${days * 86_400})`
    const items = what === 'items'
    const id = one(
      yield* runSql<{ id: string }>(sql`
        insert into assist_runs
          (tenant_id, batch_id, function_id, base_draft_revision, purpose, prompt_version, status,
           llm_generation, created_by_user_id, created_at, finished_at, expires_at)
        values (${tenant}, ${items ? randomUUID() : null}, ${items ? null : randomUUID()},
          ${items ? null : 1}, ${items ? ITEMS : FORMULAS}, 'test-1', ${run.status ?? 'succeeded'},
          1, ${randomUUID()}, ${ago(created)}, ${ago(finished)}, ${ago(expires)})
        returning id`),
    ).id
    yield* runSql(sql`
      insert into assist_run_steps (tenant_id, run_id, seq, code, at)
      values (${tenant}, ${id}, 1, 'accepted', now())`)
    if (run.input !== false)
      yield* runSql(sql`
        insert into assist_inputs (run_id, tenant_id, kind, text, digest, size)
        values (${id}, ${tenant}, ${items ? 'text' : 'formula'}, 'the rules', ${'0'.repeat(64)}, 9)`)
    if (!items) {
      yield* runSql(sql`
        insert into assist_formula_rounds
          (tenant_id, run_id, generation, source, answer, verdict, created_at)
        values (${tenant}, ${id}, 1, 'source', '{}'::jsonb, '{}'::jsonb, now())`)
      return { id, candidates: [] }
    }
    const candidate = (position: number) =>
      Effect.gen(function* () {
        const { id: candidateId } = one(
          yield* runSql<{ id: string }>(sql`
            insert into assist_candidates (tenant_id, batch_id, run_id, position, created_at)
            values (${tenant}, ${randomUUID()}, ${id}, ${position}, now()) returning id`),
        )
        yield* runSql(sql`
          insert into assist_candidate_revisions
            (tenant_id, candidate_id, revision, proposal, author, created_at)
          values (${tenant}, ${candidateId}, 1, '{}'::jsonb, 'model', now())`)
        return candidateId
      })
    const candidates = [yield* candidate(0), yield* candidate(1)]
    if (run.adopted)
      yield* runSql(sql`
        insert into assist_adoptions
          (tenant_id, candidate_id, revision, idempotency_key, item_id, adopted_by_user_id, adopted_at)
        values (${tenant}, ${candidates[0]}, 1, ${randomUUID()}, ${randomUUID()}, ${randomUUID()}, now())`)
    return { id, candidates }
  })

/** how much is left beside a run, and the run's own state */
const kept = ({ id, candidates }: { id: string; candidates: readonly string[] }) =>
  Effect.gen(function* () {
    const beside = (table: string) =>
      Effect.map(
        runSql<{ n: number }>(
          sql`select count(*)::int as n from ${sql.table(table)} where run_id = ${id}`,
        ),
        (result) => one(result).n,
      )
    const { rows } = yield* runSql<{ status: string; error_code: string | null; due: number }>(sql`
      select status, error_code,
        round(extract(epoch from expires_at - now()) / 86400)::int as due
      from assist_runs where id = ${id}`)
    const of = (table: string) =>
      Effect.map(
        runSql<{ candidate_id: string }>(
          sql`select candidate_id from ${sql.table(table)}
              where candidate_id = any(${candidates}::uuid[]) order by candidate_id`,
        ),
        (result) => result.rows.map((row) => row.candidate_id),
      )
    return {
      run: rows[0] ?? null,
      inputs: yield* beside('assist_inputs'),
      steps: yield* beside('assist_run_steps'),
      rounds: yield* beside('assist_formula_rounds'),
      candidates: yield* beside('assist_candidates'),
      revisions: yield* of('assist_candidate_revisions'),
      adoptions: yield* of('assist_adoptions'),
    }
  })

const GONE = {
  run: null,
  inputs: 0,
  steps: 0,
  rounds: 0,
  candidates: 0,
  revisions: [],
  adoptions: [],
}

describe.runIf(postgresAvailable)('what is left of the old generation pipeline', () => {
  let context: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    context = await createTestContext('assist-retention')
  })
  afterAll(() => context?.dispose())

  const run = <A, E>(effect: Effect.Effect<A, E, Orm>) =>
    Effect.runPromise(Effect.provide(effect, databaseFor(context.url, { entities: [...entities] })))

  it('goes thirty days after its run ended, whole, and nothing before that', () =>
    run(
      Effect.gen(function* () {
        const drafts = yield* left('items')
        const formula = yield* left('formula')
        const recent = yield* left('items', { created: 10, finished: 10 })
        yield* sweep()
        expect(yield* kept(drafts)).toEqual(GONE)
        expect(yield* kept(formula)).toEqual(GONE)
        expect(yield* kept(recent)).toEqual({
          run: { status: 'succeeded', error_code: null, due: 20 },
          inputs: 1,
          steps: 1,
          rounds: 0,
          candidates: 2,
          revisions: [...recent.candidates].sort(),
          adoptions: [],
        })
      }),
    ))

  it('keeps what a question came from, and only that', () =>
    run(
      Effect.gen(function* () {
        const source = yield* left('items', { adopted: true })
        const [taken] = source.candidates
        const trace = {
          run: { status: 'succeeded', error_code: null, due: null },
          inputs: 0,
          steps: 0,
          rounds: 0,
          candidates: 1,
          revisions: [taken],
          adoptions: [taken],
        }
        yield* sweep()
        expect(yield* kept(source)).toEqual(trace)
        // and is not taken for a run that ended without an expiry the next time
        expect(yield* sweep()).toBe(0)
        expect(yield* kept(source)).toEqual(trace)
      }),
    ))

  it('ends what was still waiting, counted from when it was asked for', () =>
    run(
      Effect.gen(function* () {
        const waiting = yield* left('items', { status: 'queued', created: 5, finished: null })
        const stuck = yield* left('formula', { status: 'running', created: 31, finished: null })
        yield* sweep()
        expect((yield* kept(waiting)).run).toEqual({
          status: 'cancelled',
          error_code: 'feature-retired',
          due: 25,
        })
        expect(yield* kept(stuck)).toEqual(GONE)
      }),
    ))

  it('gives an expiry to runs that ended without one', () =>
    run(
      Effect.gen(function* () {
        const abandoned = yield* left('items', { status: 'failed', finished: 12, expires: null })
        // one an earlier flow had saved a formula from: visited once, kept since
        const formula = yield* left('formula', { finished: 40, expires: null, input: false })
        yield* sweep()
        expect((yield* kept(abandoned)).run).toMatchObject({ status: 'failed', due: 18 })
        expect(yield* kept(formula)).toEqual(GONE)
      }),
    ))

  it('takes more than fit into one batch in one go', () =>
    run(
      Effect.gen(function* () {
        yield* runSql(sql`
          insert into assist_runs
            (tenant_id, batch_id, purpose, prompt_version, status, llm_generation,
             created_by_user_id, created_at, finished_at, expires_at)
          select ${randomUUID()}, gen_random_uuid(), ${ITEMS}, 'test-many', 'succeeded', 1,
            gen_random_uuid(), now(), now(), now() - interval '1 day'
          from generate_series(1, 250)`)
        expect(yield* sweep()).toBe(250)
        expect(yield* sweep()).toBe(0)
      }),
    ))
})
