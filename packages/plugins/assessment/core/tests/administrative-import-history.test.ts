import { createHash } from 'node:crypto'
import { sql } from 'kysely'
import { Effect, Exit } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { Assessment } from '../src/server/index.ts'
import { imported, numbered, recordItem, workbook } from './support/administrative.ts'
import { GATED, errorOf, ok, one, run, runningBatch, seed, type Seeded } from './support/round.ts'

// What an import is afterwards: something that happened, that a reader can
// look back on and take back what is left of - and never a second copy of
// the facts it created.
//
// The reversal is the part with teeth. It withdraws only what the import's
// own rows point at, each withdrawal exactly the single one, and when any of
// them would be refused none of them happen.

const APPEALABLE = [
  ...GATED,
  'assessment.review.process',
  'assessment.review.escalate',
  'assessment.entry.appeal',
]

/** the facts an import created, by the participant each is about */
const factsOf = (importId: string) =>
  Effect.map(
    runSql(sql`
      select r.participant_id as participant, r.entry_id as entry, e.status
        from administrative_entry_import_rows r
        join entries e on e.tenant_id = r.tenant_id and e.id = r.entry_id
       where r.import_id = ${importId}
       order by r.source_row_no`),
    (result) =>
      (result as unknown as { rows: { participant: string; entry: string; status: string }[] })
        .rows,
  )

const eventsOf = (importId: string) =>
  Effect.map(
    runSql(sql`
      select kind, reason, affected_count as affected from administrative_entry_import_events
       where import_id = ${importId} order by created_at`),
    (result) =>
      (result as unknown as { rows: { kind: string; reason: string; affected: number }[] }).rows,
  )

/** a round with an administrative question, and Zhang San and Li Si imported into it */
const importedPair = (slug: string, over?: { profile?: readonly string[] }) =>
  Effect.gen(function* () {
    const f = yield* seed(slug)
    const g = yield* runningBatch(f, over?.profile ? { profile: over.profile } : undefined)
    yield* numbered(f)
    const item = yield* recordItem(f, g.batch.id)
    const done = yield* imported(
      f,
      g.batch.id,
      item.id,
      f.recorder,
      [
        ['2023001', 'Zhang San', '校发〔2026〕12 号'],
        ['2023002', 'Li Si', '', 'national'],
      ],
      { defaultBasis: '学院统一依据' },
    )
    return { f, g, item, done }
  })

const reverse = (f: Seeded, importId: string, reason: string, who?: string) =>
  Effect.gen(function* () {
    const assessment = yield* Assessment
    return yield* assessment.reverseAdministrativeImport(
      f.t,
      importId,
      { reason },
      f.principal(who ?? f.recorder),
    )
  })

describe.runIf(postgresAvailable)('an import, looked back on', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-administrative-import-history')
  }, 120_000)

  afterAll(async () => {
    await db?.dispose()
  })

  it('withholds original cells when an uploaded preview row is outside recording reach', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('aih-preview-scope')
          const g = yield* runningBatch(f)
          yield* numbered(f)
          const item = yield* recordItem(f, g.batch.id, {
            formConfig: { fields: [{ key: 'note', type: 'text', label: 'Note' }] },
          })
          const attachmentId = yield* workbook(f, item.id, f.recorder, [
            ['2023003', 'Wang Wu', 'Sensitive basis', 'Sensitive note'],
          ])
          const current = yield* (yield* Assessment).getItem(f.t, item.id, f.principal(f.admin))
          return yield* (yield* Assessment).previewAdministrativeImport(
            f.t,
            g.batch.id,
            {
              attachmentId,
              itemId: item.id,
              expectedItemRevisionId: current.currentRevision!.id,
            },
            f.principal(f.recorder),
          )
        }),
      ),
    )
    expect(result.canCommit).toBe(false)
    expect(result.rows).toEqual([
      expect.objectContaining({
        rowNo: 2,
        businessNo: '',
        displayNameFromFile: '',
        matchedParticipant: null,
        payloadPreview: {},
        recognitionPreview: {},
        basis: '',
      }),
    ])
    expect(JSON.stringify(result)).not.toContain('Sensitive')
    expect(result.rows[0]?.issues).toContainEqual(
      expect.objectContaining({ reason: 'participant-not-found' }),
    )
  })

  it('shows anybody who may record in the round what it was, and nobody else anything', async () => {
    const found = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, done, item } = yield* importedPair('aih-detail')
          const assessment = yield* Assessment
          const detail = yield* assessment.getOfficeAct(
            f.t,
            g.batch.id,
            done.importId,
            'zh-CN',
            f.principal(f.recorder),
          )
          // the round's administrator did not make this import and sees it
          // all the same: it is the round's record, not the recorder's
          const asAdmin = yield* assessment.getOfficeAct(
            f.t,
            g.batch.id,
            done.importId,
            'zh-CN',
            f.principal(f.admin),
          )
          const asStudent = yield* Effect.exit(
            assessment.getOfficeAct(f.t, g.batch.id, done.importId, 'zh-CN', f.principal(f.s1)),
          )
          return { detail, asAdmin, asStudent, item }
        }),
      ),
    )
    expect(found.detail).toMatchObject({
      kind: 'imported',
      many: 2,
      left: 2,
      reached: 2,
      whole: true,
      itemId: found.item.id,
      itemTitle: '违纪扣分',
      reason: '学院统一依据',
      filename: 'import.xlsx',
      byName: 'Recorder',
      revoke: { state: 'available', reason: null },
    })
    expect(found.detail.people.map(({ name }) => name).sort()).toEqual(['Li Si', 'Zhang San'])
    // the same import, with the same provenance, for whoever holds the
    // recording authority now
    expect(found.asAdmin).toEqual(found.detail)
    // a participant is nobody here
    expect(errorOf<{ _tag: string }>(found.asStudent)?._tag).toBe('ACCESS_DENIED')
  })

  it('holds the original file back from a reader who reaches only part of it', async () => {
    const found = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('aih-partial')
          const g = yield* runningBatch(f)
          yield* numbered(f)
          const item = yield* recordItem(f, g.batch.id)
          const assessment = yield* Assessment
          // an import the ADMINISTRATOR makes, covering one person in the
          // recorder's college and one in the college their authority does
          // not reach - the shape of a registrar whose scope covers part of
          // a round
          const done = yield* imported(
            f,
            g.batch.id,
            item.id,
            f.admin,
            [
              ['2023001', 'Zhang San', '校发〔2026〕12 号'],
              ['2023003', 'Wang Wu', '校发〔2026〕12 号'],
            ],
            { defaultBasis: '学院统一依据' },
          )
          const recorder = f.principal(f.recorder)
          yield* reverse(f, done.importId, '王五申诉成功撤回', f.admin)
          const whole = yield* assessment.getOfficeAct(
            f.t,
            g.batch.id,
            done.importId,
            'zh-CN',
            f.principal(f.admin),
          )
          const partial = yield* assessment.getOfficeAct(
            f.t,
            g.batch.id,
            done.importId,
            'zh-CN',
            recorder,
          )
          const acts = (as: typeof recorder) => assessment.listOfficeActs(f.t, g.batch.id, {}, as)
          const { items: listed } = yield* acts(recorder)
          const { items: told } = yield* acts(f.principal(f.admin))
          const source = yield* Effect.exit(
            assessment.describeAdministrativeImportSource(f.t, done.importId, recorder),
          )
          return { whole, partial, listed, told, source, item }
        }),
      ),
    )
    // reaching everyone: the file is theirs to see
    expect(found.whole).toMatchObject({ filename: 'import.xlsx', reason: '学院统一依据' })
    expect(found.told.map((one) => [one.kind, one.many, one.reason])).toEqual([
      ['revoked', 2, '王五申诉成功撤回'],
      ['imported', 2, '学院统一依据'],
    ])
    // reaching only part of it: the import is still the round's record, so
    // what it was and what it did stay readable
    expect(found.partial).toMatchObject({
      itemId: found.item.id,
      itemTitle: '违纪扣分',
      many: 2,
      byName: 'Admin',
      // but the file's own name is a list of names, and waits with the rows,
      // as does the free text written about it
      whole: false,
      filename: null,
      reason: null,
    })
    expect(found.partial.people.map(({ name }) => name)).toEqual(['Zhang San'])
    expect(found.listed.map((one) => [one.kind, one.many, one.reason, one.filename])).toEqual([
      ['revoked', 2, null, null],
      ['imported', 2, null, null],
    ])
    expect(errorOf<{ _tag: string }>(found.source)?._tag).toBe('ACCESS_DENIED')
  })

  it('leads to the records it made, each at its row of the file', async () => {
    const found = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, item, done } = yield* importedPair('aih-rows')
          const assessment = yield* Assessment
          const reader = f.principal(f.recorder)
          // one recorded by hand beside them is none of the import's
          yield* assessment.createEntry(
            f.t,
            { itemId: item.id, participantId: g.p1, payload: {}, note: '另行认定' },
            reader,
          )
          const page = yield* assessment.listOfficeRecords(
            f.t,
            g.batch.id,
            { act: { by: 'import', id: done.importId } },
            'zh-CN',
            reader,
          )
          return { page, g }
        }),
      ),
    )
    expect(found.page.total).toBe(2)
    const rows = found.page.items.toSorted((a, b) => (a.act?.rowNo ?? 0) - (b.act?.rowNo ?? 0))
    expect(rows.map((row) => [row.act?.rowNo, row.participantName, row.basis])).toEqual([
      [2, 'Zhang San', '校发〔2026〕12 号'],
      [3, 'Li Si', '学院统一依据'],
    ])
    expect(rows.every(({ state }) => state === 'settled')).toBe(true)
  })

  it('hands back the original workbook byte for byte', async () => {
    const found = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, done } = yield* importedPair('aih-source')
          const assessment = yield* Assessment
          const reader = f.principal(f.recorder)
          const described = yield* assessment.describeAdministrativeImportSource(
            f.t,
            done.importId,
            reader,
          )
          const opened = yield* assessment.openAdministrativeImportSource(
            f.t,
            done.importId,
            reader,
          )
          const chunks: Uint8Array[] = []
          if (opened.target.kind === 'stream') {
            const body = opened.target.body
            yield* Effect.promise(async () => {
              for await (const chunk of body) chunks.push(chunk)
            })
          }
          const kept = one<{ algorithm: string; value: string }>(
            yield* runSql(sql`
              select content_hash_algorithm as algorithm, content_hash as value
                from administrative_entry_imports where id = ${done.importId}`),
          )
          // the administrator reaches everybody in the round, so the file is
          // theirs to read too; the door is reach, not having uploaded it
          const asAdmin = yield* assessment.describeAdministrativeImportSource(
            f.t,
            done.importId,
            f.principal(f.admin),
          )
          return {
            described,
            digest: createHash('sha256').update(Buffer.concat(chunks)).digest('hex'),
            integrity: kept,
            asAdmin,
          }
        }),
      ),
    )
    expect(found.described.filename).toBe('import.xlsx')
    expect(found.described.status).toBe('bound')
    // the bytes that come back are the bytes the store verified at import
    expect(found.integrity).toEqual({ algorithm: 'sha256', value: found.digest })
    expect(found.asAdmin.filename).toBe('import.xlsx')
  })

  // An import belongs to the round. The person who made it may lose their
  // post, their reach or their account, and a person in it may leave the
  // roster; none of that rewrites what happened, and none of it takes the
  // record away from whoever holds the recording authority now.
  it('belongs to the round, not to the person who made it', async () => {
    const found = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const { f, g, done } = yield* importedPair('aih-institutional')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          // somebody else takes the whole import back, for the round
          const reversed = yield* reverse(f, done.importId, '名单有误,整批撤回', f.admin)
          // the uploader's account is disabled, and one of the people leaves the roster
          yield* runSql(sql`update users set enabled = false where id = ${f.recorder}`)
          yield* runSql(sql`update batch_participants set status = 'excluded' where id = ${g.p2}`)
          const { items: listed } = yield* assessment.listOfficeActs(f.t, g.batch.id, {}, admin)
          const detail = yield* assessment.getOfficeAct(
            f.t,
            g.batch.id,
            done.importId,
            'zh-CN',
            admin,
          )
          const source = yield* assessment.describeAdministrativeImportSource(
            f.t,
            done.importId,
            admin,
          )
          return { reversed, listed, detail, source, facts: yield* factsOf(done.importId) }
        }),
      ),
    )
    expect(found.reversed.affectedCount).toBe(2)
    expect(found.facts.map((one) => one.status)).toEqual(['voided', 'voided'])
    // the history is whole: who made it, who took it back, every row, the file
    expect(found.listed.map((one) => [one.kind, one.byName, one.many])).toEqual([
      ['revoked', 'Admin', 2],
      ['imported', 'Recorder', 2],
    ])
    expect(found.detail.people).toHaveLength(2)
    expect(found.source.filename).toBe('import.xlsx')
    // and nothing is left to take back
    expect(found.detail.revoke.state).not.toBe('available')
  })

  describe('taken back', () => {
    it('withdraws everything still in effect, for one reason, and says it did', async () => {
      const found = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const { f, g, done } = yield* importedPair('aih-reverse')
            const assessment = yield* Assessment
            const reversed = yield* reverse(f, done.importId, '文件撤回')
            const withdrawn = (yield* runSql(sql`
              select ev.kind, ev.reason from entry_events ev
                join administrative_entry_import_rows r on r.entry_id = ev.entry_id
               where r.import_id = ${done.importId}
               order by ev.created_at`)) as unknown as { rows: { kind: string; reason: string }[] }
            const detail = yield* assessment.getOfficeAct(
              f.t,
              g.batch.id,
              done.importId,
              'zh-CN',
              f.principal(f.recorder),
            )
            return {
              reversed,
              facts: yield* factsOf(done.importId),
              events: yield* eventsOf(done.importId),
              withdrawn: withdrawn.rows,
              detail,
            }
          }),
        ),
      )
      expect(found.reversed.affectedCount).toBe(2)
      expect(found.facts.map((one) => one.status)).toEqual(['voided', 'voided'])
      // each fact's own history says it was withdrawn, and why
      expect(found.withdrawn).toEqual([
        { kind: 'voided-by-staff', reason: '文件撤回' },
        { kind: 'voided-by-staff', reason: '文件撤回' },
      ])
      // and the import's says these went together
      expect(found.events).toEqual([{ kind: 'reversed', reason: '文件撤回', affected: 2 }])
      // the import itself is still there, as history
      expect(found.detail).toMatchObject({ many: 2, left: 0 })
      expect(found.detail.people.every(({ gone }) => gone)).toBe(true)
      expect(found.detail.revoke.state).not.toBe('available')
    })

    it('counts only what was still in effect', async () => {
      const found = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const { f, done } = yield* importedPair('aih-partly')
            const assessment = yield* Assessment
            const before = yield* factsOf(done.importId)
            yield* assessment.interveneOnEntry(
              f.t,
              before[0]!.entry,
              { kind: 'void', reason: '单独撤销' },
              f.principal(f.recorder),
            )
            const reversed = yield* reverse(f, done.importId, '整批撤回')
            const reasons = (yield* runSql(sql`
              select reason from entry_events
               where entry_id = ${before[0]!.entry} and kind = 'voided-by-staff'`)) as unknown as {
              rows: { reason: string }[]
            }
            // pressing it again finds nothing left, and says nothing
            const again = yield* reverse(f, done.importId, '再点一次')
            return {
              reversed,
              again,
              events: yield* eventsOf(done.importId),
              reasons: reasons.rows.map((row) => row.reason),
            }
          }),
        ),
      )
      expect(found.reversed.affectedCount).toBe(1)
      expect(found.events).toEqual([{ kind: 'reversed', reason: '整批撤回', affected: 1 }])
      // the one withdrawn on its own keeps its own reason, and only that
      expect(found.reasons).toEqual(['单独撤销'])
      expect(found.again.affectedCount).toBe(0)
    })

    it('closes an appeal the fact was carrying', async () => {
      const found = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const { f, done } = yield* importedPair('aih-appeal', { profile: APPEALABLE })
            const assessment = yield* Assessment
            const facts = yield* factsOf(done.importId)
            const appealed = yield* assessment.appealEntry(
              f.t,
              facts[0]!.entry,
              { reason: '当天我在校外实习' },
              f.principal(f.s1),
            )
            const reversed = yield* reverse(f, done.importId, '文件撤回')
            const round = one<{ state: string; outcome: string | null }>(
              yield* runSql(
                sql`select state, outcome from review_instances where id = ${appealed.id}`,
              ),
            )
            const cancelled = yield* runSql(sql`
              select kind from review_events where review_instance_id = ${appealed.id}
               and kind = 'cancelled-by-staff'`)
            return {
              reversed,
              round,
              cancelled: cancelled.rows.length,
              facts: yield* factsOf(done.importId),
            }
          }),
        ),
      )
      expect(found.reversed.affectedCount).toBe(2)
      expect(found.round).toEqual({ state: 'completed', outcome: 'cancelled' })
      expect(found.cancelled).toBe(1)
      expect(found.facts.map((one) => one.status)).toEqual(['voided', 'voided'])
    })

    it('leaves alone a correction recorded by hand afterwards', async () => {
      const found = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const { f, g, item, done } = yield* importedPair('aih-replacement')
            const assessment = yield* Assessment
            const facts = yield* factsOf(done.importId)
            yield* assessment.interveneOnEntry(
              f.t,
              facts[0]!.entry,
              { kind: 'void', reason: '录错了' },
              f.principal(f.recorder),
            )
            // Zhang San's fact, recorded again by hand: the same person and
            // the same question, and not the import's
            const corrected = yield* assessment.createEntry(
              f.t,
              { itemId: item.id, participantId: g.p1, payload: {}, note: '更正后的依据' },
              f.principal(f.recorder),
            )
            const reversed = yield* reverse(f, done.importId, '文件撤回')
            const standing = one<{ status: string }>(
              yield* runSql(sql`select status from entries where id = ${corrected.id}`),
            ).status
            return { reversed, standing }
          }),
        ),
      )
      // Li Si's, and only Li Si's
      expect(found.reversed.affectedCount).toBe(1)
      expect(found.standing).toBe('approved')
    })

    it('withdraws nothing when one of them may not be withdrawn', async () => {
      const found = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const { f, g, done } = yield* importedPair('aih-one-refused')
            // a supplementary phase that admits Zhang San and nobody else:
            // the row that may not be withdrawn comes after one that may
            yield* runSql(sql`
              insert into phase_participant_scopes (tenant_id, phase_id, participant_id)
              select tenant_id, id, ${g.p1} from batch_phases where batch_id = ${g.batch.id}`)
            const refused = yield* Effect.exit(reverse(f, done.importId, '文件撤回'))
            return {
              refused,
              facts: yield* factsOf(done.importId),
              events: yield* eventsOf(done.importId),
            }
          }),
        ),
      )
      expect(
        errorOf<{ issues: { rowNo: number; reason: string }[] }>(found.refused)?.issues,
      ).toEqual([expect.objectContaining({ rowNo: 3, reason: 'participant-out-of-scope' })])
      // Zhang San's fact could have been withdrawn, and was not
      expect(found.facts.map((one) => one.status)).toEqual(['approved', 'approved'])
      expect(found.events).toEqual([])
    })

    it('refuses once the phase no longer admits recording', async () => {
      const found = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const { f, g, done } = yield* importedPair('aih-closed')
            const assessment = yield* Assessment
            yield* runSql(sql`
              update batch_phases
                 set permission_profile = permission_profile - 'assessment.entry.record'
               where batch_id = ${g.batch.id}`)
            const detail = yield* assessment.getOfficeAct(
              f.t,
              g.batch.id,
              done.importId,
              'zh-CN',
              f.principal(f.recorder),
            )
            const refused = yield* Effect.exit(reverse(f, done.importId, '文件撤回'))
            return { detail, refused, facts: yield* factsOf(done.importId) }
          }),
        ),
      )
      // not offered, and refused when pressed anyway
      expect(found.detail.revoke.state).not.toBe('available')
      expect(
        errorOf<{ issues: { reason: string }[] }>(found.refused)?.issues.map((one) => one.reason),
      ).toEqual(['phase-closed', 'phase-closed'])
      expect(found.facts.map((one) => one.status)).toEqual(['approved', 'approved'])
    })

    it('refuses in an archived round', async () => {
      const found = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const { f, g, done } = yield* importedPair('aih-archived')
            yield* runSql(
              sql`update assessment_batches set status = 'archived' where id = ${g.batch.id}`,
            )
            const refused = yield* Effect.exit(reverse(f, done.importId, '文件撤回'))
            return { refused, facts: yield* factsOf(done.importId) }
          }),
        ),
      )
      expect(errorOf<{ _tag: string }>(found.refused)?._tag).toBe('ASSESSMENT_BATCH_READ_ONLY')
      expect(found.facts.map((one) => one.status)).toEqual(['approved', 'approved'])
    })

    it('keeps the record for a reader who no longer reaches everybody in it, and withholds the names', async () => {
      const found = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const { f, g, item, done } = yield* importedPair('aih-scope-lost')
            const assessment = yield* Assessment
            yield* runSql(sql`
              update batch_participants p
                 set assessment_anchor_node_id = moved.assessment_anchor_node_id,
                     anchor_path = moved.anchor_path
                from batch_participants moved
               where moved.id = ${g.p3} and p.id = ${g.p1}`)
            const refused = yield* Effect.exit(reverse(f, done.importId, '文件撤回'))
            // the import is still the round's history to them
            const detail = yield* assessment.getOfficeAct(
              f.t,
              g.batch.id,
              done.importId,
              'zh-CN',
              f.principal(f.recorder),
            )
            const source = yield* Effect.exit(
              assessment.describeAdministrativeImportSource(
                f.t,
                done.importId,
                f.principal(f.recorder),
              ),
            )
            const sourceAttachment = one<{ id: string }>(
              yield* runSql(sql`
              select source_attachment_id as id from administrative_entry_imports where id = ${done.importId}`),
            )
            const current = yield* assessment.getItem(f.t, item.id, f.principal(f.admin))
            const preview = yield* Effect.exit(
              assessment.previewAdministrativeImport(
                f.t,
                g.batch.id,
                {
                  itemId: item.id,
                  expectedItemRevisionId: current.currentRevision!.id,
                  attachmentId: sourceAttachment.id,
                },
                f.principal(f.recorder),
              ),
            )
            return { refused, detail, source, preview, facts: yield* factsOf(done.importId) }
          }),
        ),
      )
      expect(found.detail).toMatchObject({ many: 2, reached: 1, whole: false })
      // the names in it are not: one of them is now somebody else's
      expect(found.detail.people.map(({ name }) => name)).toEqual(['Li Si'])
      expect(found.detail.revoke.state).not.toBe('available')
      for (const exit of [found.source, found.preview]) {
        expect(errorOf<{ _tag: string }>(exit)?._tag).toBe('ACCESS_DENIED')
      }
      // the reversal names the row it cannot touch, and touches none
      const refusal = errorOf<{ _tag: string; issues: { rowNo: number; reason: string }[] }>(
        found.refused,
      )
      expect(refusal?._tag).toBe('ASSESSMENT_ADMINISTRATIVE_IMPORT_INVALID')
      expect(refusal?.issues).toEqual([
        expect.objectContaining({ rowNo: 2, reason: 'participant-out-of-scope' }),
      ])
      expect(found.facts.map((one) => one.status)).toEqual(['approved', 'approved'])
    })

    it('wants a reason', async () => {
      const found = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const { f, done } = yield* importedPair('aih-reason')
            const refused = yield* Effect.exit(reverse(f, done.importId, '   '))
            return { refused, facts: yield* factsOf(done.importId) }
          }),
        ),
      )
      expect(Exit.isFailure(found.refused)).toBe(true)
      expect(errorOf<{ reason: string }>(found.refused)?.reason).toBe('reason-required')
      expect(found.facts.map((one) => one.status)).toEqual(['approved', 'approved'])
    })
  })
})
