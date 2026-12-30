import { sql } from 'kysely'
import { Effect } from 'effect'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Audience } from '../src/audience.ts'
import type { PeopleQuery, PersonSeen, Reader } from '../src/server/showing.ts'
import {
  at,
  confirmed,
  decided,
  detailOf,
  drafted,
  keptByDatabase,
  ok,
  refused,
  run,
  type World,
  world,
} from './support/world.ts'

// Who sees a publication, from when, and how much of whom.

const OWN: Reader = { kind: 'own' }
type Who = keyof World['users']

const reads = (w: World, id: string, who: Who) =>
  w.publications.showing.read(w.t, id, OWN, w.principal(w.users[who]))
const lists = (w: World, id: string, who: Who, query: Partial<PeopleQuery> = {}) =>
  w.publications.showing.people(
    w.t,
    id,
    OWN,
    { page: 1, limit: 50, ...query },
    w.principal(w.users[who]),
  )
const told = (w: World, who: Who) =>
  Effect.map(
    w.publications.showing.mine(w.t, w.batchId, w.principal(w.users[who])),
    ({ publications }) => publications,
  )
/** the settings as they stand, with some of them otherwise */
const with_ = (w: World, id: string, change: Partial<Audience>) =>
  Effect.flatMap(detailOf(w, id), ({ publication }) =>
    decided(w, id, { audience: { ...publication.audience, ...change } }),
  )
/** a line of the list, as far as it says anything */
const line = ({ displayName, businessNo, tag, total, place, values, self }: PersonSeen) =>
  [businessNo, displayName, tag, total, place, ...values, self ? 'self' : null]
    .map((value) => value ?? '-')
    .join(' ')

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
          yield* decided(w, id, { timing: { kind: 'stage', stageId: w.stages.show } })
          yield* with_(w, id, { others: 'total' })
          const look = (who: Who) =>
            Effect.gen(function* () {
              const own = yield* Effect.exit(reads(w, id, who))
              const others = yield* Effect.exit(lists(w, id, who))
              return [
                (yield* told(w, who))
                  .map(({ standing, total }) => `${standing.state} ${total}`)
                  .join(),
                own._tag === 'Success' ? (own.value.mine?.account.total ?? 'not in it') : null,
                own._tag === 'Success' && own.value.list !== null,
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
      draft: ['', null, false, null],
      days: {
        'the second before': ['scheduled null', null, false, null],
        'as the stage begins': ['open 3.00', '3.00', true, 5],
        'the second before it ends': ['open 3.00', '3.00', true, 5],
        'as it ends': ['ended 3.00', '3.00', false, null],
      },
      gone: ['open null', 'not in it', false, null],
      stranger: 'ASSESSMENT_PUBLICATION_NOT_FOUND',
      unlisted: 'ACCESS_DENIED',
    })
  })

  it('is asked for again after it could not be read once', async () => {
    const read = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('show-again')
          const id = yield* drafted(w)
          yield* with_(w, id, { others: 'total' })
          yield* confirmed(w, id)
          const people = 'assessment_publication_accounts'
          const named = (from: string, to: string) =>
            runSql(sql.raw(`alter table ${from} rename to ${to}`))
          yield* named(people, 'away')
          const without = yield* Effect.exit(lists(w, id, 'li'))
          yield* named('away', people)
          return { without: without._tag, since: (yield* lists(w, id, 'li')).total }
        }),
      ),
    )
    expect(read).toEqual({ without: 'Failure', since: 5 })
  })

  it('is noted the first time somebody has their result before them, and never again', async () => {
    const seen = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('show-seen')
          const id = yield* drafted(w)
          const see = (who: Who) => w.publications.showing.see(w.t, id, w.principal(w.users[who]))
          const early = yield* refused(see('li'))
          yield* confirmed(w, id)
          const before = (yield* reads(w, id, 'li')).seenAt
          const first = yield* see('li')
          yield* Effect.sleep(20)
          const again = yield* see('li')
          const gone = yield* refused(see('gone'))
          return {
            early,
            before,
            again: again - first,
            read: (yield* reads(w, id, 'li')).seenAt === first,
            listed: (yield* told(w, 'li')).map(({ seenAt }) => seenAt === first),
            others: (yield* reads(w, id, 'wang')).seenAt,
            gone,
            kept: [
              yield* keptByDatabase(sql`
                update assessment_publication_views set seen_at = now() where publication_id = ${id}`),
              yield* keptByDatabase(sql`
                delete from assessment_publication_views where publication_id = ${id}`),
            ],
            many: (yield* detailOf(w, id)).seen,
          }
        }),
      ),
    )
    expect(seen).toEqual({
      early: 'ASSESSMENT_PUBLICATION_NOT_FOUND',
      before: null,
      again: 0,
      read: true,
      listed: [true],
      others: null,
      gone: 'ASSESSMENT_PUBLICATION_NOT_FOUND',
      kept: [true, true],
      many: 1,
    })
  })

  it('goes as far as was decided, to whom it was decided, and no further', async () => {
    const { levels, narrowed, alone, searched, beyond, columns, orders } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('show-levels')
          const id = yield* drafted(w)
          yield* with_(w, id, { others: 'total' })
          yield* confirmed(w, id)
          const rows = (who: Who, query: Partial<PeopleQuery> = {}) =>
            Effect.map(lists(w, id, who, query), ({ items }) => items.map(line))
          const list = () => Effect.map(reads(w, id, 'li'), (seen) => seen.list!)
          const levels: Record<string, readonly string[]> = {}
          levels['total'] = yield* rows('li')
          const orders = [(yield* list()).orders]
          yield* with_(w, id, { others: 'groups', numbers: true, order: 'number' })
          levels['groups'] = yield* rows('li')
          orders.push((yield* list()).orders)
          yield* with_(w, id, {
            others: 'items',
            items: [w.items.race, w.items.service],
            numbers: false,
            order: 'name',
          })
          levels['items'] = yield* rows('li')
          const columns = (yield* list()).columns.map(({ name }) => name)
          // their own class, or their own college
          const within = (typeId: string) => with_(w, id, { others: 'total', within: typeId })
          yield* within(w.types.clazz)
          const narrowed = {
            'their class': yield* rows('li'),
            'the class beside it': yield* rows('wang'),
          }
          yield* within(w.types.college)
          return {
            levels,
            columns,
            orders,
            narrowed: { ...narrowed, 'their college': yield* rows('wang') },
            searched: [
              yield* rows('wang', { q: '四' }),
              // a number is looked for only where numbers are told
              yield* rows('wang', { q: '20260003' }),
            ],
            // a unit named in the asking narrows what may be seen, and opens nothing
            beyond: (yield* lists(w, id, 'wang', { unitId: w.units.classB1 })).total,
            alone: yield* Effect.gen(function* () {
              yield* with_(w, id, { others: 'none' })
              return [yield* refused(lists(w, id, 'li')), (yield* reads(w, id, 'li')).list]
            }),
          }
        }),
      ),
    )
    // in the order of their names where no places are told: a list in the
    // order of its results is a ranking
    expect(levels).toEqual({
      total: [
        '- 李四 - 3.00 - self',
        '- 王五 - 1.00 - -',
        '- 张三 0001 7.00 - -',
        '- 张三 0002 3.00 - -',
        '- 赵六 - -0.50 - -',
      ],
      groups: [
        '20260001 张三 - 7.00 - 5.00 2.00 -',
        '20260002 张三 - 3.00 - 1.00 2.00 -',
        '20260003 李四 - 3.00 - 1.00 2.00 self',
        '20260004 王五 - 1.00 - 1.00 0.00 -',
        '20260005 赵六 - -0.50 - -0.50 0.00 -',
      ],
      items: [
        '- 李四 - 3.00 - - 2.00 self',
        '- 王五 - 1.00 - 0.00 - -',
        '- 张三 0001 7.00 - 6.00 2.00 -',
        '- 张三 0002 3.00 - - 2.00 -',
        '- 赵六 - -0.50 - - - -',
      ],
    })
    expect(columns).toEqual(['Service', 'Race'])
    expect(orders).toEqual([['name'], ['number', 'name']])
    expect(narrowed).toEqual({
      'their class': ['- 李四 - 3.00 - self', '- 张三 0001 7.00 - -', '- 张三 0002 3.00 - -'],
      'the class beside it': ['- 王五 - 1.00 - self'],
      'their college': [
        '- 李四 - 3.00 - -',
        '- 王五 - 1.00 - self',
        '- 张三 0001 7.00 - -',
        '- 张三 0002 3.00 - -',
      ],
    })
    expect(searched).toEqual([['- 李四 - 3.00 - -'], []])
    expect(beyond).toBe(0)
    expect(alone).toEqual(['ACCESS_DENIED', null])
  })

  it('breaks a tie by a group inside another where every main group is equal', async () => {
    const seen = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('show-nested')
          // both of them come to one of conduct and two of sports, by a race each
          const { groups } = yield* w.assessment.replaceScoreGroups(
            w.t,
            w.batchId,
            {
              groups: [
                ...w.groupsNow,
                { name: 'Cadres', parentGroupId: w.groups.sports, cap: null, floor: null },
              ],
              expectedVersion: w.groupsVersion,
              reason: 'cadres are counted by themselves',
            },
            w.admin,
          )
          const cadres = groups.find(({ name }) => name === 'Cadres')!.id
          const lead = yield* w.ask('Lead', 'evidence', cadres, '2.00', 'participant')
          yield* w.approved('wang', lead)
          const id = yield* drafted(w)
          const { publication } = yield* detailOf(w, id)
          const named = publication.round.groups.map(({ name }) => name)
          yield* with_(w, id, { ranks: [w.types.school], order: 'rank' })
          yield* confirmed(w, id)
          const places = Effect.gen(function* () {
            const of = (who: Who) =>
              Effect.map(reads(w, id, who), ({ mine }) => [
                mine!.account.total,
                mine!.places[0]!.place,
              ])
            return { li: yield* of('li'), wang: yield* of('wang') }
          })
          const shared = yield* places
          yield* with_(w, id, { ties: [w.groups.conduct, w.groups.sports] })
          const still = yield* places
          yield* with_(w, id, { ties: [w.groups.conduct, cadres, w.groups.sports] })
          return { named, shared, still, broken: yield* places }
        }),
      ),
    )
    expect(seen.named).toContain('Cadres')
    expect(seen.shared).toEqual({ li: ['3.00', 2], wang: ['3.00', 2] })
    expect(seen.still).toEqual(seen.shared)
    expect(seen.broken).toEqual({ li: ['3.00', 3], wang: ['3.00', 2] })
  })

  it('tells people their place in as many of their units as was decided, and lists each', async () => {
    const seen = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('show-places')
          const id = yield* drafted(w)
          const { levels } = yield* detailOf(w, id)
          yield* with_(w, id, {
            others: 'total',
            ranks: [w.types.clazz, w.types.college, w.types.school],
            order: 'rank',
          })
          yield* confirmed(w, id)
          const places = (who: Who) =>
            Effect.map(reads(w, id, who), ({ mine }) =>
              mine!.places.map(({ unit, place, of }) => [unit?.name, place, of]),
            )
          const list = (who: Who, level: string, query: Partial<PeopleQuery> = {}) =>
            Effect.map(
              lists(w, id, who, { level, ...query }),
              ({ items, own, parts, unitsOf }) => ({
                items: items.map(line),
                own: own === null ? null : line(own),
                parts: parts.map(({ name }) => name),
                unitsOf,
              }),
            )
          const answers = {
            levels: levels.map(({ id: level, units, least, most }) => [
              Object.entries(w.types).find(([, type]) => type === level)?.[0],
              units.length,
              least,
              most,
            ]),
            li: yield* places('li'),
            // the only one of their class and of their college: one place, told once
            zhao: yield* places('zhao'),
            college: yield* list('wang', w.types.college),
            // the page they are not on still says where they are
            pinned: yield* list('wang', w.types.school, { limit: 2 }),
            unknown: yield* refused(
              w.publications.showing.standing(
                w.t,
                id,
                OWN,
                w.units.classA1,
                w.principal(w.users.li),
              ),
            ),
            // five people are too few to say how they did
            standing: yield* w.publications.showing.standing(
              w.t,
              id,
              OWN,
              w.types.school,
              w.principal(w.users.li),
            ),
          }
          yield* with_(w, id, { ties: [w.groups.sports] })
          const broken = yield* places('namesake')
          // where the list stops at the class, a place in the college is still
          // counted among the college
          yield* with_(w, id, { within: w.types.clazz })
          return { ...answers, broken, stopped: yield* list('li', w.types.college) }
        }),
      ),
    )
    expect(seen.levels).toEqual([
      ['clazz', 3, 1, 3],
      ['college', 2, 1, 4],
      ['school', 1, 5, 5],
    ])
    expect(seen.li).toEqual([
      ['Class A1', 2, 3],
      ['College A', 2, 4],
      ['Root', 2, 5],
    ])
    expect(seen.zhao).toEqual([
      ['Class B1', 1, 1],
      ['Root', 5, 5],
    ])
    expect(seen.college).toEqual({
      items: [
        '- 张三 0001 7.00 1 -',
        '- 李四 - 3.00 2 -',
        '- 张三 0002 3.00 2 -',
        '- 王五 - 1.00 4 self',
      ],
      own: null,
      parts: ['Class A1', 'Class A2'],
      unitsOf: 'Class',
    })
    expect(seen.pinned).toMatchObject({
      items: ['- 张三 0001 7.00 1 -', '- 李四 - 3.00 2 -'],
      own: '- 王五 - 1.00 4 self',
      parts: ['Class A1', 'Class A2', 'Class B1'],
    })
    expect(seen.unknown).toBe('ACCESS_DENIED')
    expect(seen.standing).toEqual({ people: 5, rows: null })
    expect(seen.broken[0]).toEqual(['Class A1', 2, 3])
    expect(seen.stopped).toMatchObject({
      items: ['- 张三 0001 7.00 1 -', '- 李四 - 3.00 2 self', '- 张三 0002 3.00 2 -'],
      parts: [],
    })
  })

  it('says how somebody did among the others of a unit that is large enough', async () => {
    const { rows, people } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('show-standing')
          for (let n = 0; n < 6; n += 1) {
            yield* runSql(sql`
              insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
              select tenant_id, ${`Extra ${n}`}, user_type_id, primary_org_node_id
                from users where id = ${w.users.li}`)
          }
          const { rows: kinds } = yield* runSql<{ id: string }>(
            sql`select user_type_id as id from users where id = ${w.users.li}`,
          )
          yield* w.assessment.addParticipants(
            w.t,
            w.batchId,
            {
              units: [{ unitId: w.units.classA1, whole: true }],
              userTypeIds: [kinds[0]!.id],
            },
            w.admin,
          )
          const id = yield* drafted(w)
          yield* with_(w, id, { ranks: [w.types.college] })
          yield* confirmed(w, id)
          return yield* w.publications.showing.standing(
            w.t,
            id,
            OWN,
            w.types.college,
            w.principal(w.users.zhang),
          )
        }),
      ),
    )
    expect(people).toBe(10)
    // seven, three twice, one for wang and for each of the six who only have what everybody is granted
    expect(rows!.map(({ name, own, mean }) => [name, own, mean])).toEqual([
      ['', '7.00', '2.00'],
      ['Conduct', '5.00', '1.40'],
      ['Sports', '2.00', '0.60'],
    ])
    const [total] = rows!
    expect(total!.at).toBe(total!.bins.length - 1)
    expect([total!.bins[0], total!.bins.at(-1)]).toEqual([7, 1])
    expect(total!.bins.reduce((sum, many) => sum + many, 0)).toBe(10)
  })

  it('shows them their own claims as they were, and what has become of them since', async () => {
    const seen = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('show-own')
          const id = yield* drafted(w)
          // whoever publishes can read it as one of them before it opens
          const as = (who: Who, audience: Audience | null = null): Reader => ({
            kind: 'as',
            participantId: w.participant(who),
            audience,
          })
          const { showing } = w.publications
          const preview = yield* showing.read(w.t, id, as('wang'), w.admin)
          const { audience } = preview.publication
          // and with settings nobody has saved
          const tried = yield* showing.read(
            w.t,
            id,
            as('wang', { ...audience, others: 'total', ranks: [w.types.school], order: 'rank' }),
            w.admin,
          )
          const unknown = yield* refused(
            showing.read(w.t, id, as('wang', { ...audience, ranks: [w.batchId] }), w.admin),
          )
          const peeked = yield* refused(
            showing.read(w.t, id, as('zhang'), w.principal(w.users.wang)),
          )
          yield* confirmed(w, id)
          yield* w.judge(w.entries.waiting, { decision: 'approve' })
          const { mine } = yield* reads(w, id, 'wang')
          const next = yield* drafted(w, 'Second')
          yield* confirmed(w, next)
          const { mine: later } = yield* reads(w, next, 'wang')
          return {
            preview: [preview.standing.state, preview.mine?.account.total, preview.list],
            tried: [tried.list?.orders, tried.mine?.places.map(({ place, of }) => [place, of])],
            unknown,
            peeked,
            mine: [
              mine?.account.total,
              mine?.account.claims.map(({ status }) => status).sort(),
              mine?.places,
              mine?.previous,
            ],
            since: mine?.since.map(({ itemTitle, was, is, round }) => [itemTitle, was, is, round]),
            later: [later?.account.total, later?.previous],
            race: w.items.race,
            waiting: w.entries.waiting.id,
          }
        }),
      ),
    )
    expect(seen.preview).toEqual(['draft', '1.00', null])
    expect(seen.tried).toEqual([['rank', 'name'], [[4, 5]]])
    expect(seen.unknown).toBe('audience-unknown')
    expect(seen.peeked).toBe('ACCESS_DENIED')
    expect(seen.mine).toEqual(['1.00', ['in_review', 'rejected'], [], null])
    expect(seen.since).toEqual([['Race', 'in_review', 'approved', null]])
    // and the one after it, beside what they came to before
    expect(seen.later).toEqual([
      '3.00',
      {
        id: expect.any(String),
        name: 'First',
        total: '1.00',
        moves: [
          {
            entryId: seen.waiting,
            itemId: seen.race,
            from: null,
            to: '2.00',
            redetermined: true,
            status: 'approved',
            source: 'self',
            by: 'review',
          },
        ],
      },
    ])
  })
})
