import { randomUUID } from 'node:crypto'
import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { compilePlain } from '../src/testkit/plain.ts'
import { parameterIssues } from '../src/language/index.ts'
import { programSha256 } from '../src/server/programs.ts'
import { FormulaRuntimeStore } from '../src/server/runtime-store.ts'
import { normalizeInputSchema } from '@qualy/value-schema'
import { IDENTITY, ok, PARAMETERS, publishedFormula, run } from './support/library.ts'
import { one, seedFormulaFixture } from './support/stack.ts'

// The runtime half held to its charter: resolution by exact identity, row
// integrity proven on every read, and nothing about the function's or its
// author's CURRENT state consulted - a batch replays a version long after
// its author archived the function, left, or stopped writing formulas. The
// signature itself is half the proof: resolve takes a tenant and a version
// UUID, no principal, and this file never touches the library's managed path
// after publication.

describe.runIf(postgresAvailable)('the formula runtime store', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('formula-runtime-store')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  /** a published version, and what the store says to each reading of it */
  const world = Effect.fnUntraced(function* (slug: string) {
    const f = yield* seedFormulaFixture(slug)
    const store = yield* FormulaRuntimeStore
    const published = yield* publishedFormula(f.principal(f.authorA), '认定分值')
    const resolve = (which = { tenantId: f.t, versionId: published.versionId }) =>
      store.resolve(which)
    /** what is refused once the row was changed like this; it is put back afterwards */
    const refusedWith = (column: string, changed: ReturnType<typeof sql>) =>
      Effect.gen(function* () {
        const at = sql.raw(column)
        const kept = one<{ was: unknown }>(
          yield* runSql(sql`
            select ${at} as was from assessment_formula_versions where id = ${published.versionId}`),
        ).was
        const put = (value: ReturnType<typeof sql>) =>
          runSql(sql`
            update assessment_formula_versions set ${at} = ${value}
             where id = ${published.versionId}`)
        yield* put(changed)
        const refused = yield* Effect.flip(resolve())
        yield* put(
          sql`${typeof kept === 'object' && !Buffer.isBuffer(kept) ? JSON.stringify(kept) : kept}`,
        )
        yield* resolve()
        return refused
      })
    return { f, ...published, resolve, refusedWith }
  })

  it('resolves what publication froze, whatever became of the people around it', async () => {
    const { versionId, resolved, later } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, functionId, versionId, resolve } = yield* world('rts-main')
          const resolved = yield* resolve()
          // archived, its author gone with everything they were allowed to
          yield* runSql(sql`
            update assessment_formula_functions set archived_at = now() where id = ${functionId}`)
          yield* f.revokeAuthoring(f.authorA)
          yield* runSql(sql`delete from users where id = ${f.authorA}`)
          return { versionId, resolved, later: yield* resolve() }
        }),
      ),
    )
    const parameters = normalizeInputSchema(PARAMETERS)
    expect(parameterIssues(PARAMETERS)).toEqual([])
    const { program } = compilePlain({ source: IDENTITY.source, parameters })
    expect(resolved).toMatchObject({
      versionId,
      programSha256: programSha256(program!),
      parameters: PARAMETERS,
    })
    expect(Buffer.from(resolved.program).equals(program!)).toBe(true)
    expect(later).toEqual(resolved)
  })

  it('reads a version of another tenant as one that never was', async () => {
    const refusals = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, versionId, resolve } = yield* world('rts-absent')
          const other = yield* seedFormulaFixture('rts-other')
          return [
            yield* Effect.flip(resolve({ tenantId: other.t, versionId })),
            yield* Effect.flip(resolve({ tenantId: f.t, versionId: randomUUID() })),
          ].map(({ _tag }) => _tag)
        }),
      ),
    )
    expect(new Set(refusals)).toEqual(new Set(['ASSESSMENT_FORMULA_RUNTIME_MISSING']))
  })

  it('refuses a row that no longer says what it said when it was published', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { refusedWith } = yield* world('rts-tampered')
          return {
            program: yield* refusedWith('program', sql`program || '\\x00'::bytea`),
            // a bound let out inside the stored parameters
            parameters: yield* refusedWith(
              'parameters',
              sql`jsonb_set(parameters, '{properties,value,x-qualy-maximum}', '"99"')`,
            ),
            // and one that is no parameter at all any more
            unreadable: yield* refusedWith('parameters', sql`'{"properties":7}'::jsonb`),
            // a program told its values in a way this build does not know
            unsupported: yield* refusedWith('program_interface', sql`999`),
          }
        }),
      ),
    )
    const tampered = 'ASSESSMENT_FORMULA_RUNTIME_TAMPERED'
    expect(outcome).toMatchObject({
      program: { _tag: tampered, field: 'program' },
      parameters: { _tag: tampered, field: 'parameters' },
      unreadable: { _tag: tampered, field: 'parameters' },
      unsupported: { _tag: 'ASSESSMENT_FORMULA_RUNTIME_UNSUPPORTED', programInterface: 999 },
    })
  })
})
