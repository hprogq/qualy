import { sql } from 'kysely'
import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { Assessment } from '../src/server/index.ts'
import type { CandidateFilter } from '../src/roster/candidates-db.ts'
import { appointStaff } from './support/correction.ts'
import { errorOf, GATED, ok, one, run, runningBatch, seed } from './support/round.ts'

// What the pages that act on people pick them from: the units the round drew
// them from, as it froze them, and whoever its administrator manages.

const OPEN = [...GATED, 'assessment.review.process']

describe.runIf(postgresAvailable)('the units a roster was drawn from', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-roster-units')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  it('draws the tree of units off the members the page beside it lists', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('ra-units')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: OPEN })
          const unit = (name: string) =>
            Effect.map(
              runSql(sql`select id from org_nodes where tenant_id = ${f.t} and name = ${name}`),
              (found) => one<{ id: string }>(found).id,
            )
          const [collegeA, collegeB, classB] = [
            yield* unit('College A'),
            yield* unit('College B'),
            yield* unit('Class B1'),
          ]
          const units = (
            as: string,
            filter: {
              reading?: 'record' | 'accounts' | 'recordable'
              status?: 'active' | 'excluded' | 'all'
            },
          ) => assessment.listRosterUnits(f.t, g.batch.id, filter, f.principal(as))
          // recording over college A opens the accounts it covers
          // (assessment-design §30 #12)
          const recorderAccounts = yield* units(f.recorder, { reading: 'accounts' })
          // and re-determining over class B opens its people's
          yield* appointStaff(f, g.batch.id, {
            name: 'Class B inspector',
            at: classB,
            codes: ['assessment.entry.redetermine'],
            who: f.recorder,
          })
          const record = yield* units(f.recorder, {})
          const accounts = yield* units(f.recorder, { reading: 'accounts' })
          // what a finding recorded by unit reaches: recording alone
          const recordable = yield* units(f.recorder, { reading: 'recordable' })
          // and somebody who records on nobody has no such tree
          const reviewerRecordable = yield* Effect.exit(
            units(f.reviewer, { reading: 'recordable' }),
          )
          // Wang Wu is class B's only member; taken off, the unit is only
          // where the people taken off stand
          yield* assessment.removeParticipants(
            f.t,
            g.batch.id,
            { whom: { participantIds: [g.p3] }, reason: '转专业' },
            f.principal(f.admin),
          )
          return {
            ids: { collegeA, collegeB, classB },
            recorderAccounts,
            record,
            accounts,
            recordable,
            reviewerRecordable,
            active: yield* units(f.admin, { reading: 'accounts' }),
            everyone: yield* units(f.admin, { reading: 'accounts', status: 'all' }),
            excluded: yield* units(f.admin, { reading: 'accounts', status: 'excluded' }),
            f,
          }
        }),
      ),
    )
    const { f, ids } = result
    const idsOf = (found: { units: readonly { id: string }[] }) =>
      found.units.map((unit) => unit.id).sort()
    const sorted = (...units: string[]) => [...units].sort()
    expect(idsOf(result.recorderAccounts)).toEqual(sorted(f.root, ids.collegeA, f.classA))
    // the record page reads what recording covers, and nothing a reading
    // power lends (ruling of 2026-09-29)
    expect(idsOf(result.record)).toEqual(sorted(f.root, ids.collegeA, f.classA))
    // the results page reads what recording and re-determining cover
    // together: no unit whose list would be empty for this reader
    expect(idsOf(result.accounts)).toEqual(
      sorted(f.root, ids.collegeA, f.classA, ids.collegeB, ids.classB),
    )
    expect(idsOf(result.active)).toEqual(sorted(f.root, ids.collegeA, f.classA))
    expect(idsOf(result.everyone)).toEqual(
      sorted(f.root, ids.collegeA, f.classA, ids.collegeB, ids.classB),
    )
    expect(idsOf(result.excluded)).toEqual(sorted(f.root, ids.collegeB, ids.classB))
    // a finding recorded by unit reaches only whom recording covers, so the
    // tree to record by holds nothing re-determining alone would add
    expect(idsOf(result.recordable)).toEqual(sorted(f.root, ids.collegeA, f.classA))
    expect(errorOf<{ _tag: string }>(result.reviewerRecordable)?._tag).toBe('ACCESS_DENIED')
    // each unit carries its kind, and the kinds come named
    expect(result.recordable.units.find((unit) => unit.id === f.classA)?.orgTypeId).toBe(
      f.classType,
    )
    expect(result.recordable.orgTypes.map((kind) => kind.name).sort()).toEqual(['Class', 'College'])
    // the kinds of people come off the same members, as the round froze them
    expect(result.accounts.userTypes).toEqual([{ id: f.studentType, name: 'Student' }])
    expect(result.excluded.userTypes).toEqual([{ id: f.studentType, name: 'Student' }])
  })
})

describe.runIf(postgresAvailable)('the people an administrator could add', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-roster-candidates')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  it('offers who the reader manages, and says who is on the roster already', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rc-offer')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: OPEN })
          const admin = f.principal(f.admin)
          yield* runSql(sql`
            insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
            values (${f.t}, 'Newcomer', ${f.studentType}, ${f.classA})`)
          yield* runSql(sql`
            insert into users (tenant_id, display_name, user_type_id, primary_org_node_id, enabled)
            values (${f.t}, 'Dormant', ${f.studentType}, ${f.classA}, false)`)
          yield* assessment.removeParticipants(
            f.t,
            g.batch.id,
            { whom: { participantIds: [g.p2] }, reason: '转专业' },
            admin,
          )
          const list = (filter: CandidateFilter, at = 1) =>
            assessment.listParticipantCandidates(
              f.t,
              g.batch.id,
              { filter, page: at, limit: 50 },
              admin,
            )
          const everyone = yield* list({})
          const searched = yield* list({ q: 'new' })
          const inClass = yield* list({ orgNodeId: f.classA, orgScope: 'self' })
          const reviewer = yield* Effect.exit(
            assessment.listParticipantCandidates(
              f.t,
              g.batch.id,
              { filter: {}, page: 1, limit: 50 },
              f.principal(f.reviewer),
            ),
          )
          return { everyone, searched, inClass, reviewer, classA: f.classA }
        }),
      ),
    )
    const standing = new Map(result.everyone.rows.map((row) => [row.displayName, row.roster]))
    // nobody disabled is offered: the write would not admit them
    expect(standing.has('Dormant')).toBe(false)
    expect(standing.get('Newcomer')).toBeNull()
    expect(standing.get('Li Si')).toBe('excluded')
    expect(standing.get('Zhang San')).toBe('active')
    expect(result.everyone.total).toBe(7)
    expect(result.searched.rows.map((row) => row.displayName)).toEqual(['Newcomer'])
    expect(result.inClass.rows.map((row) => row.displayName)).toEqual([
      'Li Si',
      'Newcomer',
      'Reviewer',
      'Zhang San',
    ])
    // where each of them stands, for the picker to spell the way down to it
    expect(result.inClass.rows.map((row) => row.orgNodeId)).toEqual(
      result.inClass.rows.map(() => result.classA),
    )
    expect(errorOf<{ _tag: string }>(result.reviewer)?._tag).toBe('ACCESS_DENIED')
  })

  it('names the kinds of the units it offers to import from', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rc-kinds')
          const assessment = yield* Assessment
          return yield* assessment.scopeOptions(f.t, f.principal(f.admin))
        }),
      ),
    )
    // every kind a unit on offer is of, named, and none that is not
    expect(result.orgTypes.map((type) => type.name)).toEqual(['Class', 'College'])
    expect(new Set(result.nodes.map((node) => node.orgTypeId))).toEqual(
      new Set(result.orgTypes.map((type) => type.id)),
    )
  })
})
