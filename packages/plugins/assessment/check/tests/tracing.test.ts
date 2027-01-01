import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Effect, Layer } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { placesOf } from '@qualy/auth-contract/testkit'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { worker } from '@qualy/plugin-tasks/testkit'
import { run as trace } from '../src/cli/trace.ts'
import { traceOf } from '../src/server/tracing.ts'
import { model, offered, ok, photo, run, world, type World } from './support/world.ts'

// What an operator gets who has to account for the checks of one claim.

/** the command over the institutions of this suite's database */
const command = (typed: Parameters<typeof trace>[0]) =>
  trace(typed).pipe(
    Effect.provide(
      Layer.unwrap(
        Effect.map(
          runSql<{ id: string; slug: string; name: string }>(
            sql`select id, slug, name from tenants`,
          ),
          ({ rows }) => placesOf(rows),
        ),
      ),
    ),
  )

const provider = () =>
  model({
    read: () => ({
      what: '培训合格证明',
      clear: 'all',
      lines: ['100,100,900,140 ```叉车操作培训合格证明```'],
      marks: [],
    }),
    values: () => ({
      about: ['related'],
      person: { written: '罗禾', as: null, lines: ['1-1'], relation: 'same' },
      clues: [],
      fields: [],
    }),
    conditions: () => ({ points: [], notices: [] }),
    answers: () => ({ answers: [] }),
  })

describe.runIf(postgresAvailable)('everything on record of one claim', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  let folder: string
  beforeAll(async () => {
    db = await createTestContext('check-tracing')
    folder = await mkdtemp(path.join(tmpdir(), 'qualy-trace-'))
  })
  afterAll(async () => {
    await db?.dispose()
    await rm(folder, { recursive: true, force: true })
  })

  const looked = (w: World) =>
    Effect.gen(function* () {
      yield* offered
      yield* worker
      yield* w.agree(w.users.luo)
      const { instanceId } = yield* w.file(w.users.luo, [yield* w.upload(w.users.luo, photo())])
      for (let i = 0; i < 300; i++) {
        const said = yield* w.advice(instanceId)
        if (said?.state !== 'working') break
        yield* Effect.sleep(20)
      }
      return instanceId
    })

  it('is one file with what was said, found, asked and answered, and is never written over', async () => {
    const out = path.join(folder, 'claim.md')
    const { trace, entry, again, nothing, wrong } = ok(
      await run(
        db.url,
        provider(),
        Effect.flatMap(world('ck-trace'), (w) =>
          Effect.gen(function* () {
            const instanceId = yield* looked(w)
            const trace = yield* traceOf(instanceId)
            yield* command({ args: [instanceId, '--out', out] })
            return {
              trace: trace!,
              // the claim itself leads to the same looks
              entry: yield* traceOf(trace!.entryId),
              again: yield* Effect.flip(command({ args: [instanceId, '--out', out] })),
              nothing: yield* Effect.flip(
                command({ args: [crypto.randomUUID(), '--out', path.join(folder, 'none.md')] }),
              ),
              wrong: yield* Effect.flip(command({ args: ['--out', out] })),
            }
          }),
        ),
      ),
    )
    expect(trace.settings.map(({ enabled }) => enabled)).toEqual([true])
    expect(trace.answers.map(({ answer }) => answer)).toEqual(['agreed'])
    expect(trace.looks.map(({ state }) => state)).toEqual(['ready'])
    expect(trace.readings.map(({ page }) => page)).toEqual([1])
    const { exchanges } = trace.looks[0]!
    expect(exchanges.map(({ step }) => step)).toContain('values')
    expect(exchanges.every(({ call }) => call?.status === 'succeeded')).toBe(true)
    expect(entry?.looks.map(({ id }) => id)).toEqual(trace.looks.map(({ id }) => id))

    const text = await readFile(out, 'utf8')
    for (const { asked, answered, callId } of exchanges) {
      expect(text).toContain(asked)
      expect(text).toContain(answered)
      expect(text).toContain(callId)
    }
    // whose it is, by the name everybody knows the institution by
    expect(text).toContain('- institution: ck-trace (')
    // whatever the material says ends no block of it
    expect(text).toContain('````json')
    // it holds what somebody filed, and is for its owner alone
    expect((await stat(out)).mode & 0o077).toBe(0)
    expect(String(again)).toContain('EEXIST')
    expect(String(nothing)).toContain('nothing on record')
    expect(wrong).toMatchObject({ exitCode: 2 })
  })
})
