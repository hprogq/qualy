import { Effect, Exit, Result } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { EXAMPLES_LIMIT_BYTES, PARAMETERS_LIMIT, SOURCE_LIMIT } from '../src/limits.ts'
import { FormulaLibrary } from '../src/server/library.ts'
import {
  createFormula,
  DOUBLED,
  draftedFormula,
  IDENTITY,
  ok,
  PARAMETERS,
  publish,
  refusalOf,
  restore,
  run,
  save,
  written,
  type Draft,
} from './support/library.ts'
import { holding, lockTenant, queuedBehind, untilWaiting } from './support/locks.ts'
import { one, seedFormulaFixture } from './support/stack.ts'

// A formula's life as one model: one draft that is edited, a revision left
// behind by every save that changed what could be published, and publications
// whose executable record is frozen for good while the name and notes on it
// stay the author's to rewrite. History never rewinds - restoring an earlier
// state appends a revision naming where it came from. How much of it a
// formula keeps is formula-retention.test.ts.

/** how many saved states a formula has */
const revisionsKept = (functionId: string) =>
  runSql(sql`
    select count(*)::int as n from assessment_formula_draft_revisions
     where function_id = ${functionId}`).pipe(Effect.map((result) => one<{ n: number }>(result).n))

describe.runIf(postgresAvailable)('a formula over its lifetime', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-formula-history')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  it.each(['save', 'restore', 'archive'] as const)(
    'refuses a queued %s after the authoring capability is withdrawn',
    async (action) => {
      const { f, id } = ok(
        await run(
          db.url,
          Effect.gen(function* () {
            const f = yield* seedFormulaFixture(`fh-revoked-${action}`)
            const { id } = yield* draftedFormula(
              f.principal(f.authorA),
              'Before',
              written('give 1'),
            )
            return { f, id }
          }),
        ),
      )
      const as = f.principal(f.authorA)
      const outcome = await queuedBehind(
        db,
        lockTenant(f.t),
        f.revokeAuthoring(f.authorA),
        Effect.gen(function* () {
          const library = yield* FormulaLibrary
          if (action === 'save') return yield* save(as, id, 2, written('give 2'))
          if (action === 'restore') {
            return yield* restore(as, id, 2, { kind: 'draft-revision', revisionNo: 1 })
          }
          return yield* library.setStatus(id, 'archived', as)
        }),
      )
      expect(refusalOf(outcome)?._tag).toBe('ACCESS_DENIED')
      expect(
        await db.row(
          'select draft_revision, draft_source, archived_at from assessment_formula_functions where id = $1',
          [id],
        ),
      ).toEqual({ draft_revision: 2, draft_source: 'give 1', archived_at: null })
    },
  )

  it('answers a save with the revision it wrote, whatever another window saves straight after', async () => {
    const { f, id } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fh-save-race')
          return { f, id: (yield* createFormula(f.principal(f.admin), '认定分值')).id }
        }),
      ),
    )
    const as = f.principal(f.admin)

    // Tab A's save is stopped twice on its way: at the tenant, before it
    // locks the formula, and then - the formula locked and written - at the
    // publications, which pruning the revisions reads before it commits.
    const tenant = await holding(db, lockTenant(f.t))
    const saving = run(db.url, save(as, id, 1, IDENTITY))
    await untilWaiting(db, 'select "id" from "tenants"')
    const versions = await holding(
      db,
      runSql(sql`lock table assessment_formula_versions in access exclusive mode`),
    )
    let other: Promise<unknown> = Promise.resolve()
    try {
      await tenant()
      await untilWaiting(db, 'delete from "assessment_formula_draft_revisions"')
      // Tab B saves the moment A lets the formula go: it reads A's revision 2
      // and writes 3, before A has said anything back.
      other = db.query(
        'update assessment_formula_functions set draft_revision = 3, draft_source = $1 where id = $2',
        [DOUBLED.source, id],
      )
      await untilWaiting(db, 'update assessment_formula_functions')
    } finally {
      await versions()
    }
    const saved = ok(await saving)
    await other

    // what A is told is what A wrote
    expect({ revision: saved.draftRevision, source: saved.draft.source }).toEqual({
      revision: 2,
      source: IDENTITY.source,
    })
    // so publishing what A saved meets B's revision and says so, and nothing is published
    const refused = refusalOf(await run(db.url, publish(as, id, saved.draftRevision, 'A 的版本')))
    expect(refused).toMatchObject({ _tag: 'ASSESSMENT_FORMULA_DRAFT_CONFLICT', draftRevision: 3 })
    expect(
      await db.row(
        'select count(*)::int as n from assessment_formula_versions where function_id = $1',
        [id],
      ),
    ).toEqual({ n: 0 })
  })

  it('starts empty, and leaves a revision only when what could be published moves', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fh-revisions')
          const library = yield* FormulaLibrary
          const as = f.principal(f.admin)
          const created = yield* createFormula(as, '认定分值')
          const saved = yield* save(as, created.id, 1, IDENTITY)
          // the same again, its keys in another order and a bound spelled
          // otherwise: no change
          const { value } = PARAMETERS.properties
          const repeated = yield* save(as, created.id, 2, {
            examples: [{ expected: '3', input: { value: '3' }, name: 'three' }],
            parameters: {
              ...PARAMETERS,
              properties: { value: { ...value, 'x-qualy-maximum': '10.00' } },
            },
            source: IDENTITY.source,
          })
          const renamed = yield* library.updateDraft(
            created.id,
            // a rename carries the words' own token, not the draft's
            { expectedDraftRevision: 2, expectedDetailsRevision: 1, name: '认定分值（校级）' },
            as,
          )
          const trail = (yield* runSql<{ action_code: string }>(sql`
            select action_code from audit_events
             where tenant_id = ${f.t} and target_id = ${created.id}
             order by occurred_at`)).rows
          // what a parameter is called is part of what could be published
          const reworded = yield* save(as, created.id, 2, {
            ...IDENTITY,
            parameters: { ...PARAMETERS, properties: { value: { ...value, title: '得分' } } },
          })
          return {
            created,
            saved,
            repeated,
            renamed,
            reworded,
            trail: trail.map((row) => row.action_code),
            revisions: yield* library.listHistory(created.id, {}, as),
            second: yield* library.getDraftRevision(created.id, 2, as),
            first: yield* library.getDraftRevision(created.id, 1, as),
          }
        }),
      ),
    )
    // nothing written in for the author
    expect(outcome.created).toMatchObject({
      draftRevision: 1,
      draft: { language: 'plain', source: '', examples: [], parameters: { properties: {} } },
    })
    expect(outcome.saved.draftRevision).toBe(2)
    expect(outcome.repeated.draftRevision).toBe(2)
    // a rename is not a revision
    expect(outcome.renamed).toMatchObject({ draftRevision: 2, name: '认定分值（校级）' })
    expect(outcome.reworded.draftRevision).toBe(3)
    expect(outcome.revisions.items.map((row) => [row.revisionNo, row.origin])).toEqual([
      [3, 'saved'],
      [2, 'saved'],
      [1, 'created'],
    ])
    expect(outcome.revisions.items[0]!.savedByName).toBe('Admin')
    expect(outcome.first.source).toBe('')
    expect(outcome.second).toMatchObject({ language: 'plain', ...IDENTITY })
    // the revision is the save's history; the trail keeps what leaves none
    expect(outcome.trail).toEqual([
      'assessment.formula.create',
      'assessment.formula.details.change',
    ])
  })

  it('tells of every state what it changed, and what was published from it', async () => {
    const { value } = PARAMETERS.properties
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fh-line')
          const library = yield* FormulaLibrary
          const as = f.principal(f.admin)
          const { id } = yield* draftedFormula(as, '认定分值')
          yield* publish(as, id, 2, '春季规则', '首次发布')
          yield* publish(as, id, 2, '春季规则').pipe(Effect.flip)
          yield* save(as, id, 2, {
            source: '# 说明\nwhen value is 3: give 6\ngive value\n# 完',
            parameters: {
              ...PARAMETERS,
              properties: { value: { ...value, title: '得分' }, more: { type: 'boolean' } },
              required: ['value', 'more'],
            },
            examples: [
              { name: 'three', input: { value: '3', more: true }, expected: '6' },
              { name: 'four', input: { value: '4', more: true }, expected: '4' },
            ],
          })
          yield* save(as, id, 3, IDENTITY)
          yield* restore(as, id, 4, { kind: 'draft-revision', revisionNo: 3 })
          return yield* library.listHistory(id, {}, as)
        }),
      ),
    )
    expect(outcome.nextCursor).toBeNull()
    expect(
      outcome.items.map(({ revisionNo, origin, changes, versions }) => ({
        revisionNo,
        origin,
        changes,
        versions: versions.map((one) => [one.releaseName, one.sharedCount, one.usedCount]),
      })),
    ).toEqual([
      {
        revisionNo: 5,
        origin: 'restored-from-draft',
        changes: {
          // both sides of the one line that stays
          code: 2,
          parameters: { added: 1, changed: 1, removed: 0 },
          parametersMoved: false,
          examples: { added: 1, changed: 1, removed: 0 },
        },
        versions: [],
      },
      {
        revisionNo: 4,
        origin: 'saved',
        changes: {
          code: 2,
          parameters: { added: 0, changed: 1, removed: 1 },
          parametersMoved: false,
          examples: { added: 0, changed: 1, removed: 1 },
        },
        versions: [],
      },
      {
        revisionNo: 3,
        origin: 'saved',
        changes: {
          code: 2,
          parameters: { added: 1, changed: 1, removed: 0 },
          parametersMoved: false,
          examples: { added: 1, changed: 1, removed: 0 },
        },
        versions: [],
      },
      {
        revisionNo: 2,
        origin: 'saved',
        changes: {
          code: 1,
          parameters: { added: 1, changed: 0, removed: 0 },
          parametersMoved: false,
          examples: { added: 1, changed: 0, removed: 0 },
        },
        versions: [['春季规则', 0, 0]],
      },
      // nothing came before it
      { revisionNo: 1, origin: 'created', changes: null, versions: [] },
    ])
  })

  it('publishes once per content, whatever the publication is called', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fh-release')
          const library = yield* FormulaLibrary
          const as = f.principal(f.admin)
          const { id } = yield* draftedFormula(as, '认定分值')
          const spring = yield* publish(as, id, 2, '2026 春季正式规则', '首次发布')
          // the very same request again: the publication that exists
          const retried = yield* publish(as, id, 2, '2026 春季正式规则', '首次发布')
          // the same formula under another name is NOT a second publication:
          // what a version executes is unchanged, and the name is a label
          // that can be rewritten on the one that exists
          const unchanged = yield* Effect.flip(publish(as, id, 2, '2026 春季正式规则（复核）'))
          const renamed = yield* library.updateVersionInfo(
            id,
            1,
            {
              expectedMetadataRevision: 1,
              releaseName: '2026 春季正式规则（复核）',
              releaseNotes: '补充口径说明',
            },
            as,
          )
          yield* save(as, id, 2, DOUBLED)
          const taken = yield* Effect.flip(publish(as, id, 3, '2026 春季正式规则（复核）'))
          yield* publish(as, id, 3, '2026 秋季正式规则')
          return {
            spring,
            retried,
            unchanged,
            renamed,
            taken,
            detail: yield* library.getFunction(id, as),
            listed: yield* library.listFunctions({}, as),
            frozen: yield* library.getVersion(id, 1, as),
            versions: yield* library.listVersions(id, {}, as),
            versionFirst: yield* library.listVersions(id, { limit: '1' }, as),
            versionLast: yield* library.listVersions(id, { limit: '1', page: '999' }, as),
          }
        }),
      ),
    )
    expect(outcome.detail.versionCount).toBe(2)
    expect(outcome.versionFirst).toMatchObject({ total: 2, page: 1, pageSize: 1 })
    expect(outcome.versionFirst.items.map((row) => row.versionNo)).toEqual([2])
    expect(outcome.versionLast).toMatchObject({ total: 2, page: 2, pageSize: 1 })
    expect(outcome.versionLast.items.map((row) => row.versionNo)).toEqual([1])
    expect(outcome.spring).toMatchObject({
      versionNo: 1,
      releaseName: '2026 春季正式规则',
      releaseNotes: '首次发布',
      publishedByName: 'Admin',
    })
    expect(outcome.retried.versionId).toBe(outcome.spring.versionId)
    expect(outcome.unchanged).toMatchObject({
      _tag: 'ASSESSMENT_FORMULA_VERSION_UNCHANGED',
      versionNo: 1,
    })
    // relabelling leaves the publication itself exactly where it was
    expect(outcome.renamed).toMatchObject({
      versionId: outcome.spring.versionId,
      versionNo: 1,
      releaseName: '2026 春季正式规则（复核）',
      releaseNotes: '补充口径说明',
      metadataRevision: 2,
      publishedBy: outcome.spring.publishedBy,
      publishedAt: outcome.spring.publishedAt,
    })
    expect(outcome.renamed.metadataUpdatedAt).not.toBeNull()
    expect(outcome.taken._tag).toBe('ASSESSMENT_FORMULA_RELEASE_NAME_TAKEN')
    expect(outcome.versions.items.map((row) => row.releaseName)).toEqual([
      '2026 秋季正式规则',
      '2026 春季正式规则（复核）',
    ])
    expect(outcome.listed.items[0]!.latestReleaseName).toBe('2026 秋季正式规则')
    // what was published says what it said then, whatever the draft says now
    expect(outcome.frozen).toMatchObject({ ...IDENTITY, program: outcome.spring.program })
  })

  it('restores an earlier state as a new revision, and never rewinds', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fh-restore')
          const library = yield* FormulaLibrary
          const as = f.principal(f.admin)
          const { id } = yield* draftedFormula(as, '认定分值')
          yield* publish(as, id, 2, '春季规则')
          yield* save(as, id, 2, { ...DOUBLED, examples: [] })
          const version = { kind: 'published-version', versionNo: 1 } as const
          const revision = (revisionNo: number) => ({ kind: 'draft-revision', revisionNo }) as const
          return {
            fromVersion: yield* restore(as, id, 3, version),
            // putting back what is already there is no change
            again: yield* restore(as, id, 4, version),
            fromDraft: yield* restore(as, id, 4, revision(3)),
            refusals: [
              yield* Effect.flip(restore(as, id, 4, revision(1))),
              yield* Effect.flip(restore(as, id, 5, { ...version, versionNo: 9 })),
              yield* Effect.flip(restore(as, id, 5, revision(99))),
            ].map(({ _tag }) => _tag),
            revisions: yield* library.listHistory(id, {}, as),
            version: yield* library.getVersion(id, 1, as),
          }
        }),
      ),
    )
    expect(outcome.fromVersion).toMatchObject({ draftRevision: 4, draft: IDENTITY })
    expect(outcome.again.draftRevision).toBe(4)
    expect(outcome.fromDraft).toMatchObject({
      draftRevision: 5,
      draft: { source: DOUBLED.source, examples: [] },
    })
    expect(outcome.refusals).toEqual([
      'ASSESSMENT_FORMULA_DRAFT_CONFLICT',
      'ASSESSMENT_FORMULA_VERSION_NOT_FOUND',
      'ASSESSMENT_FORMULA_DRAFT_REVISION_NOT_FOUND',
    ])
    expect(
      outcome.revisions.items.map((row) => ({
        no: row.revisionNo,
        origin: row.origin,
        version: row.sourceVersion,
        draft: row.sourceDraftRevisionNo,
      })),
    ).toEqual([
      { no: 5, origin: 'restored-from-draft', version: null, draft: 3 },
      {
        no: 4,
        origin: 'restored-from-version',
        version: { versionNo: 1, releaseName: '春季规则' },
        draft: null,
      },
      { no: 3, origin: 'saved', version: null, draft: null },
      { no: 2, origin: 'saved', version: null, draft: null },
      { no: 1, origin: 'created', version: null, draft: null },
    ])
    // the publication restored from is untouched
    expect(outcome.version).toMatchObject(IDENTITY)
  })

  it('relabels a publication without touching what it scores', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fh-relabel')
          const library = yield* FormulaLibrary
          const as = f.principal(f.admin)
          const { id } = yield* draftedFormula(as, '认定分值')
          const published = yield* publish(as, id, 2, '春季规侧')
          const relabel = (
            expectedMetadataRevision: number,
            releaseName: string,
            releaseNotes: string | null,
          ) =>
            library.updateVersionInfo(
              id,
              1,
              { expectedMetadataRevision, releaseName, releaseNotes },
              as,
            )
          const notes = '校级每小时 0.1 分，院级每小时 0.06 分'
          return {
            published,
            fixed: yield* relabel(1, '2026 春季规则', notes),
            // a second window holding the label as it was read before
            stale: yield* Effect.flip(relabel(1, '另一个名字', null)),
            // the same words again are not an act: no revision, no trail row
            again: yield* relabel(2, '2026 春季规则', notes),
            versions: (yield* library.listVersions(id, {}, as)).items,
            read: yield* library.getVersion(id, 1, as),
            trail: (yield* runSql(sql`
              select details from audit_events
               where tenant_id = ${f.t} and target_id = ${id}
                 and action_code = 'assessment.formula.version.info.change'`)).rows,
          }
        }),
      ),
    )
    const { releaseName, releaseNotes, metadataRevision } = outcome.fixed
    expect({ releaseName, releaseNotes, metadataRevision }).toEqual({
      releaseName: '2026 春季规则',
      releaseNotes: '校级每小时 0.1 分，院级每小时 0.06 分',
      metadataRevision: 2,
    })
    // the executable record is byte for byte what was proven
    const recorded = ({ published }: typeof outcome, it = published) => ({
      ...it,
      releaseName,
      releaseNotes,
      metadataRevision,
      metadataUpdatedAt: outcome.fixed.metadataUpdatedAt,
      metadataUpdatedBy: outcome.fixed.metadataUpdatedBy,
      metadataUpdatedByName: 'Admin',
    })
    expect(outcome.fixed).toEqual(recorded(outcome))
    expect(outcome.read).toEqual(outcome.fixed)
    expect(outcome.stale).toMatchObject({
      _tag: 'ASSESSMENT_FORMULA_VERSION_INFO_CONFLICT',
      metadataRevision: 2,
    })
    expect(outcome.again.metadataRevision).toBe(2)
    expect(outcome.trail).toMatchObject([
      {
        details: {
          versionNo: 1,
          changes: [
            { field: 'name', from: outcome.published.releaseName, to: '2026 春季规则' },
            { field: 'notes', from: null, to: '校级每小时 0.1 分，院级每小时 0.06 分' },
          ],
        },
      },
    ])
    // One publication, still: relabelling never mints a version. The list
    // hands back the revision it read, so relabelling twice from it does not
    // read as somebody else's change.
    expect(outcome.versions).toMatchObject([{ releaseName, metadataRevision: 2 }])
  })

  it('refuses a rename made against words somebody else already changed', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fh-details')
          const library = yield* FormulaLibrary
          const as = f.principal(f.admin)
          const created = yield* createFormula(as, '认定分值', { description: '原说明' })
          const rewrite = (
            expectedDetailsRevision: number,
            words: { readonly name?: string; readonly description?: string },
          ) =>
            library.updateDraft(
              created.id,
              { expectedDraftRevision: 1, expectedDetailsRevision, ...words },
              as,
            )
          return {
            created,
            // two windows, both holding what the formula said when they opened:
            // the second writes the description against the token it read,
            // which the rename has moved
            renamed: yield* rewrite(1, { name: '认定分值（修订）' }),
            stale: yield* Effect.flip(rewrite(1, { description: '新说明' })),
            // and succeeds once it carries the one that is current
            after: yield* rewrite(2, { description: '新说明' }),
            // saving the SOURCE is untouched by any of it: it has its own token
            saved: yield* save(as, created.id, 1, IDENTITY),
          }
        }),
      ),
    )
    expect(outcome.created.detailsRevision).toBe(1)
    // the rename did not move the draft: nothing that could be published changed
    expect(outcome.renamed).toMatchObject({
      name: '认定分值（修订）',
      detailsRevision: 2,
      draftRevision: 1,
    })
    expect(outcome.stale).toMatchObject({
      _tag: 'ASSESSMENT_FORMULA_DETAILS_CONFLICT',
      detailsRevision: 2,
    })
    // the words both windows wrote are both there, because neither was dropped
    expect(outcome.after).toMatchObject({
      name: '认定分值（修订）',
      description: '新说明',
      detailsRevision: 3,
    })
    // and the source save moved the draft revision and nothing else
    expect(outcome.saved).toMatchObject({ draftRevision: 2, detailsRevision: 3 })
  })

  it('holds what a snapshot keeps to its ceilings', async () => {
    const heavy = 'x'.repeat(Math.max(SOURCE_LIMIT, PARAMETERS_LIMIT, EXAMPLES_LIMIT_BYTES) + 1)
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fh-ceilings')
          const as = f.principal(f.admin)
          const { id } = yield* createFormula(as, '上限')
          const refused = (draft: Partial<Draft>) =>
            Effect.flip(save(as, id, 1, { ...IDENTITY, ...draft }))
          return {
            source: yield* refused({ source: heavy }),
            parameters: yield* refused({ parameters: { ...PARAMETERS, description: heavy } }),
            examples: yield* refused({
              examples: [{ name: 'heavy', input: { note: heavy }, expected: '1' }],
            }),
            kept: yield* revisionsKept(id),
          }
        }),
      ),
    )
    expect(outcome.source).toMatchObject({
      _tag: 'ASSESSMENT_FORMULA_SOURCE_TOO_LARGE',
      limit: SOURCE_LIMIT,
    })
    expect(outcome.parameters).toMatchObject({
      _tag: 'ASSESSMENT_FORMULA_PARAMETERS_INVALID',
      issues: [{ path: '', reason: 'parameters-too-large' }],
    })
    expect(outcome.examples).toMatchObject({
      _tag: 'ASSESSMENT_FORMULA_EXAMPLES_TOO_LARGE',
      limit: EXAMPLES_LIMIT_BYTES,
    })
    expect(outcome.kept).toBe(1)
  })

  it("draws every draft write from the author's allowance, and keeps nothing it refuses", async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fh-allowance')
          const as = f.principal(f.admin)
          const { id } = yield* createFormula(as, '频率')
          let revision = 1
          const refused: string[] = []
          for (let n = 0; n < 45; n += 1) {
            const saved = yield* Effect.result(save(as, id, revision, written(`give ${String(n)}`)))
            if (Result.isSuccess(saved)) revision = saved.success.draftRevision
            else refused.push(saved.failure._tag)
          }
          return {
            revision,
            refused,
            // a restore is a write of its own, however small the request
            restore: yield* Effect.flip(
              restore(as, id, revision, { kind: 'draft-revision', revisionNo: 1 }),
            ),
            kept: yield* revisionsKept(id),
            // the allowance is one person's: somebody else still writes
            other: yield* createFormula(f.principal(f.authorA), '别人'),
          }
        }),
      ),
    )
    // the creation took one: the burst is spent within the loop
    expect(outcome.revision).toBeGreaterThanOrEqual(40)
    expect(new Set(outcome.refused)).toEqual(new Set(['ASSESSMENT_FORMULA_AUTHORING_BUSY']))
    expect(outcome.restore._tag).toBe('ASSESSMENT_FORMULA_AUTHORING_BUSY')
    expect(outcome.kept).toBe(outcome.revision)
    expect(outcome.other.draftRevision).toBe(1)
  })

  it('reads the history on from where it stopped, whatever was saved meanwhile', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fh-paging')
          const library = yield* FormulaLibrary
          const as = f.principal(f.admin)
          const { id } = yield* createFormula(as, '分页')
          const { id: other } = yield* createFormula(as, '另一个')
          for (const n of [1, 2, 3, 4]) yield* save(as, id, n, written(`give ${String(n)}`))
          const first = yield* library.listHistory(id, { limit: '2' }, as)
          yield* save(as, id, 5, written('give 9'))
          const next = (cursor: string | null) =>
            library.listHistory(id, { limit: '2', cursor: cursor! }, as)
          const second = yield* next(first.nextCursor)
          return {
            pages: [first, second, yield* next(second.nextCursor)],
            elsewhere: yield* Effect.flip(
              library.listHistory(other, { cursor: first.nextCursor! }, as),
            ),
            forged: yield* Effect.flip(library.listHistory(id, { cursor: 'x' }, as)),
          }
        }),
      ),
    )
    expect(
      outcome.pages.map(({ items }) => items.map((row) => [row.revisionNo, row.changes?.code])),
    ).toEqual([
      [
        [5, 1],
        [4, 1],
      ],
      [
        [3, 1],
        [2, 1],
      ],
      [[1, undefined]],
    ])
    expect(outcome.pages[2]!.nextCursor).toBeNull()
    expect([outcome.elsewhere._tag, outcome.forged._tag]).toEqual(['BAD_REQUEST', 'BAD_REQUEST'])
  })

  it('leaves an archived formula readable, and takes no change to it', async () => {
    const outcome = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seedFormulaFixture('fh-archived')
          const library = yield* FormulaLibrary
          const as = f.principal(f.admin)
          const { id } = yield* draftedFormula(as, '归档')
          yield* publish(as, id, 2, 'first')
          yield* library.setStatus(id, 'archived', as)
          const refusals = [
            yield* Effect.flip(save(as, id, 2, DOUBLED)),
            yield* Effect.flip(publish(as, id, 2, 'second')),
            yield* Effect.flip(restore(as, id, 2, { kind: 'draft-revision', revisionNo: 1 })),
          ]
          return {
            refusals: refusals.map(({ _tag }) => _tag),
            read: yield* library.getVersion(id, 1, as),
            back: yield* library.setStatus(id, 'active', as),
            saved: yield* Effect.exit(save(as, id, 2, DOUBLED)),
          }
        }),
      ),
    )
    expect(new Set(outcome.refusals)).toEqual(new Set(['ASSESSMENT_FORMULA_FUNCTION_ARCHIVED']))
    expect(outcome.read.versionNo).toBe(1)
    expect(outcome.back.status).toBe('active')
    expect(Exit.isSuccess(outcome.saved)).toBe(true)
  })
})
