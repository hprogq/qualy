import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { Assessment } from '../src/server/index.ts'
import { recordItem } from './support/administrative.ts'
import { appointStaff } from './support/correction.ts'
import { GATED, ok, one, run, runningBatch, seed, type Seeded } from './support/round.ts'

/** the seed's second class, under college B */
const classB = (f: Seeded) =>
  Effect.map(
    runSql(sql`select id from org_nodes where tenant_id = ${f.t} and name = 'Class B1'`),
    (result) => one<{ id: string }>(result).id,
  )

// One person's record, as this plugin contributes to it: the rounds they
// are in, and what they filed. Both are narrowed to what the READER may
// see (ruling of 2026-09-25 #21): a round shows up to whoever administers
// it or works on it, never to a fellow participant; a claim shows up only
// to a reader who may read that very claim.

describe.runIf(postgresAvailable)('what one person’s record says about assessment', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-user-record')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  it('lists the rounds somebody is in with their membership, and only to a reader who may see them', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('ur-batches')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: [...GATED] })
          // taken off the list: the round stays on the record with the day it ended
          yield* assessment.removeParticipants(
            f.t,
            g.batch.id,
            { whom: { participantIds: [g.p2] }, reason: 'moved away' },
            f.principal(f.admin),
          )
          const { items: ofS1 } = yield* assessment.listUserBatches(
            f.t,
            f.s1,
            { limit: 10 },
            f.principal(f.admin),
          )
          const { items: ofS2 } = yield* assessment.listUserBatches(
            f.t,
            f.s2,
            { limit: 10 },
            f.principal(f.admin),
          )
          // a fellow participant sees the round, and their own place in it,
          // but being in a round with somebody is not a way in to theirs
          const { items: byPeer } = yield* assessment.listUserBatches(
            f.t,
            f.s1,
            { limit: 10 },
            f.principal(f.s3),
          )
          const { items: ownByPeer } = yield* assessment.listUserBatches(
            f.t,
            f.s3,
            { limit: 10 },
            f.principal(f.s3),
          )
          // somebody outside the round altogether sees nothing of it
          const outsider = yield* Effect.map(
            runSql(sql`
              insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
              values (${f.t}, 'Outsider', ${f.studentType}, ${f.root}) returning id`),
            (rows) => (rows as { rows: { id: string }[] }).rows[0]!.id,
          )
          const { items: byOutsider } = yield* assessment.listUserBatches(
            f.t,
            f.s1,
            { limit: 10 },
            f.principal(outsider),
          )
          return {
            ofS1: ofS1.map((row) => [row.batchId, row.membershipStatus, row.anchorNodeName]),
            ofS2: ofS2.map((row) => [row.membershipStatus, row.excludedAt !== null]),
            manageable: ofS1[0]?.manageable,
            byPeer: byPeer.length,
            ownByPeer: ownByPeer.length,
            byOutsider: byOutsider.length,
            batchId: g.batch.id,
          }
        }),
      ),
    )
    expect(result.ofS1).toEqual([[result.batchId, 'active', 'Class A1']])
    expect(result.ofS2).toEqual([['excluded', true]])
    expect(result.manageable).toBe(true)
    expect(result.byPeer).toBe(0)
    expect(result.ownByPeer).toBe(1)
    expect(result.byOutsider).toBe(0)
  })

  it('jumps to the last matching page and counts only authorized memberships and claims', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('ur-numbered')
          const assessment = yield* Assessment
          const batchIds: string[] = []
          const entryIds: string[] = []
          for (let index = 0; index < 3; index += 1) {
            const g = yield* runningBatch(f)
            batchIds.push(g.batch.id)
            const entry = yield* assessment.createEntry(
              f.t,
              { itemId: g.item.id, participantId: g.p1, payload: {} },
              f.principal(f.s1),
            )
            entryIds.push(entry.id)
          }
          const firstBatch = yield* assessment.listUserBatches(
            f.t,
            f.s1,
            { page: 1, limit: 1 },
            f.principal(f.s1),
          )
          const lastBatch = yield* assessment.listUserBatches(
            f.t,
            f.s1,
            { page: 999, limit: 1 },
            f.principal(f.s1),
          )
          const peer = yield* assessment.listUserBatches(
            f.t,
            f.s1,
            { page: 999, limit: 1 },
            f.principal(f.s3),
          )
          const firstEntry = yield* assessment.listUserEntries(
            f.t,
            f.s1,
            { page: 1, limit: 1 },
            f.principal(f.s1),
          )
          const lastEntry = yield* assessment.listUserEntries(
            f.t,
            f.s1,
            { page: 999, limit: 1 },
            f.principal(f.s1),
          )
          const administrator = yield* assessment.listUserEntries(
            f.t,
            f.s1,
            { page: 999, limit: 1 },
            f.principal(f.admin),
          )
          return {
            batchIds,
            entryIds,
            firstBatch,
            lastBatch,
            peer,
            firstEntry,
            lastEntry,
            administrator,
          }
        }),
      ),
    )
    expect(result.firstBatch).toMatchObject({ page: 1, pageSize: 1, total: 3 })
    expect(result.lastBatch).toMatchObject({ page: 3, pageSize: 1, total: 3 })
    expect(result.firstBatch.items.map((one) => one.batchId)).toEqual([result.batchIds[2]])
    expect(result.lastBatch.items.map((one) => one.batchId)).toEqual([result.batchIds[0]])
    expect(result.peer).toEqual({ page: 1, pageSize: 1, total: 0, items: [] })
    expect(result.firstEntry).toMatchObject({ page: 1, pageSize: 1, total: 3 })
    expect(result.lastEntry).toMatchObject({ page: 3, pageSize: 1, total: 3 })
    expect(result.firstEntry.items.map((one) => one.id)).toEqual([result.entryIds[2]])
    expect(result.lastEntry.items.map((one) => one.id)).toEqual([result.entryIds[0]])
    expect(result.administrator).toEqual({ page: 1, pageSize: 1, total: 0, items: [] })
  })

  it('lists each claim only to a reader who may read that claim', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('ur-entries')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: [...GATED] })
          const s1 = f.principal(f.s1)
          const idsBy = (who: string) =>
            Effect.map(
              assessment.listUserEntries(f.t, f.s1, { limit: 10 }, f.principal(who)),
              (rows) => rows.items.map((row) => row.id).sort(),
            )
          const filed = yield* assessment.createEntry(
            f.t,
            { itemId: g.item.id, participantId: g.p1, payload: {} },
            s1,
          )
          // a draft never handed in is its owner's alone (ruling of 2026-09-29)
          const draftByAdmin = yield* idsBy(f.admin)
          const draftByOwner = yield* idsBy(f.s1)
          yield* assessment.setEntryStatus(f.t, filed.id, 'in_review', s1)
          const office = yield* recordItem(f, g.batch.id)
          const recorded = yield* assessment.createEntry(
            f.t,
            { itemId: office.id, participantId: g.p1, payload: {}, note: '校发〔2026〕3 号' },
            f.principal(f.recorder),
          )
          // re-determining over the student's class, and over the other one
          const near = yield* appointStaff(f, g.batch.id, {
            name: 'Near Inspector',
            at: f.classA,
            codes: ['assessment.entry.redetermine'],
          })
          const far = yield* appointStaff(f, g.batch.id, {
            name: 'Far Inspector',
            at: yield* classB(f),
            codes: ['assessment.entry.redetermine'],
          })
          return {
            draftByAdmin,
            draftByOwner,
            byAdmin: yield* idsBy(f.admin),
            byOwner: yield* idsBy(f.s1),
            byRecorder: yield* idsBy(f.recorder),
            byNear: yield* idsBy(near.who),
            byFar: yield* idsBy(far.who),
            byReviewer: yield* idsBy(f.reviewer),
            byPeer: yield* idsBy(f.s3),
            filed: filed.id,
            recorded: recorded.id,
          }
        }),
      ),
    )
    expect(result.draftByAdmin).toEqual([])
    expect(result.draftByOwner).toEqual([result.filed])
    const both = [result.filed, result.recorded].sort()
    expect(result.byAdmin).toEqual(both)
    expect(result.byOwner).toEqual(both)
    // listing somebody's claims has no task behind it, and recording is a
    // power to write: the office's own facts are read on the record page
    expect(result.byRecorder).toEqual([])
    // re-determining reads every claim of the people it covers, and no others
    expect(result.byNear).toEqual(both)
    expect(result.byFar).toEqual([])
    // working on the round in another capacity, or being in it, reads none
    expect(result.byReviewer).toEqual([])
    expect(result.byPeer).toEqual([])
  })
})
