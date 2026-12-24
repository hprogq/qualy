import { Effect, Exit } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import { declarationDriver } from '../src/item/declaration.ts'
import { Assessment } from '../src/server/index.ts'
import { shapeOf } from './support/catalogs.ts'
import { draftBatch, seed, studentConfig, tagOf } from './support/item-saves.ts'
import { errorOf, ok, run } from './support/round.ts'

// A composition read before it is saved.

// What a calculator needs, answered before anything is saved (§9.8).
//
// A preview is a real compile against the batch under its lock, which is
// what makes it worth asking: the same refusal a save would give, at the
// moment somebody can still do something about it. What it must never do is
// let the caller decide what history this question has - the previous
// runtime identity comes from the item's own frozen plan, and an item the
// caller names that is not in this batch is simply not one.
describe.runIf(postgresAvailable)('previewing a calculator contract', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-scoring-preview')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  it('answers the contract and the form fields a binding could read', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('preview-contract')
          const assessment = yield* Assessment
          const { batch } = yield* draftBatch(f, 'Round')
          const constant = yield* assessment.previewScoring(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              formConfig: { required: ['certificate'] },
              calculator: { ref: 'fixed@1', config: { value: '3.00' } },
            },
            f.principal,
          )
          const typed = yield* assessment.previewScoring(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              formConfig: { required: ['certificate'] },
              calculator: { ref: 'two-fact-test@1', config: {} },
            },
            f.principal,
          )
          return { constant, typed }
        }),
      ),
    )

    // an amount nobody has to be asked for: a contract with no parameters
    expect(result.constant.calculator.ref).toBe('fixed@1')
    expect(Object.keys((result.constant.inputSchema as { properties: object }).properties)).toEqual(
      [],
    )
    // and one that does ask, named parameter by parameter
    expect(
      Object.keys((result.typed.inputSchema as { properties: object }).properties).sort(),
    ).toEqual(['level', 'ordinal'])
    expect(result.typed.calculator.contractHash).toBe('test:two-fact')
    // what the FORM offers a binding, from this driver reading this config
    expect(result.typed.bindableFields.map((field) => field.fieldId)).toContain('claimed-level')
  })

  it('compiles the value its own codec produced, never the one submitted', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('preview-codec')
          const assessment = yield* Assessment
          const { batch } = yield* draftBatch(f, 'Round')
          return yield* assessment.previewScoring(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              formConfig: {},
              // a key this calculator's schema does not admit, riding along
              calculator: { ref: 'shaped-test@1', config: { program: 'p', junk: 'x' } },
            },
            f.principal,
          )
        }),
      ),
    )

    // the calculator saw exactly what its schema admits: a decoder is
    // allowed to transform, so whatever it produced is what must run
    expect(result.calculator.contractHash).toBe(shapeOf({ program: 'p' }))
  })

  it('takes the previous binding from the question, not from whoever asked', async () => {
    const withdrawn = { program: 'prog-preview', onlyAsContinuation: true }
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('preview-continuation')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const other = yield* draftBatch(f, 'Other round')
          // bound while the program was still offered
          const item = yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: '续绑',
              scoreGroupId: groupId,
              maxEntries: 1,
              config: studentConfig({
                scoringConfig: {
                  version: 1,
                  calculator: { ref: 'stored-test@1', config: { program: 'prog-preview' } },
                  aggregator: { ref: 'sum@1', config: {} },
                  recognitions: {},
                  bindings: {},
                },
              }),
            },
            f.principal,
          )
          // the SAME program, bound in another round: only "not this
          // question" can stop it being read as this question's history
          const elsewhere = yield* assessment.createItem(
            f.tenant,
            other.batch.id,
            {
              itemType: 'evidence',
              title: '别处',
              scoreGroupId: other.groupId,
              maxEntries: 1,
              config: studentConfig({
                scoringConfig: {
                  version: 1,
                  calculator: { ref: 'stored-test@1', config: { program: 'prog-preview' } },
                  aggregator: { ref: 'sum@1', config: {} },
                  recognitions: {},
                  bindings: {},
                },
              }),
            },
            f.principal,
          )
          const preview = (itemId?: string) =>
            Effect.exit(
              assessment.previewScoring(
                f.tenant,
                batch.id,
                {
                  itemType: 'evidence',
                  formConfig: {},
                  calculator: { ref: 'stored-test@1', config: withdrawn },
                  ...(itemId === undefined ? {} : { itemId }),
                },
                f.principal,
              ),
            )
          return {
            continued: yield* preview(item.id),
            fresh: yield* preview(),
            foreign: yield* preview(elsewhere.id),
          }
        }),
      ),
    )

    // the question's own frozen identity carries it forward
    expect(Exit.isSuccess(result.continued)).toBe(true)
    // and without one, the same configuration is a new binding, refused by
    // the calculator's own present-day answer - the code it named, not a
    // generic unavailability
    const reasons = (exit: Exit.Exit<unknown, unknown>) =>
      (errorOf<{ issues?: readonly { reason: string }[] }>(exit)?.issues ?? []).map(
        (issue) => issue.reason,
      )
    expect(reasons(result.fresh)).toEqual(['test-program-not-bindable'])
    // a question of another round is not this question's history, and
    // naming one tells the caller nothing about whether it exists
    expect(reasons(result.foreign)).toEqual(['test-program-not-bindable'])
  })

  it('refuses arithmetic nobody installed rather than failing outright', async () => {
    const result = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('preview-unknown')
        const assessment = yield* Assessment
        const { batch } = yield* draftBatch(f, 'Round')
        return yield* assessment.previewScoring(
          f.tenant,
          batch.id,
          {
            itemType: 'evidence',
            formConfig: {},
            calculator: { ref: 'ghost@1', config: {} },
          },
          f.principal,
        )
      }),
    )

    // an answer, not a defect: the screen offers whatever the manifest
    // offers, and a stale one must not take the request down
    expect(tagOf(result)).toBe('ASSESSMENT_ITEM_CONFIG_INVALID')
    expect(
      (errorOf<{ issues?: readonly { reason: string }[] }>(result)?.issues ?? []).map(
        (issue) => issue.reason,
      ),
    ).toEqual(['calculator-not-installed'])
  })

  it('still names the parameters when its driver cannot read the form', async () => {
    // A question is composed by naming the arithmetic first: its parameters
    // are what the form is then built out of. So a form the driver cannot
    // read yet is reported, not refused - refusing it made the screen ask
    // for the parameters it needs in order to produce a legal form, and be
    // told to produce a legal form first.
    const preview = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('preview-form')
          const assessment = yield* Assessment
          const { batch } = yield* draftBatch(f, 'Round')
          return yield* assessment.previewScoring(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              // `required` is a list of names; a number is not a form
              formConfig: { required: 7 },
              calculator: { ref: 'fixed@1', config: { value: '1.00' } },
            },
            f.principal,
          )
        }),
      ),
    )

    expect(preview.calculator.ref).toBe('fixed@1')
    expect(preview.form.valid).toBe(false)
    expect(preview.form.issues.map((issue) => issue.path)).toEqual(['formConfig'])
    // nothing to bind against a form nobody can read
    expect(preview.bindableFields).toEqual([])
  })

  it('answers nobody who could not manage the round', async () => {
    const result = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('preview-authz')
        const assessment = yield* Assessment
        const { batch } = yield* draftBatch(f, 'Round')
        return yield* assessment.previewScoring(
          f.tenant,
          batch.id,
          {
            itemType: 'evidence',
            formConfig: {},
            calculator: { ref: 'fixed@1', config: { value: '1.00' } },
          },
          // the student on the roster, who administers nothing
          { tenantId: f.tenant, userId: f.student, sessionId: 's' },
        )
      }),
    )

    expect(tagOf(result)).toBe('ACCESS_DENIED')
  })
})

// The reading a save would get, with nothing written: the editor asks it as
// a composition settles, so a value outside its parameter or a
// determination nothing takes is said while it is still being typed.
describe.runIf(postgresAvailable)('reading a composition before it is saved', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-item-check')
  })

  afterAll(async () => {
    await db?.dispose()
  })

  const base = studentConfig()
  const composed = (over: Partial<Record<string, unknown>> = {}) => ({
    ...base,
    scoringConfig: {
      version: 1,
      calculator: { ref: 'two-fact-test@1', config: {} },
      aggregator: { ref: 'sum@1', config: {} },
      recognitions: [{ handle: 'lvl', label: '级别', refinement: null, defaultFromFieldId: null }],
      bindings: {
        level: { kind: 'recognition', handle: 'lvl' },
        ordinal: { kind: 'constant', value: 3 },
      },
      ...over,
    },
  })

  it('finds what a save would refuse, names a new determination by its handle, and writes nothing', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-check')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const ask = (config: unknown) =>
            assessment.checkItem(
              f.tenant,
              batch.id,
              { itemType: 'evidence', scoreGroupId: groupId, config: config as never },
              f.principal,
            )
          const sound = yield* ask(composed())
          const outside = yield* ask(
            composed({
              bindings: {
                level: { kind: 'recognition', handle: 'lvl' },
                ordinal: { kind: 'constant', value: 11 },
              },
            }),
          )
          const spare = yield* ask(
            composed({
              recognitions: [
                { handle: 'lvl', label: '级别', refinement: null, defaultFromFieldId: null },
                { handle: 'spare', label: '多余', refinement: null, defaultFromFieldId: null },
              ],
            }),
          )
          const written = yield* Effect.promise(() =>
            db.row<{ items: string }>(
              `select count(*)::text as items from assessment_items where batch_id = $1`,
              [batch.id],
            ),
          )
          return { sound, outside, spare, written }
        }),
      ),
    )

    expect(result.sound.issues).toEqual([])
    // the parameter takes 1 to 10: the fault is pinned on the binding that broke it
    expect(result.outside.issues).toEqual([
      { path: 'scoringConfig.bindings.ordinal', reason: 'constant-maximum' },
    ])
    // an id was never minted for it, so the handle is how the editor finds the row
    expect(
      result.spare.issues.map((issue) => ({ reason: issue.reason, handle: issue.handle })),
    ).toEqual([{ reason: 'recognition-unbound', handle: 'spare' }])
    expect(result.written.items).toBe('0')
  })

  it('answers nobody who could not manage the round', async () => {
    const result = await run(
      db.url,
      Effect.gen(function* () {
        const f = yield* seed('item-check-authz')
        const assessment = yield* Assessment
        const { batch, groupId } = yield* draftBatch(f, 'Round')
        return yield* assessment.checkItem(
          f.tenant,
          batch.id,
          { itemType: 'evidence', scoreGroupId: groupId, config: composed() },
          { tenantId: f.tenant, userId: f.student, sessionId: 's' },
        )
      }),
    )

    expect(tagOf(result)).toBe('ACCESS_DENIED')
  })
})

// A declaration is the press itself; its payload is empty. It used to store
// whatever arrived with the press, as large as the request, and serve it to
// every reviewer of the claim.
describe('a declaration', () => {
  const decode = (payload: unknown) =>
    Effect.runSyncExit(
      declarationDriver.decodePayload({}, payload, {
        materialRange: { start: '2026-03-01', end: '2026-09-01' },
      }),
    )

  it('reads the press as the empty claim it is', () => {
    expect(Exit.isSuccess(decode({}))).toBe(true)
    expect(Exit.isSuccess(decode(undefined))).toBe(true)
  })

  it('refuses anything sent along with it', () => {
    expect(Exit.isFailure(decode({ junk: 'x'.repeat(1000) }))).toBe(true)
    expect(Exit.isFailure(decode(['not', 'a', 'claim']))).toBe(true)
  })
})
