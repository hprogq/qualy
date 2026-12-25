import { Effect } from 'effect'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  at,
  confirmed,
  decided,
  detailOf,
  drafted,
  HOUR,
  ok,
  refused,
  run,
  world,
} from './support/world.ts'

// What may be decided about a publication, by whom and until when.

/** a copy with all there is to be had */
const EVERYTHING = {
  unitId: null,
  unseen: false,
  ranks: true,
  numbers: true,
  units: true,
  groups: true,
  items: true,
  claims: true,
  seen: true,
  split: null,
}

describe.runIf(postgresAvailable)('what is decided about a publication', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('publication-deciding')
  })
  afterAll(async () => {
    await db?.dispose()
  })

  it('is decided by whoever administers the whole round and may publish it', async () => {
    const answers = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('decide-who')
          const id = yield* drafted(w)
          const { making, deciding, reading, checking, choosing, exporting, showing } =
            w.publications
          const preview = {
            kind: 'as' as const,
            participantId: w.participant('zhang'),
            audience: null,
          }
          const answers: Record<string, unknown> = {}
          for (const who of ['keeper', 'dean', 'office', 'zhang'] as const) {
            const as = w.principal(w.users[who])
            const list = { page: 1, limit: 50 }
            answers[who] = yield* Effect.forEach(
              [
                making.make(w.t, w.batchId, { name: 'Mine', asOf: null, like: null }, as),
                making.remake(w.t, id, { asOf: null, contentHash: '' }, as),
                making.check(w.t, id, as),
                making.confirm(w.t, id, { contentHash: '', revision: 1 }, as),
                deciding.change(w.t, id, 1, { name: 'Mine' }, as),
                deciding.withdraw(w.t, id, as),
                deciding.end(w.t, id, 'why', as),
                deciding.remove(w.t, id, as),
                reading.list(w.t, w.batchId, list, as),
                reading.detail(w.t, id, as),
                reading.units(w.t, id, undefined, as),
                reading.lies(w.t, id, undefined, as),
                reading.accounts(w.t, id, list, as),
                reading.contested(w.t, id, w.participant('zhang'), as),
                reading.events(w.t, id, { limit: 10 }, as),
                checking.checks(w.t, id, as),
                checking.since(w.t, id, as),
                checking.uncounted(w.t, id, list, as),
                checking.ties(w.t, id, list, as),
                checking.differences(w.t, id, 'now', list, as),
                choosing.span(w.t, w.batchId, as),
                choosing.counts(w.t, w.batchId, null, as),
                choosing.moved(w.t, w.batchId, Date.now() - 1000, as),
                exporting.write(w.t, id, EVERYTHING, 'en-US', as),
                showing.read(w.t, id, preview, as),
                showing.standing(w.t, id, preview, w.types.clazz, as),
                showing.people(w.t, id, preview, list, as),
              ],
              (asked) => refused(asked as Effect.Effect<unknown, unknown, never>),
            )
          }
          return answers
        }),
      ),
    )
    const none = Array.from({ length: 27 }, () => 'ACCESS_DENIED')
    expect(answers).toEqual({ keeper: none, dean: none, office: none, zhang: none })
  })

  it('may change for as long as it matters, and is kept with what it was', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('decide-what')
          const { deciding, reading } = w.publications
          const id = yield* drafted(w)
          const now = Date.now()
          const timing = (opensAt: number | null, closesAt: number | null) => ({
            timing: { kind: 'times' as const, opensAt, closesAt },
          })
          const stale = yield* refused(deciding.change(w.t, id, 7, { name: 'Late' }, w.admin))
          const { audience } = (yield* detailOf(w, id)).publication
          const unknown = yield* Effect.forEach(
            [
              { ...audience, items: [w.stages.show] },
              { ...audience, within: w.units.classA1 },
              { ...audience, ranks: [w.types.clazz, w.types.clazz] },
              // a tie is broken by what the results are divided into
              { ...audience, ties: [w.groups.sheet] },
              // and a list is in no order its reader is not told
              { ...audience, order: 'rank' as const },
              { ...audience, order: 'number' as const },
            ],
            (one) => refused(decided(w, id, { audience: one })),
          )
          yield* decided(w, id, timing(now + HOUR, now + 2 * HOUR))
          yield* confirmed(w, id)
          // nobody has seen it: it may go back, and be decided anew
          yield* deciding.withdraw(w.t, id, w.admin)
          yield* deciding.withdraw(w.t, id, w.admin)
          const back = (yield* detailOf(w, id)).standing.state
          yield* confirmed(w, id)

          const open = <A, E, R>(effect: Effect.Effect<A, E, R>) => at(now + HOUR, effect)
          const opened = {
            withdrawn: yield* open(refused(deciding.withdraw(w.t, id, w.admin))),
            followed: yield* open(
              refused(decided(w, id, { timing: { kind: 'stage', stageId: w.stages.close } })),
            ),
          }
          // the opening it had stays, whatever is said about it now
          yield* open(decided(w, id, timing(now, now + 3 * HOUR)))
          const { standing } = yield* open(detailOf(w, id))
          yield* open(deciding.end(w.t, id, 'a mistake in the rules', w.admin))
          const over = (yield* open(detailOf(w, id))).standing
          const after = {
            again: yield* open(refused(deciding.end(w.t, id, 'once more', w.admin))),
            timed: yield* open(refused(decided(w, id, timing(now, null)))),
          }
          // what people are told may still be put right
          yield* open(decided(w, id, { notes: 'see the next one' }))
          const events = yield* reading.events(w.t, id, { limit: 50 }, w.admin)
          return {
            stale,
            unknown,
            back,
            opened,
            times: [standing.opensAt === now + HOUR, standing.closesAt === now + 3 * HOUR],
            over: [over.state, over.closedBy],
            after,
            kinds: events.map(({ kind }) => kind).reverse(),
            by: new Set(events.map(({ actorName }) => actorName)),
            last: events[0]!.details,
          }
        }),
      ),
    )
    expect(result).toEqual({
      stale: 'ASSESSMENT_PUBLICATION_CHANGED',
      unknown: Array.from({ length: 6 }, () => 'audience-unknown'),
      back: 'draft',
      opened: { withdrawn: 'opened', followed: 'opened' },
      times: [true, true],
      over: ['ended', 'hand'],
      after: { again: 'ended', timed: 'ended' },
      kinds: [
        'made',
        'changed',
        'confirmed',
        'withdrawn',
        'confirmed',
        'changed',
        'ended',
        'changed',
      ],
      by: new Set(['Admin']),
      last: { notes: { from: '', to: 'see the next one' } },
    })
  })

  it('lets the next one take the place of the one that is open', async () => {
    const { before, after, replaces } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('decide-next')
          const first = yield* drafted(w, 'First')
          yield* confirmed(w, first)
          const second = yield* drafted(w, 'Second')
          const states = (names: readonly string[]) =>
            Effect.forEach(names, (id) =>
              Effect.map(detailOf(w, id), ({ standing }) => [standing.state, standing.closedBy]),
            )
          const before = yield* states([first, second])
          const { replaces } = yield* detailOf(w, second)
          yield* confirmed(w, second)
          const after = yield* states([first, second])
          return { before, after, replaces }
        }),
      ),
    )
    expect(before).toEqual([
      ['open', null],
      ['draft', null],
    ])
    expect(replaces).toMatchObject({ name: 'First' })
    expect(after).toEqual([
      ['ended', 'next'],
      ['open', null],
    ])
  })

  it('is over with the round: nothing new is made of an archived one, and what is shown stays', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('decide-archived')
          const { making } = w.publications
          const draft = yield* drafted(w, 'Draft')
          const open = yield* drafted(w, 'Open')
          yield* confirmed(w, open)
          yield* w.judge(w.entries.waiting, { decision: 'approve' })
          for (const to of [w.stages.show, w.stages.close]) {
            yield* w.schedule(to, Date.now() + HOUR)
            yield* w.assessment.advancePhase(
              w.t,
              w.batchId,
              { to, force: true, reason: 'the suite moves on' },
              w.admin,
            )
          }
          yield* w.assessment.setBatchStatus(w.t, w.batchId, { status: 'archived' }, w.admin)
          const { publication } = yield* detailOf(w, draft)
          const { canMake } = yield* w.publications.reading.list(
            w.t,
            w.batchId,
            { page: 1, limit: 10 },
            w.admin,
          )
          return {
            canMake,
            made: yield* refused(drafted(w, 'Late')),
            remade: yield* refused(
              making.remake(
                w.t,
                draft,
                { asOf: null, contentHash: publication.contentHash },
                w.admin,
              ),
            ),
            confirmed: yield* refused(confirmed(w, draft)),
            shown: (yield* w.publications.showing.read(
              w.t,
              open,
              { kind: 'own' },
              w.principal(w.users.li),
            )).mine?.account.total,
            others: yield* Effect.map(
              w.publications.showing.mine(w.t, w.batchId, w.principal(w.users.li)),
              ({ publications }) =>
                publications.map(({ publication, standing }) => [publication.name, standing.state]),
            ),
          }
        }),
      ),
    )
    expect(result).toEqual({
      canMake: false,
      made: 'round-archived',
      remade: 'round-archived',
      confirmed: 'round-archived',
      shown: '3.00',
      others: [['Open', 'open']],
    })
  })
})
