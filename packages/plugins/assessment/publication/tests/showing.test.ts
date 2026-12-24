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
  type World,
  world,
} from './support/world.ts'

// Who sees a publication, from when, and how much of whom.

const SELF = { as: null }
const page = { ...SELF, page: 1, limit: 50 }

const reads = (w: World, id: string, who: keyof World['users']) =>
  w.publications.showing.read(w.t, id, SELF, w.principal(w.users[who]))
const lists = (w: World, id: string, who: keyof World['users'], q?: string) =>
  w.publications.showing.people(w.t, id, { ...page, q }, w.principal(w.users[who]))
const told = (w: World, who: keyof World['users']) =>
  Effect.map(
    w.publications.showing.mine(w.t, w.batchId, w.principal(w.users[who])),
    ({ publications }) =>
      publications.map(({ publication, standing }) => [publication.name, standing.state]),
  )

describe.runIf(postgresAvailable)('what people see of a publication', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('publication-showing')
  })
  afterAll(async () => {
    await db?.dispose()
  })

  it('is nothing before it opens, their own result from then on, and others only while it is open', async () => {
    const seen = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('show-times')
          yield* w.schedule(w.stages.show, w.showAt)
          yield* w.schedule(w.stages.close, w.closeAt)
          const id = yield* drafted(w)
          const { publication } = yield* detailOf(w, id)
          yield* decided(w, id, {
            timing: { kind: 'stage', stageId: w.stages.show },
            audience: { ...publication.audience, others: 'total' },
          })
          const look = (who: keyof World['users']) =>
            Effect.gen(function* () {
              const own = yield* Effect.exit(reads(w, id, who))
              const others = yield* Effect.exit(lists(w, id, who))
              return [
                (yield* told(w, who)).map(([, state]) => state).join(),
                own._tag === 'Success' ? (own.value.mine?.account.total ?? 'not in it') : null,
                others._tag === 'Success' ? others.value.total : null,
              ]
            })
          const draft = yield* look('li')
          yield* confirmed(w, id)
          const days: Record<string, unknown> = {}
          for (const [name, when] of [
            ['the second before', w.showAt - 1],
            ['as the stage begins', w.showAt],
            ['the second before it ends', w.closeAt - 1],
            ['as it ends', w.closeAt],
          ] as const) {
            days[name] = yield* at(when, look('li'))
          }
          return {
            draft,
            days,
            // taken off the roster before the moment it shows
            gone: yield* at(w.showAt, look('gone')),
            // no part in the round at all
            stranger: yield* at(w.showAt, refused(reads(w, id, 'office'))),
            unlisted: yield* at(w.showAt, refused(told(w, 'office'))),
          }
        }),
      ),
    )
    expect(seen).toEqual({
      draft: ['', null, null],
      days: {
        'the second before': ['scheduled', null, null],
        'as the stage begins': ['open', '3.00', 5],
        'the second before it ends': ['open', '3.00', 5],
        'as it ends': ['ended', '3.00', null],
      },
      gone: ['open', 'not in it', null],
      stranger: 'ASSESSMENT_PUBLICATION_NOT_FOUND',
      unlisted: 'ACCESS_DENIED',
    })
  })

  it('goes as far as was decided, to whom it was decided, and no further', async () => {
    const { levels, narrowed, alone, searched, beyond, columns } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('show-levels')
          const id = yield* drafted(w)
          const { publication } = yield* detailOf(w, id)
          const { audience } = publication
          yield* decided(w, id, { audience: { ...audience, others: 'total' } })
          yield* confirmed(w, id)
          const rows = (who: keyof World['users'], q?: string) =>
            Effect.map(lists(w, id, who, q), ({ items }) =>
              items.map(({ displayName, tag, total, rank, values, self }) =>
                [displayName, tag, total, rank?.place ?? null, ...values, self ? 'self' : null]
                  .map((value) => value ?? '-')
                  .join(' '),
              ),
            )
          const levels: Record<string, readonly string[]> = {}
          levels['total'] = yield* rows('li')
          yield* decided(w, id, { audience: { ...audience, others: 'groups', ranks: true } })
          levels['groups'] = yield* rows('li')
          yield* decided(w, id, {
            audience: { ...audience, others: 'items', items: [w.items.race, w.items.service] },
          })
          levels['items'] = yield* rows('li')
          const columns = (yield* lists(w, id, 'li')).columns.map(({ name }) => name)
          // their own class, or their own college
          const within = (typeId: string) =>
            decided(w, id, {
              audience: {
                ...audience,
                others: 'total',
                within: typeId,
                ranks: true,
                rankWithin: typeId,
              },
            })
          yield* within(w.types.clazz)
          const narrowed = {
            'their class': yield* rows('li'),
            'the class beside it': yield* rows('wang'),
          }
          yield* within(w.types.college)
          return {
            levels,
            columns,
            narrowed: { ...narrowed, 'their college': yield* rows('wang') },
            searched: yield* rows('wang', '四'),
            // a unit named in the asking narrows what may be seen, and opens nothing
            beyond: yield* Effect.map(
              w.publications.showing.people(
                w.t,
                id,
                { ...page, unitId: w.units.classB1 },
                w.principal(w.users.wang),
              ),
              ({ total }) => total,
            ),
            alone: yield* Effect.gen(function* () {
              yield* decided(w, id, { audience: { ...audience, others: 'none' } })
              return yield* refused(lists(w, id, 'li'))
            }),
          }
        }),
      ),
    )
    // in the order of their units and names where no ranking was decided: a
    // list in the order of its results is a ranking
    expect(levels).toEqual({
      total: [
        '张三 0001 7.00 -',
        '张三 0002 3.00 -',
        '李四 - 3.00 - self',
        '王五 - 1.00 -',
        '赵六 - -0.50 -',
      ].map((row) => (row.endsWith('self') ? row : `${row} -`)),
      groups: [
        '张三 0001 7.00 1 5.00 2.00 -',
        '张三 0002 3.00 2 1.00 2.00 -',
        '李四 - 3.00 2 1.00 2.00 self',
        '王五 - 1.00 4 1.00 0.00 -',
        '赵六 - -0.50 5 -0.50 0.00 -',
      ],
      items: [
        '张三 0001 7.00 - 6.00 2.00 -',
        '张三 0002 3.00 - - 2.00 -',
        '李四 - 3.00 - - 2.00 self',
        '王五 - 1.00 - 0.00 - -',
        '赵六 - -0.50 - - - -',
      ],
    })
    expect(columns).toEqual(['Service', 'Race'])
    expect(narrowed).toEqual({
      'their class': ['张三 0001 7.00 1 -', '张三 0002 3.00 2 -', '李四 - 3.00 2 self'],
      'the class beside it': ['王五 - 1.00 1 self'],
      'their college': [
        '张三 0001 7.00 1 -',
        '张三 0002 3.00 2 -',
        '李四 - 3.00 2 -',
        '王五 - 1.00 4 self',
      ],
    })
    expect(searched).toEqual(['李四 - 3.00 2 -'])
    expect(beyond).toBe(0)
    expect(alone).toBe('ACCESS_DENIED')
  })

  it('gives a person the place on their own page that the list gives them', async () => {
    const { listed, own } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('show-places')
          const id = yield* drafted(w)
          const { publication } = yield* detailOf(w, id)
          const people = ['zhang', 'namesake', 'li', 'wang', 'zhao'] as const
          const listed: unknown[] = []
          const own: unknown[] = []
          // across the round and within units, with and without a group that
          // tells two equal totals apart
          for (const rankWithin of [null, w.types.clazz, w.types.college, w.types.school]) {
            for (const ties of [[], [w.groups.sports], [w.groups.conduct, w.groups.sports]]) {
              yield* decided(w, id, {
                audience: { ...publication.audience, ranks: true, rankWithin, ties },
              })
              const { items } = yield* w.publications.reading.accounts(
                w.t,
                id,
                { page: 1, limit: 50, sort: 'rank' },
                w.admin,
              )
              for (const who of people) {
                const participantId = w.participant(who)
                const row = items.find((one) => one.participantId === participantId)!
                listed.push([who, row.place, row.of])
                const { account } = yield* w.publications.reading.account(
                  w.t,
                  id,
                  participantId,
                  w.admin,
                )
                own.push([who, account.place, account.of])
              }
            }
          }
          return { listed, own }
        }),
      ),
    )
    expect(own).toEqual(listed)
    // and they were not all the same place
    expect(new Set(listed.map((one) => JSON.stringify(one))).size).toBeGreaterThan(8)
  })

  it('shows them their own claims as they were, and which are not that any more', async () => {
    const { mine, since, preview, peeked, previous } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('show-own')
          const id = yield* drafted(w)
          // whoever publishes can read it as one of them before it opens
          const preview = yield* w.publications.showing.read(
            w.t,
            id,
            { as: w.participant('wang') },
            w.admin,
          )
          const peeked = yield* refused(
            w.publications.showing.read(
              w.t,
              id,
              { as: w.participant('zhang') },
              w.principal(w.users.wang),
            ),
          )
          yield* confirmed(w, id)
          yield* w.judge(w.entries.waiting, { decision: 'approve' })
          const { mine } = yield* reads(w, id, 'wang')
          const next = yield* drafted(w, 'Second')
          yield* confirmed(w, next)
          const { mine: later } = yield* reads(w, next, 'wang')
          return {
            previous: [mine?.previous, later?.previous, later?.account.total],
            peeked,
            preview: [preview.standing.state, preview.mine?.account.total],
            mine: [
              mine?.account.total,
              mine?.account.claims.map(({ status }) => status).sort(),
              mine?.rank,
            ],
            since: mine?.since.map(({ itemTitle, was, is }) => [itemTitle, was, is]),
          }
        }),
      ),
    )
    expect(preview).toEqual(['draft', '1.00'])
    expect(peeked).toBe('ACCESS_DENIED')
    expect(mine).toEqual(['1.00', ['in_review', 'rejected'], null])
    expect(since).toEqual([['Race', 'in_review', 'approved']])
    // and the one after it, beside what they came to before
    expect(previous).toEqual([null, { name: 'First', total: '1.00' }, '3.00'])
  })
})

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
          const { making, deciding, reading } = w.publications
          const answers: Record<string, unknown> = {}
          for (const who of ['keeper', 'dean', 'office', 'zhang'] as const) {
            const as = w.principal(w.users[who])
            const list = { page: 1, limit: 50 }
            answers[who] = yield* Effect.forEach(
              [
                making.make(w.t, w.batchId, { name: 'Mine', asOf: null }, as),
                making.remake(w.t, id, { asOf: null, contentHash: '' }, as),
                making.check(w.t, id, as),
                making.confirm(w.t, id, { contentHash: '', revision: 1 }, as),
                deciding.change(w.t, id, 1, { name: 'Mine' }, as),
                deciding.withdraw(w.t, id, as),
                deciding.end(w.t, id, 'why', as),
                deciding.remove(w.t, id, as),
                reading.list(w.t, w.batchId, list, as),
                reading.detail(w.t, id, as),
                reading.accounts(w.t, id, { ...list, sort: 'rank' }, as),
                reading.account(w.t, id, w.participant('zhang'), as),
                reading.differences(w.t, id, null, list, as),
                reading.events(w.t, id, { limit: 10 }, as),
                w.publications.showing.read(w.t, id, { as: w.participant('zhang') }, as),
              ],
              (asked) => refused(asked as Effect.Effect<unknown, unknown, never>),
            )
          }
          return answers
        }),
      ),
    )
    const none = Array.from({ length: 15 }, () => 'ACCESS_DENIED')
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
          const unknown = yield* refused(
            decided(w, id, {
              audience: {
                others: 'items',
                items: [w.stages.show],
                within: null,
                ranks: false,
                rankWithin: null,
                ties: [],
              },
            }),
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
      unknown: 'audience-unknown',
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
            shown: (yield* reads(w, open, 'li')).mine?.account.total,
            others: yield* told(w, 'li'),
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
