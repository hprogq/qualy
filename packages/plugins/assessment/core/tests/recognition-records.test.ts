import { inspect } from 'node:util'
import { Effect, Exit } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { Assessment } from '../src/server/index.ts'
import { gradedScoring } from './support/catalogs.ts'
import { recordItem, REVIEW_OPEN } from './support/determinations.ts'
import {
  determinationIds,
  ok,
  one,
  refusalOf,
  run,
  runningBatch,
  saidOf,
  seed,
  type Seeded,
} from './support/round.ts'

// What the office determines by itself, and who may take it back.

describe.runIf(postgresAvailable)('a determination the office makes', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-recognition')
  }, 120_000)
  afterAll(async () => {
    await db.dispose()
  })

  interface RecognitionRow {
    id: string
    entryId: string
    values: Record<string, unknown>
    source: string
    supersedesId: string | null
    reviewInstanceId: string | null
    reviewEventId: string | null
    itemRevisionId: string
    createdBy: string | null
  }

  const recognitionsOf = (entryId: string) =>
    Effect.map(
      runSql(sql`
        select r.id as "id", r.entry_id as "entryId", r.values as "values", r.source as "source",
               r.supersedes_id as "supersedesId", r.review_instance_id as "reviewInstanceId",
               r.review_event_id as "reviewEventId", r.item_revision_id as "itemRevisionId",
               r.created_by as "createdBy", v.scoring_config as "scoringConfig"
        from entry_recognitions r join assessment_item_revisions v on v.id = r.item_revision_id
        where r.entry_id = ${entryId} order by r.created_at`),
      // the values by what each of them determines, under the version that asked for them
      (result) =>
        (result as { rows: (RecognitionRow & { scoringConfig: unknown })[] }).rows.map(
          ({ scoringConfig, ...row }): RecognitionRow => ({
            ...row,
            values: saidOf({ currentRevision: { scoringConfig } }, row.values),
          }),
        ),
    )

  const pointerOf = (entryId: string) =>
    Effect.map(
      runSql(sql`select current_recognition_id as "id" from entries where id = ${entryId}`),
      (result) => one<{ id: string | null }>(result).id,
    )

  // Where the next reviewer starts from.
  //
  // A round that re-read the student's claim would quietly undo every
  // correction made below it: the whole reason a claim reaches an appeal is
  // that somebody disagreed with what it was recognised as. These two use a
  // question whose score actually depends on the determination - national
  // pays 10.00, provincial pays 4.00 - because with the empty determination
  // production has today, "carried forward" and "read off the filing again"
  // are the same object and neither test would fail.

  const at = (f: Seeded, id: string) => ({
    id,
    selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
    quorum: { type: 'any' },
  })

  it('refuses a registrar recording against themselves, twice over', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-self-record')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const item = yield* recordItem(f, g.batch.id)
          // the registrar is on the roster too: same student type, standing
          // under the batch's own import rule
          const mine = one<{ id: string }>(
            yield* runSql(sql`
              select id from batch_participants
              where batch_id = ${g.batch.id} and user_id = ${f.recorder}`),
          )
          const refused = yield* Effect.exit(
            assessment.createEntry(
              f.t,
              { itemId: item.id, participantId: mine.id, payload: {}, note: '给自己记一笔' },
              f.principal(f.recorder),
            ),
          )
          // and the table says the same thing to writers the service never
          // sees: a migration, an import, a path that forgets. A real record
          // first, as the template the smuggled row rides on.
          const real = yield* assessment.createEntry(
            f.t,
            { itemId: item.id, participantId: g.p1, payload: {}, note: '正常登记' },
            f.principal(f.recorder),
          )
          const smuggled = yield* Effect.exit(
            runSql(sql`
              insert into entry_revisions
                (tenant_id, entry_id, item_id, item_revision_id, revision_no, payload,
                 actor_id, subject_id, source)
              select e.tenant_id, e.id, e.item_id, r.item_revision_id, 99, '{}',
                     ${f.recorder}, ${f.recorder}, 'record'
              from entries e
              join entry_revisions r on r.id = e.current_revision_id
              where e.id = ${real.id}`),
          )
          return { refused, smuggled }
        }),
      ),
    )

    // approved on sight and nobody reviews it: both halves of a record
    // depend on the two people being two people
    expect(refusalOf(result.refused)?.reason).toBe('self-record-refused')
    expect(Exit.isFailure(result.smuggled)).toBe(true)
    expect(inspect(result.smuggled, { depth: 8 })).toContain(
      'chk_entry_revisions_record_two_people',
    )
  })

  it('keeps a deduction beyond the reach of its own subject, record power or not', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-self-void')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const item = yield* recordItem(f, g.batch.id)
          // somebody else enters a deduction against the registrar, who is
          // on the roster like anybody else
          const mine = one<{ id: string }>(
            yield* runSql(sql`
              select id from batch_participants
              where batch_id = ${g.batch.id} and user_id = ${f.recorder}`),
          )
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: item.id, participantId: mine.id, payload: {}, note: '违纪记录' },
            f.principal(f.admin),
          )
          const standing = () =>
            Effect.map(
              runSql(sql`
                select status, current_recognition_id as recognition
                from entries where id = ${entry.id}`),
              (raw) => one<{ status: string; recognition: string | null }>(raw),
            )
          const before = yield* standing()
          // holding the record power does not put your own deduction in
          // your hands: unmaking a record is the same power as making one,
          // and both need the two people to be two people
          const selfVoid = yield* Effect.exit(
            assessment.interveneOnEntry(
              f.t,
              entry.id,
              { kind: 'void', reason: '不服，先删了' },
              f.principal(f.recorder),
            ),
          )
          const after = yield* standing()
          // another registrar whose authority covers them still can
          const voided = yield* assessment.interveneOnEntry(
            f.t,
            entry.id,
            { kind: 'void', reason: '经复核，记录有误' },
            f.principal(f.admin),
          )
          return { selfVoid, before, after, status: voided.status }
        }),
      ),
    )

    expect(refusalOf(result.selfVoid)?.reason).toBe('self-record-refused')
    // the refusal changed nothing: still approved, still the same
    // determination, still counted
    expect(result.after).toEqual(result.before)
    expect(result.after.status).toBe('approved')
    expect(result.after.recognition).not.toBeNull()
    expect(result.status).toBe('voided')
  })

  it('determines an administrative record without inventing a review', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-record')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const item = yield* recordItem(f, g.batch.id)
          const entry = yield* assessment.createEntry(
            f.t,
            {
              itemId: item.id,
              participantId: g.p1,
              payload: {},
              note: 'the office register, page 14',
            },
            f.principal(f.recorder),
          )
          return {
            status: entry.status,
            rows: yield* recognitionsOf(entry.id),
            pointer: yield* pointerOf(entry.id),
            rounds: one<{ count: string }>(
              yield* runSql(
                sql`select count(*)::text as "count" from review_instances where entry_id = ${entry.id}`,
              ),
            ).count,
          }
        }),
      ),
    )

    expect(result.status).toBe('approved')
    expect(result.rows).toHaveLength(1)
    expect(result.rows[0]!.source).toBe('record')
    // no round was invented to carry it: the office's word stands on its own
    expect(result.rows[0]!.reviewInstanceId).toBeNull()
    expect(result.rounds).toBe('0')
    expect(result.pointer).toBe(result.rows[0]!.id)
  })

  it("will not let the subject re-file the office's own finding as their claim", async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-admin-submit')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, {
            profile: [...REVIEW_OPEN, 'assessment.entry.appeal', 'assessment.entry.abandon'],
            stages: [at(f, 'class')],
            escalation: [at(f, 'dept')],
          })
          const item = yield* recordItem(f, g.batch.id)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: item.id, participantId: g.p1, payload: {}, note: '违纪记录' },
            f.principal(f.recorder),
          )
          // where an appeal that did not carry leaves it. Placed directly
          // because the route there is the appeal machinery, and what is
          // under test is what the subject may do from here.
          yield* runSql(sql`update entries set status = 'rejected' where id = ${entry.id}`)

          const asSubject = f.principal(f.s1)
          const submitted = yield* Effect.exit(
            assessment.setEntryStatus(f.t, entry.id, 'in_review', asSubject),
          )
          const after = one<{ status: string; source: string }>(
            yield* runSql(sql`select status, source from entries where id = ${entry.id}`),
          )
          return { submitted, after }
        }),
      ),
    )

    // Submitting walks the ordinary route, so the office's own finding would
    // come back as something the subject filed and a reviewer approved. The
    // abandon door has refused this since the recorded-fact boundary landed;
    // this one was left open.
    expect(refusalOf(result.submitted)?.reason).toBe('entry-not-submittable')
    expect(result.after.status).toBe('rejected')
    expect(result.after.source).toBe('record')
  })

  it('lets the registrar withdraw what the registrar recorded, and nobody narrower or wider', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-admin-void')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const item = yield* recordItem(f, g.batch.id)
          const entry = yield* assessment.createEntry(
            f.t,
            { itemId: item.id, participantId: g.p1, payload: {}, note: '违纪记录' },
            f.principal(f.recorder),
          )
          const attentionOf = () =>
            Effect.map(
              runSql(sql`
                select participant_attention_revision as marked, participant_seen_revision as seen
                from entries where id = ${entry.id}`),
              (raw) => one<{ marked: number; seen: number }>(raw),
            )
          // an external fact just landed on the participant's account: the
          // persistent marker is what an offline student comes back to
          const afterRecord = yield* attentionOf()

          // Somebody who runs the batch but was never given the power to
          // record. Unmaking a deduction is the same power as making one,
          // so the batch being theirs is not enough.
          const managerOnly = one<{ id: string }>(
            yield* runSql(sql`
              insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
              select ${f.t}, 'Manager', user_type_id, primary_org_node_id from users where id = ${f.admin}
              returning id`),
          ).id
          const managerRole = one<{ id: string }>(
            yield* runSql(sql`
              insert into roles (tenant_id, code, name, kind, status, anchor_mode)
              values (${f.t}, 'batch-manager', 'Batch manager', 'org', 'active', 'allow-list')
              returning id`),
          ).id
          yield* runSql(sql`
            insert into role_permissions (tenant_id, role_id, permission_id)
            select ${f.t}, ${managerRole}, p.id from permissions p
            where p.code = 'assessment.batch.manage'`)
          yield* runSql(sql`
            insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
            values (${f.t}, ${managerOnly}, ${managerRole}, ${f.root}, 'subtree')`)
          const managed = yield* Effect.exit(
            assessment.interveneOnEntry(
              f.t,
              entry.id,
              { kind: 'void', reason: '看着不对' },
              f.principal(managerOnly),
            ),
          )

          // and a registrar whose accepted authority stops at college A
          // cannot withdraw a record about somebody standing in college B
          const admin = f.principal(f.admin)
          const outside = yield* assessment.createEntry(
            f.t,
            { itemId: item.id, participantId: g.p3, payload: {}, note: '另一学院的记录' },
            admin,
          )
          const outOfReach = yield* Effect.exit(
            assessment.interveneOnEntry(
              f.t,
              outside.id,
              { kind: 'void', reason: '越界试一下' },
              f.principal(f.recorder),
            ),
          )

          const wordless = yield* Effect.exit(
            assessment.interveneOnEntry(
              f.t,
              entry.id,
              { kind: 'void', reason: '  ' },
              f.principal(f.recorder),
            ),
          )
          const voided = yield* assessment.interveneOnEntry(
            f.t,
            entry.id,
            { kind: 'void', reason: '经复核，记录有误' },
            f.principal(f.recorder),
          )
          const afterVoid = yield* attentionOf()
          return {
            afterRecord,
            managed,
            outOfReach,
            wordless,
            afterVoid,
            status: voided.status,
            // the determination stays exactly as written: the office is not
            // saying it never decided, only that the fact no longer applies
            rows: yield* recognitionsOf(entry.id),
            said: one<{ kind: string; reason: string | null }>(
              yield* runSql(sql`
                select kind, reason from entry_events
                where entry_id = ${entry.id} and kind = 'voided-by-staff'`),
            ),
          }
        }),
      ),
    )

    // the record itself raised the unread marker, and the withdrawal raised
    // it again: both change the participant's effective facts
    expect(result.afterRecord.marked).toBeGreaterThan(result.afterRecord.seen)
    expect(result.afterVoid.marked).toBeGreaterThan(result.afterRecord.marked)
    // running the batch is not the power to unmake a record
    expect(refusalOf(result.managed)?.reason).toBe('permission-not-held')
    // and holding the power somewhere is not holding it here
    expect(refusalOf(result.outOfReach)?.reason).toBe('participant-out-of-reach')
    expect(refusalOf(result.wordless)?.reason).toBe('reason-required')
    expect(result.status).toBe('voided')
    expect(result.rows).toHaveLength(1)
    expect(result.said.reason).toBe('经复核，记录有误')
  })

  it('hands the registrar the contract, its defaults, and nobody else', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-contract')
          const assessment = yield* Assessment
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const typed = yield* recordItem(f, g.batch.id, { scoring: gradedScoring })
          const plain = yield* recordItem(f, g.batch.id)
          const contract = yield* assessment.getRecognitionContract(
            f.t,
            typed.id,
            f.principal(f.recorder),
          )
          const empty = yield* assessment.getRecognitionContract(
            f.t,
            plain.id,
            f.principal(f.recorder),
          )
          const stranger = yield* Effect.exit(
            assessment.getRecognitionContract(f.t, typed.id, f.principal(f.s1)),
          )
          return { contract, empty, stranger, level: determinationIds(typed)['level'] }
        }),
      ),
    )

    const contract = result.contract!
    expect(contract.fields.map((field) => field.id)).toEqual([result.level])
    // the pre-fill map: the payload address and the one named conversion,
    // never the calculator or its constants
    expect(contract.defaults).toEqual([
      {
        recognitionId: result.level,
        payloadKey: 'claimed-level-slot',
        assignment: { kind: 'direct' },
      },
    ])
    expect(Object.keys(contract)).toEqual(['itemRevisionId', 'fields', 'defaults'])
    // a question that asks for nothing has no contract to hand over
    expect(result.empty).toBeNull()
    // and the pre-fill map is the registrar's: a student gets a refusal,
    // not a map of how determinations are derived
    expect(Exit.isFailure(result.stranger)).toBe(true)
  })
})
