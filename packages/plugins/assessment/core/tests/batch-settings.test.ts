import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import { settingsChange } from '../src/batch/changes.ts'
import type { ReasonRow, ReasonRows } from '../src/batch/settings.ts'
import { OVERDUE_REASON, PRESET_REASONS } from '../src/review/reasons.ts'
import { Assessment } from '../src/server/index.ts'
import {
  decideReviewAtCurrentStage,
  errorOf,
  GATED,
  ok,
  refusalOf,
  run,
  runningBatch,
  seed,
  type Seeded,
} from './support/round.ts'

// The settings of a round as whoever runs it keeps them: the reasons a
// reviewer picks from, what has to be true before the round ends, and the
// record of what was changed.

const REVIEW_OPEN = [...GATED, 'assessment.review.process', 'assessment.review.escalate']

/** one claim filed and sent, by the first participant */
const filed = (f: Seeded, g: Effect.Success<ReturnType<typeof runningBatch>>) =>
  Effect.gen(function* () {
    const assessment = yield* Assessment
    const as = f.principal(f.s1)
    const entry = yield* assessment.createEntry(
      f.t,
      { itemId: g.item.id, participantId: g.p1, payload: {} },
      as,
    )
    return (yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', as))
      .currentReviewInstanceId!
  })

const named = (rows: ReasonRows, label: string) =>
  [...rows.reject, ...rows.escalate].find((one) => one.label === label)!

describe.runIf(postgresAvailable)('the reasons of a round', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    db = await createTestContext('assessment-batch-settings')
  })
  afterAll(async () => {
    await db?.dispose()
  })

  it('lists the product’s own, the round’s, and the one the system gives, each with its uses', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('bs-list')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          yield* assessment.addReviewReason(
            f.t,
            g.batch.id,
            // words are kept with single spaces, whatever was typed around them
            { act: 'reject', label: '  未加盖   公章 ' },
            admin,
          )
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            yield* filed(f, g),
            { decision: 'reject', reasonId: 'duplicate', comment: '已在另一条中提交' },
            f.principal(f.reviewer),
          )
          return yield* assessment.getBatchSettings(f.t, g.batch.id, admin)
        }),
      ),
    )
    const { reject, escalate } = result.reasons
    const shape = ({ id, ...one }: ReasonRow) => one
    expect(reject.slice(0, 8).map((one) => [one.id, one.kind, one.used, one.fixed])).toEqual(
      PRESET_REASONS.reject.map((one) => [
        one.id,
        'preset',
        one.id === 'duplicate' ? 1 : 0,
        one.id === 'other',
      ]),
    )
    expect(reject.slice(8).map(shape)).toEqual([
      { kind: 'custom', label: '未加盖 公章', enabled: true, used: 0, fixed: false },
      { kind: 'system', label: OVERDUE_REASON.label, enabled: true, used: 0, fixed: true },
    ])
    expect(escalate.map((one) => one.id)).toEqual(PRESET_REASONS.escalate.map((one) => one.id))
  })

  it('lets one of the round’s own be rephrased and taken away until somebody uses it', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('bs-own')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const at = [f.t, g.batch.id] as const
          const added = yield* assessment.addReviewReason(
            ...at,
            { act: 'reject', label: '未盖章' },
            admin,
          )
          const { id } = named(added, '未盖章')
          const renamed = yield* assessment.changeReviewReason(
            ...at,
            id,
            { label: '未加盖公章' },
            admin,
          )
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            yield* filed(f, g),
            { decision: 'reject', reasonId: id, comment: '请补盖公章' },
            f.principal(f.reviewer),
          )
          const refused = {
            rename: refusalOf(
              yield* Effect.exit(
                assessment.changeReviewReason(...at, id, { label: '印章缺失' }, admin),
              ),
            ),
            remove: refusalOf(yield* Effect.exit(assessment.removeReviewReason(...at, id, admin))),
          }
          const off = yield* assessment.changeReviewReason(...at, id, { enabled: false }, admin)
          const offered = (yield* assessment.getBatch(...at, admin)).reviewReasons.reject
          const spare = named(
            yield* assessment.addReviewReason(...at, { act: 'escalate', label: '涉及校外' }, admin),
            '涉及校外',
          )
          const gone = yield* assessment.removeReviewReason(...at, spare.id, admin)
          return { id, renamed, refused, off, offered, gone, spare }
        }),
      ),
    )
    // rephrased, it is the same reason
    expect(named(result.renamed, '未加盖公章').id).toBe(result.id)
    for (const refusal of Object.values(result.refused)) {
      expect(refusal).toMatchObject({
        _tag: 'ASSESSMENT_REVIEW_REASON_INVALID',
        reason: 'in-use',
      })
    }
    expect(named(result.off, '未加盖公章')).toMatchObject({ enabled: false, used: 1 })
    expect(result.offered.some((one) => one.id === result.id)).toBe(false)
    expect(result.gone.escalate.some((one) => one.id === result.spare.id)).toBe(false)
  })

  it('keeps the product’s words, the open reason and the round’s own names as they are', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('bs-rules')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const at = [f.t, g.batch.id] as const
          const why = <A, E>(act: Effect.Effect<A, E, never>) =>
            Effect.map(Effect.exit(act), (exit) => refusalOf(exit)?.reason ?? 'done')
          const add = (label: string, act: 'reject' | 'escalate' = 'reject') =>
            assessment.addReviewReason(...at, { act, label }, admin)
          return {
            rename: yield* why(
              assessment.changeReviewReason(...at, 'duplicate', { label: '重复' }, admin),
            ),
            remove: yield* why(assessment.removeReviewReason(...at, 'duplicate', admin)),
            open: yield* why(
              assessment.changeReviewReason(...at, 'other', { enabled: false }, admin),
            ),
            // switched off, the words of the product’s own are still taken
            off: yield* why(
              assessment.changeReviewReason(...at, 'duplicate', { enabled: false }, admin),
            ),
            taken: yield* why(add('与已有申报重复')),
            // and so are the system's, where it gives them
            system: yield* why(add(OVERDUE_REASON.label)),
            elsewhere: yield* why(add(OVERDUE_REASON.label, 'escalate')),
            blank: yield* why(add('   ')),
            unknown: yield* why(
              assessment.changeReviewReason(...at, 'nothing', { enabled: false }, admin),
            ),
            systemChanged: yield* why(
              assessment.changeReviewReason(...at, OVERDUE_REASON.id, { enabled: false }, admin),
            ),
            most: yield* Effect.gen(function* () {
              for (let n = PRESET_REASONS.reject.length; n < 30; n += 1) yield* add(`原因 ${n}`)
              return yield* why(add('再加一条'))
            }),
          }
        }),
      ),
    )
    expect(result).toEqual({
      rename: 'preset',
      remove: 'preset',
      open: 'always-offered',
      off: 'done',
      taken: 'taken',
      system: 'taken',
      elsewhere: 'done',
      blank: 'blank',
      unknown: 'not-found',
      systemChanged: 'not-found',
      most: 'too-many',
    })
  })

  it('is kept by whoever runs the round, while it runs', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('bs-who')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const at = [f.t, g.batch.id] as const
          const tagOf = <A, E>(act: Effect.Effect<A, E, never>) =>
            Effect.map(Effect.exit(act), (exit) => errorOf<{ _tag: string }>(exit)?._tag ?? 'done')
          const outsiders: Record<string, string> = {}
          for (const who of [f.reviewer, f.s1, f.recorder]) {
            const as = f.principal(who)
            outsiders[who] = [
              yield* tagOf(assessment.getBatchSettings(...at, as)),
              yield* tagOf(assessment.listBatchChanges(...at, { limit: 10 }, as)),
              yield* tagOf(assessment.addReviewReason(...at, { act: 'reject', label: '一条' }, as)),
              yield* tagOf(
                assessment.changeReviewReason(...at, 'duplicate', { enabled: false }, as),
              ),
              yield* tagOf(assessment.removeReviewReason(...at, 'duplicate', as)),
            ].join(' ')
          }
          // to its last stage and over: read still, changed no more
          const plan = yield* assessment.getPlan(...at, admin)
          yield* assessment.advancePhase(
            ...at,
            { to: plan.at(-1)!.id, force: true, reason: 'the round is over' },
            admin,
          )
          yield* assessment.setBatchStatus(...at, { status: 'archived' }, admin)
          return {
            outsiders,
            read: yield* tagOf(assessment.getBatchSettings(...at, admin)),
            add: yield* tagOf(
              assessment.addReviewReason(...at, { act: 'reject', label: '一条' }, admin),
            ),
            change: yield* tagOf(
              assessment.changeReviewReason(...at, 'duplicate', { enabled: false }, admin),
            ),
          }
        }),
      ),
    )
    for (const told of Object.values(result.outsiders)) {
      expect(new Set(told.split(' '))).toEqual(new Set(['ACCESS_DENIED']))
    }
    expect(result).toMatchObject({
      read: 'done',
      add: 'ASSESSMENT_BATCH_READ_ONLY',
      change: 'ASSESSMENT_BATCH_READ_ONLY',
    })
  })

  it('says where the round stands and what it still waits for', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('bs-standing')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const at = [f.t, g.batch.id] as const
          const instance = yield* filed(f, g)
          const waiting = yield* assessment.getBatchSettings(...at, admin)
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instance,
            { decision: 'approve' },
            f.principal(f.reviewer),
          )
          const plan = yield* assessment.getPlan(...at, admin)
          yield* assessment.advancePhase(
            ...at,
            { to: plan.at(-1)!.id, force: true, reason: 'everything is decided' },
            admin,
          )
          const ready = yield* assessment.getBatchSettings(...at, admin)
          yield* assessment.setBatchStatus(...at, { status: 'archived' }, admin)
          const over = yield* assessment.getBatchSettings(...at, admin)
          const draft = yield* assessment.createBatch(
            f.t,
            {
              name: 'Not begun',
              materialRange: { start: '2026-03-01', end: '2026-09-01' },
              import: { orgNodeIds: [f.root], userTypeIds: [f.studentType] },
            },
            admin,
          )
          return {
            waiting,
            ready,
            over,
            unbegun: yield* assessment.getBatchSettings(f.t, draft.id, admin),
          }
        }),
      ),
    )
    expect(result.waiting).toMatchObject({
      endedAt: null,
      stages: 2,
      ending: { lastStage: { name: 'archive', at: null, entered: false }, unsettled: 1 },
    })
    expect(result.waiting.created.by).not.toBeNull()
    expect(result.waiting.scheduledAt).not.toBeNull()
    expect(result.waiting.startsAt).not.toBeNull()
    expect(result.ready.ending).toMatchObject({ lastStage: { entered: true }, unsettled: 0 })
    expect(result.over.endedAt).not.toBeNull()
    expect(result.unbegun).toMatchObject({
      scheduledAt: null,
      startsAt: null,
      endedAt: null,
      stages: 0,
      ending: { lastStage: null, unsettled: 0 },
    })
  })

  it('tells what was changed, by whom, latest first and a page at a time', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('bs-changes')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const batch = yield* assessment.createBatch(
            f.t,
            {
              name: 'Round',
              materialRange: { start: '2026-03-01', end: '2026-09-01' },
              import: { orgNodeIds: [f.root], userTypeIds: [f.studentType] },
            },
            admin,
          )
          const at = [f.t, batch.id] as const
          yield* assessment.updateBatch(
            ...at,
            {
              name: 'The round',
              descriptionMd: 'Read me',
              materialRange: { start: '2026-02-01', end: '2026-09-01' },
            },
            admin,
          )
          // saved as it stood, nothing was changed
          yield* assessment.updateBatch(...at, { name: 'The round' }, admin)
          const own = named(
            yield* assessment.addReviewReason(...at, { act: 'reject', label: '未盖章' }, admin),
            '未盖章',
          )
          yield* assessment.changeReviewReason(
            ...at,
            own.id,
            { label: '未加盖公章', enabled: false },
            admin,
          )
          yield* assessment.removeReviewReason(...at, own.id, admin)
          const all = yield* assessment.listBatchChanges(...at, { limit: 20 }, admin)
          const pages: string[][] = []
          let cursor: string | undefined
          do {
            const page = yield* assessment.listBatchChanges(
              ...at,
              { limit: 2, ...(cursor === undefined ? {} : { cursor }) },
              admin,
            )
            pages.push(page.items.map((one) => one.id))
            cursor = page.nextCursor ?? undefined
          } while (cursor !== undefined)
          const tampered = yield* Effect.exit(
            assessment.listBatchChanges(...at, { limit: 2, cursor: 'nonsense' }, admin),
          )
          return { all, pages, tampered }
        }),
      ),
    )
    const reason = { of: 'reason', act: 'reject' }
    expect(result.all.items.map(({ act, edits }) => ({ act, edits }))).toEqual([
      { act: 'edited', edits: [{ ...reason, did: 'removed', label: '未加盖公章', was: null }] },
      {
        act: 'edited',
        edits: [
          { ...reason, did: 'renamed', label: '未加盖公章', was: '未盖章' },
          { ...reason, did: 'disabled', label: '未加盖公章', was: null },
        ],
      },
      { act: 'edited', edits: [{ ...reason, did: 'added', label: '未盖章', was: null }] },
      {
        act: 'edited',
        edits: [
          { of: 'name', from: 'Round', to: 'The round' },
          {
            of: 'range',
            from: { start: '2026-03-01', end: '2026-09-01' },
            to: { start: '2026-02-01', end: '2026-09-01' },
          },
          { of: 'description' },
        ],
      },
      { act: 'created', edits: [] },
    ])
    expect(new Set(result.all.items.map((one) => one.actorName)).size).toBe(1)
    expect(result.all.nextCursor).toBeNull()
    expect(result.pages.flat()).toEqual(result.all.items.map((one) => one.id))
    expect(result.pages.map((page) => page.length)).toEqual([2, 2, 1])
    expect(errorOf<{ _tag: string }>(result.tampered)?._tag).toBe('BAD_REQUEST')
  })

  it('tells how the round began, ended and began again, with the reason that was given', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('bs-lifecycle')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* runningBatch(f, { profile: REVIEW_OPEN })
          const at = [f.t, g.batch.id] as const
          const plan = yield* assessment.getPlan(...at, admin)
          yield* assessment.advancePhase(
            ...at,
            { to: plan.at(-1)!.id, force: true, reason: 'over' },
            admin,
          )
          yield* assessment.setBatchStatus(...at, { status: 'archived' }, admin)
          yield* assessment.setBatchStatus(
            ...at,
            {
              status: 'active',
              reason: 'some material was missed',
              phase: { displayName: 'More filing' },
              plannedEntryAt: null,
            },
            admin,
          )
          return yield* assessment.listBatchChanges(...at, { limit: 20 }, admin)
        }),
      ),
    )
    expect(result.items.map((one) => [one.act, one.reason])).toEqual([
      ['reopened', 'some material was missed'],
      ['ended', null],
      ['scheduled', null],
      ['created', null],
    ])
  })
})

describe('what a note says that the one before it did not', () => {
  const noted = (over: Record<string, unknown> = {}) => ({
    name: 'Round',
    description: null,
    range: '[2026-03-01,2026-09-01)',
    timezone: 'Asia/Shanghai',
    status: 'active',
    reviewReasons: {
      reject: [{ id: 'other', kind: 'preset', label: '其他原因', enabled: true }],
      escalate: [],
    },
    ...over,
  })

  it('has nothing to say of a change nobody made', () => {
    expect(settingsChange(noted(), noted())).toBeNull()
    // an empty description is no description
    expect(settingsChange(noted(), noted({ description: '' }))).toBeNull()
    // the words of the reasons becoming identities was the system's doing
    const words = noted({ reviewReasons: { reject: ['其他原因', '未盖章'], escalate: [] } })
    expect(settingsChange(words, noted())).toBeNull()
  })

  it('says what else changed where the round moved on in the same act', () => {
    expect(settingsChange(noted({ status: 'draft' }), noted({ timezone: 'UTC' }))).toEqual({
      act: 'scheduled',
      edits: [{ of: 'timezone', from: 'Asia/Shanghai', to: 'UTC' }],
    })
    expect(settingsChange(noted(), noted({ status: 'draft' }))?.act).toBe('unscheduled')
  })
})
