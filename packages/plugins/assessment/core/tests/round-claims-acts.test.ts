import { sql } from 'kysely'
import { Effect } from 'effect'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { openWorkbook, readTable } from '@qualy/spreadsheet'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { appointStaff, collegeOf } from './support/correction.ts'
import { rewritableHistory } from './support/history.ts'
import { filledRound } from './support/round-claims.ts'
import { errorOf, ok, run, THREE_DAYS } from './support/round.ts'

// The same act on several claims at once, and a list of them taken away as a
// workbook.

describe.runIf(postgresAvailable)('several claims at once', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-round-several')
    await rewritableHistory(db)
  })
  afterAll(async () => {
    await db?.dispose()
  })

  it('hands back each claim that may be, and says why the others were not', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, assessment, claims } = yield* filledRound('several-return')
          const ids = [claims.waiting, claims.refused, claims.moved].map(({ entryId }) => entryId)
          const send = (over: object = {}, who = f.admin) =>
            assessment.returnClaims(
              f.t,
              g.batch.id,
              { entryIds: ids, reason: 'the form changed', within: THREE_DAYS, ...over },
              f.principal(who),
            )
          const late = yield* Effect.exit(send({ within: { kind: 'days', days: 90 } }))
          const stranger = yield* Effect.exit(send({}, f.reviewer))
          const done = yield* send({
            entryIds: [...ids, ids[0]!, '01a0b900-0000-7000-8000-00000000dead'],
          })
          const { items } = yield* assessment.listClaims(
            f.t,
            g.batch.id,
            {},
            'en-US',
            f.principal(f.admin),
          )
          return { claims, late, stranger, done, items }
        }),
      ),
    )
    const { claims } = result
    // what is wrong with the choice is wrong for all of them, and none is touched
    expect(errorOf<{ _tag: string }>(result.late)?._tag).toBe('ASSESSMENT_ENTRY_PAYLOAD_INVALID')
    expect(errorOf<{ _tag: string }>(result.stranger)?._tag).toBe('ACCESS_DENIED')
    expect(result.done).toEqual([
      { entryId: claims.waiting.entryId, refused: null },
      { entryId: claims.refused.entryId, refused: 'entry-not-returnable' },
      { entryId: claims.moved.entryId, refused: null },
      { entryId: '01a0b900-0000-7000-8000-00000000dead', refused: 'entry-not-found' },
    ])
    const of = (entryId: string) => result.items.find((line) => line.entryId === entryId)!
    expect(of(claims.waiting.entryId)).toMatchObject({
      state: 'owner',
      wants: 'revision',
      reason: 'the form changed',
      dueAt: expect.any(Number) as number,
    })
    // sent back, it counts for nothing until it is passed again
    expect(of(claims.moved.entryId)).toMatchObject({ state: 'owner', worth: null })
  })

  it('has the decided ones looked at again, by whoever holds that power', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, assessment, claims } = yield* filledRound('several-reopen')
          const inspector = yield* appointStaff(f, g.batch.id, {
            name: 'Inspector',
            at: yield* collegeOf(f),
            codes: ['assessment.review.reopen', 'assessment.entry.read-all'],
          })
          const as = f.principal(inspector.who)
          const input = {
            entryIds: [claims.moved, claims.refused, claims.waiting].map(({ entryId }) => entryId),
            reason: 'two of these disagree',
          }
          const before = yield* assessment.listClaims(f.t, g.batch.id, {}, 'en-US', as)
          const reader = yield* Effect.exit(
            assessment.reopenClaims(f.t, g.batch.id, input, f.principal(f.reviewer)),
          )
          const done = yield* assessment.reopenClaims(f.t, g.batch.id, input, as)
          const after = yield* assessment.listClaims(f.t, g.batch.id, {}, 'en-US', as)
          return { claims, before, reader, done, after }
        }),
      ),
    )
    const { claims } = result
    const line = (page: typeof result.before, entryId: string) =>
      page.items.find((one) => one.entryId === entryId)!
    expect(line(result.before, claims.moved.entryId).corrections.reopen.state).toBe('available')
    expect(line(result.before, claims.waiting.entryId).corrections.reopen.state).toBe('hidden')
    expect(errorOf<{ _tag: string }>(result.reader)?._tag).toBe('ACCESS_DENIED')
    expect(result.done).toEqual([
      { entryId: claims.moved.entryId, refused: null },
      { entryId: claims.refused.entryId, refused: null },
      { entryId: claims.waiting.entryId, refused: 'review-already-open' },
    ])
    // it is out for review again, and keeps what it counts for until that is done
    const again = line(result.after, claims.moved.entryId)
    expect(again).toMatchObject({ state: 'review', step: { label: 'Second look' } })
    expect(again.worth).not.toBeNull()
    // there is no conclusion to look at until this one is reached
    expect(again.corrections.reopen.state).toBe('hidden')
  })

  it('writes a list as a workbook, and that it was taken', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, assessment, claims } = yield* filledRound('several-export')
          const make = (request: object, who = f.admin) =>
            assessment.exportClaims(
              f.t,
              g.batch.id,
              { of: 'claims', course: false, sheets: 'one', ...request },
              'en-US',
              f.principal(who),
            )
          const files = {
            whole: yield* make({ course: true }),
            shown: yield* make({ itemId: g.item.id, columns: 'field:name,field:claimed-level' }),
            units: yield* make({ sheets: 'each' }),
            some: yield* make({ ids: [claims.moved.entryId], columns: 'field:name' }),
            none: yield* make({ itemId: g.item.id, search: 'nobody filed this' }),
            acts: yield* make({ of: 'acts', filter: '{"verdict":["pass"]}' }),
            doers: yield* make({ of: 'acts', sheets: 'each' }),
          }
          const stranger = yield* Effect.exit(make({}, f.s1))
          const trail = yield* runSql<{ code: string; details: unknown }>(
            sql`select action_code as code, details from audit_events
                 where tenant_id = ${f.t} and action_code = 'assessment.claims.export'
                 order by id`,
          )
          return { files, stranger, trail: trail.rows }
        }),
      ),
    )
    const read = async (bytes: Uint8Array) => {
      const book = await openWorkbook(bytes)
      return new Map(
        book.worksheets.map((sheet) => {
          const table = readTable(book, sheet.name, { headerRow: 1 })
          return [
            sheet.name,
            {
              headers: table.headers.map(({ text }) => text),
              rows: table.rows.map(({ cells }) =>
                table.headers.map(({ column }) => cells[column] ?? ''),
              ),
            },
          ] as const
        }),
      )
    }
    const whole = await read(result.files.whole)
    // every field of the one question there is, what was filed beside what was determined
    expect([...whole.keys()]).toEqual(['Contests', 'Review steps'])
    const contests = whole.get('Contests')!
    expect(contests.headers.slice(0, 9)).toEqual([
      'Name',
      'Student or staff ID',
      'Unit',
      'Contest',
      'Level',
      'Level (as submitted)',
      'Held on',
      'Proof',
      'ordinal',
    ])
    expect(contests.rows).toHaveLength(6)
    const moved = contests.rows.find((row) => row[4] !== row[5])!
    expect(moved.slice(0, 7)).toEqual([
      'Zhang San',
      '2301',
      'Class A1',
      'Alpha cup',
      'Provincial',
      'National',
      '2026-04-01',
    ])
    const steps = whole.get('Review steps')!
    expect(steps.rows).toHaveLength(4)
    // in the words of the determination itself, which names it by the rule
    expect(steps.rows.find((row) => row[0] === 'Zhang San' && row.includes('Approved'))).toContain(
      'level national → provincial',
    )

    const shown = (await read(result.files.shown)).get('Contests')!
    expect(shown.headers).toEqual([
      'Name',
      'Student or staff ID',
      'Unit',
      'Contest',
      'Level',
      'Changes',
      'Submitted',
      'Score',
      'Status',
      'Current step',
      'Concluded',
      'Reason',
    ])
    expect(shown.rows.map((row) => row[5]).filter((said) => said !== '')).toEqual([
      'Level National → Provincial',
    ])

    const units = await read(result.files.units)
    expect([...units].map(([name, { rows }]) => [name, rows.length])).toEqual([
      ['Class A1', 5],
      ['Class B1', 1],
    ])
    expect(units.get('Class B1')!.rows[0]!.slice(3, 5)).toEqual([
      'Contests',
      'Contest: Alpha cup; Level: Provincial; Held on: 2026-06-02',
    ])

    const some = (await read(result.files.some)).get('Claims')!
    expect(some.headers.slice(3, 5)).toEqual(['Question', 'Claim'])
    expect(some.rows.map((row) => row[4])).toEqual(['Alpha cup, National, 2026-04-01'])
    expect(
      [...(await read(result.files.none))].map(([name, { rows }]) => [name, rows.length]),
    ).toEqual([['Claims', 0]])
    const acts = (await read(result.files.acts)).get('Review record')!
    expect(acts.headers.slice(0, 2)).toEqual(['Reviewer', 'Name'])
    expect(acts.rows).toHaveLength(2)
    expect([...(await read(result.files.doers)).keys()]).toEqual(['Reviewer'])

    expect(errorOf<{ _tag: string }>(result.stranger)?._tag).toBe('ACCESS_DENIED')
    // each file is in the trail, and one refused is not
    expect(result.trail).toHaveLength(7)
    expect(result.trail[0]!.details).toEqual({ of: 'claims', rows: 6, course: true })
    expect(result.trail.at(-1)!.details).toEqual({ of: 'acts', rows: 4, course: false })
  })
})
