import { sql } from 'kysely'
import { Effect } from 'effect'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { openWorkbook, readTable } from '@qualy/spreadsheet'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { RosterExportRequest } from '../src/roster/exporting.ts'
import { appointStaff } from './support/correction.ts'
import { rewritableHistory } from './support/history.ts'
import { filledRound } from './support/round-claims.ts'
import { errorOf, ok, one, run } from './support/round.ts'

// The roster as a file: whom it holds and with what beside each name, on one
// sheet or on one for each unit, or as a file for each.

const read = async (bytes: Uint8Array) => {
  const book = await openWorkbook(bytes)
  return new Map(
    book.worksheets.map((sheet) => {
      const table = readTable(book, sheet.name, { headerRow: 1 })
      return [
        sheet.name,
        table.rows.map(({ cells }) =>
          Object.fromEntries(table.headers.map(({ text, column }) => [text, cells[column] ?? ''])),
        ),
      ] as const
    }),
  )
}

/** the names of the files in an archive that holds them as they are */
const filesIn = (archive: Uint8Array): readonly string[] => {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength)
  const end = archive.byteLength - 22
  let at = view.getUint32(end + 16, true)
  return Array.from({ length: view.getUint16(end + 10, true) }, () => {
    const named = view.getUint16(at + 28, true)
    const name = new TextDecoder().decode(archive.subarray(at + 46, at + 46 + named))
    at += 46 + named
    return name
  })
}

describe.runIf(postgresAvailable)('a roster taken out as a file', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    db = await createTestContext('assessment-roster-export')
    await rewritableHistory(db)
  })
  afterAll(async () => {
    await db?.dispose()
  })

  it('holds the people chosen with as much beside each name as was asked for', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, assessment } = yield* filledRound('roster-export')
          const make = (request: Partial<RosterExportRequest>, who = f.admin) =>
            assessment.exportRoster(
              f.t,
              g.batch.id,
              {
                whom: { matching: {} },
                points: false,
                items: false,
                claims: false,
                split: 'one',
                order: 'unit',
                ...request,
              },
              'en-US',
              f.principal(who),
            )
          const collegeA = one<{ id: string }>(
            yield* runSql(
              sql`select id from org_nodes where tenant_id = ${f.t} and name = 'College A'`,
            ),
          ).id
          const files = {
            whole: yield* make({ points: true, items: true, claims: true, order: 'total' }),
            units: yield* make({ split: 'unit' }),
            above: yield* make({ split: 'above' }),
            files: yield* make({ split: 'files' }),
            college: yield* make({ whom: { unitIds: [collegeA] } }),
            found: yield* make({
              whom: { matching: { filter: '{"state":["owner","review"]}' }, except: [g.p2] },
            }),
            none: yield* make({ whom: { matching: { search: 'nobody at all' } }, split: 'unit' }),
          }
          yield* assessment.removeParticipants(
            f.t,
            g.batch.id,
            { whom: { participantIds: [g.p3] } },
            f.principal(f.admin),
          )
          const left = yield* make({ whom: { participantIds: [g.p3, g.p1] }, points: true })
          const counsellor = yield* appointStaff(f, g.batch.id, {
            name: 'Counsellor',
            at: f.classA,
            codes: ['assessment.entry.read-all'],
          })
          const part = yield* make({}, counsellor.who)
          const stranger = yield* Effect.exit(make({}, f.s1))
          const trail = yield* runSql<{ details: { people: number } }>(
            sql`select details from audit_events
                 where tenant_id = ${f.t} and action_code = 'assessment.roster.export'
                 order by id`,
          )
          return { files: { ...files, left, part }, stranger, trail: trail.rows }
        }),
      ),
    )
    const { files } = result
    const whole = (await read(files.whole)).get('Participants')!
    // whoever comes to the most first, everybody else as the units are read
    expect(whole.map((row) => row['Name'])).toEqual([
      'Li Si',
      'Zhang San',
      'Admin',
      'Recorder',
      'Reviewer',
      'Wang Wu',
    ])
    const [li] = whole
    expect(li).toMatchObject({
      'Student or staff ID': '2302',
      Unit: 'Class A1',
      'Parent unit': 'Root / College A',
      Progress: 'Waiting on participant',
      Claims: '2',
      Approved: '1',
      Undecided: '1',
    })
    expect(Number(li!['Total'])).toBeGreaterThan(0)
    // what each question came to, by its own name
    expect(li!['Contests']).toBe(li!['Total'])
    expect(whole.at(-1)).toMatchObject({ Progress: 'No reviewer', Contests: '' })

    expect([...(await read(files.units))].map(([name, rows]) => [name, rows.length])).toEqual([
      ['Root', 1],
      ['College A', 1],
      ['Class A1', 3],
      ['Class B1', 1],
    ])
    expect([...(await read(files.above))].map(([name, rows]) => [name, rows.length])).toEqual([
      ['Root', 2],
      ['College A', 3],
      ['College B', 1],
    ])
    expect(filesIn(files.files)).toEqual([
      'Root.xlsx',
      'College A.xlsx',
      'Class A1.xlsx',
      'Class B1.xlsx',
    ])
    const namesIn = async (bytes: Uint8Array) =>
      [...(await read(bytes)).values()].flat().map((row) => row['Name'])
    expect(await namesIn(files.college)).toEqual(['Recorder', 'Zhang San', 'Li Si', 'Reviewer'])
    expect(await namesIn(files.found)).toEqual(['Zhang San'])
    expect(await namesIn(files.none)).toEqual([])
    // somebody who left is still told where they are named, and comes to nothing any more
    const left = (await read(files.left)).get('Participants')!
    expect(left.map((row) => [row['Name'], row['Removed'] !== '', row['Total'] !== ''])).toEqual([
      ['Zhang San', false, true],
      ['Wang Wu', true, false],
    ])
    expect(await namesIn(files.part)).toEqual(['Zhang San', 'Li Si', 'Reviewer'])
    expect(errorOf<{ _tag: string }>(result.stranger)?._tag).toBe('ACCESS_DENIED')
    expect(result.trail.map(({ details }) => details.people)).toEqual([6, 6, 6, 6, 4, 1, 0, 2, 3])
  })
})
