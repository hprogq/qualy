import { sql } from 'kysely'
import { Effect } from 'effect'
import { transaction } from '@qualy/plugin-database/server'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  confirmed,
  decided,
  detailOf,
  drafted,
  keptByDatabase,
  ok,
  refused,
  run,
  world,
} from './support/world.ts'

// A publication is what the round came to at a moment, and stays that.

describe.runIf(postgresAvailable)('the copy a publication is', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('publication-copy')
  })
  afterAll(async () => {
    await db?.dispose()
  })

  it('holds what everybody was reading then, whatever becomes of the round', async () => {
    const { live, first, later, names, figures, again, differences } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('pub-copy')
          const people = ['zhang', 'namesake', 'li', 'wang', 'zhao'] as const
          const live: Record<string, unknown> = {}
          for (const who of people) {
            const { mode: _, ...account } = yield* w.assessment.getParticipantResult(
              w.t,
              w.batchId,
              w.participant(who),
              w.admin,
            )
            live[who] = account
          }
          const id = yield* drafted(w)
          const { publication } = yield* detailOf(w, id)

          const accounts = () =>
            Effect.gen(function* () {
              const held: Record<string, unknown> = {}
              for (const who of people) {
                const { account } = yield* w.publications.reading.account(
                  w.t,
                  id,
                  w.participant(who),
                  w.admin,
                )
                held[who] = account.account
              }
              return held
            })
          const first = yield* accounts()
          yield* confirmed(w, id)

          // the round goes on: a claim is taken back, a ceiling moves, a
          // question is withdrawn, somebody is renamed
          yield* w.assessment.setEntryStatus(
            w.t,
            w.entries.zhangService,
            'voided',
            w.principal(w.users.zhang),
          )
          yield* w.assessment.replaceScoreGroups(
            w.t,
            w.batchId,
            {
              groups: w.groupsNow.map((group) =>
                group.name === 'Conduct' ? { ...group, cap: '2.00' } : group,
              ),
              expectedVersion: w.groupsVersion,
              reason: 'a lower ceiling',
            },
            w.admin,
          )
          yield* w.assessment.setItemStatus(
            w.t,
            w.items.race,
            { status: 'voided', reason: 'withdrawn' },
            w.admin,
          )
          yield* runSql(sql`update users set display_name = '张叁' where id = ${w.users.zhang}`)
          const later = yield* accounts()
          const checked = yield* w.publications.making.check(w.t, id, w.admin)
          const now = yield* w.publications.reading.differences(
            w.t,
            id,
            null,
            { page: 1, limit: 50 },
            w.admin,
          )
          const names = yield* w.publications.reading.accounts(
            w.t,
            id,
            { page: 1, limit: 50, sort: 'rank' },
            w.admin,
          )
          return {
            live,
            first,
            later,
            names: names.items.map((row) => [row.displayName, row.total, row.place, row.of]),
            figures: publication.round.figures,
            again: checked,
            differences: now.items.map(({ displayName, kind, from, to }) => [
              displayName,
              kind,
              from,
              to,
            ]),
          }
        }),
      ),
    )
    expect(first).toEqual(live)
    expect(later).toEqual(live)
    // worked out again from the record, it is still the same
    expect(again).toEqual({ intact: true, frame: true, differences: [] })
    expect(names).toEqual([
      ['张三', '7.00', 1, 5],
      ['张三', '3.00', 2, 5],
      ['李四', '3.00', 2, 5],
      ['王五', '1.00', 4, 5],
      ['赵六', '-0.50', 5, 5],
    ])
    expect(figures).toMatchObject({
      people: 5,
      highest: '7.00',
      lowest: '-0.50',
      mean: '2.70',
      median: '3.00',
      zero: 0,
      capped: 1,
      claims: { counted: 6, uncounted: 1, undecided: 1, unsent: 0 },
    })
    expect(figures.spread.reduce((sum, step) => sum + step.people, 0)).toBe(5)
    expect(differences).toEqual([
      ['张三', 'changed', '7.00', '2.00'],
      ['李四', 'changed', '3.00', '1.00'],
      ['张三', 'changed', '3.00', '1.00'],
    ])
  })

  it('can be taken as of any moment since the round began, and not twice differently', async () => {
    const { early, hashes, before, unbegun, totals } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('pub-moment')
          const { at: before } = yield* w.history.moment(w.t, w.batchId, null)
          yield* w.approved('li', w.items.service)
          const now = yield* drafted(w, 'Now')
          const then = yield* drafted(w, 'Then', before)
          const again = yield* drafted(w, 'Then again', before)
          const totals = yield* Effect.forEach([now, then], (id) =>
            Effect.map(
              w.publications.reading.account(w.t, id, w.participant('li'), w.admin),
              ({ account }) => account.total,
            ),
          )
          const hashes = yield* Effect.forEach([now, then, again], (id) =>
            Effect.map(detailOf(w, id), ({ publication }) => publication.contentHash),
          )
          return {
            totals,
            hashes,
            early: yield* refused(drafted(w, 'Early', Date.now() - 86_400_000)),
            before: yield* refused(drafted(w, 'Ahead', Date.now() + 86_400_000)),
            unbegun: yield* refused(
              Effect.gen(function* () {
                const later = yield* w.assessment.createBatch(
                  w.t,
                  {
                    name: 'Later',
                    materialRange: { start: '2026-03-01', end: '2026-09-01' },
                    import: { orgNodeIds: [w.units.root], userTypeIds: [] },
                  },
                  w.admin,
                )
                return yield* w.publications.making.make(
                  w.t,
                  later.id,
                  { name: 'None', asOf: null },
                  w.admin,
                )
              }),
            ),
          }
        }),
      ),
    )
    expect(totals).toEqual(['6.00', '3.00'])
    expect(hashes[1]).toBe(hashes[2])
    expect(hashes[0]).not.toBe(hashes[1])
    expect([early, before, unbegun]).toEqual([
      'before-round-began',
      'in-the-future',
      'round-not-begun',
    ])
  })

  it('is shown to nobody, and does not check out, once what is kept was tampered with', async () => {
    const { checked, shown, confirming } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('pub-tampered')
          const id = yield* drafted(w)
          // past the triggers, as whoever has the database in their hands could
          yield* transaction(
            Effect.gen(function* () {
              yield* runSql(sql`set local session_replication_role = replica`)
              yield* runSql(sql`
                update assessment_publication_accounts set total = 9
                 where publication_id = ${id} and participant_id = ${w.participant('li')}`)
            }),
          )
          const read = (who: 'li' | 'wang') =>
            Effect.map(
              Effect.exit(
                w.publications.showing.read(w.t, id, { as: w.participant(who) }, w.admin),
              ),
              ({ _tag }) => _tag,
            )
          return {
            checked: yield* w.publications.making.check(w.t, id, w.admin),
            confirming: yield* refused(confirmed(w, id)),
            shown: [yield* read('li'), yield* read('wang')],
          }
        }),
      ),
    )
    // the account itself still adds up; it is the total beside it that lies
    expect(checked).toEqual({ intact: false, frame: true, differences: [] })
    expect(confirming).toBe('does-not-check')
    expect(shown).toEqual(['Failure', 'Success'])
  })

  it('is not made of a round nobody is in', async () => {
    const nobody = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('pub-refused')
          for (const who of ['zhang', 'namesake', 'li', 'wang', 'zhao'] as const) {
            yield* w.assessment.setParticipantStatus(
              w.t,
              w.batchId,
              w.participant(who),
              'excluded',
              'left',
              w.admin,
            )
          }
          return yield* refused(drafted(w))
        }),
      ),
    )
    expect(nobody).toBe('nobody-in-round')
  })

  it('can be taken again while it is a draft, and never once it was confirmed', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('pub-remake')
          const { making, deciding } = w.publications
          const id = yield* drafted(w)
          const first = (yield* detailOf(w, id)).publication
          yield* decided(w, id, {
            audience: { ...first.audience, others: 'items', items: [w.items.race] },
          })
          yield* w.approved('wang', w.items.service)
          yield* making.remake(w.t, id, { asOf: null, contentHash: first.contentHash }, w.admin)
          const second = (yield* detailOf(w, id)).publication
          const stale = yield* refused(
            making.remake(w.t, id, { asOf: null, contentHash: first.contentHash }, w.admin),
          )
          const moved = yield* refused(
            making.confirm(
              w.t,
              id,
              { contentHash: first.contentHash, revision: second.revision },
              w.admin,
            ),
          )
          const undecided = yield* refused(
            making.confirm(
              w.t,
              id,
              { contentHash: second.contentHash, revision: second.revision - 1 },
              w.admin,
            ),
          )
          yield* confirmed(w, id)
          return {
            totals: [first.round.figures.claims.counted, second.round.figures.claims.counted],
            kept: second.audience,
            wanted: w.items.race,
            stale,
            moved,
            undecided,
            again: yield* refused(
              making.remake(w.t, id, { asOf: null, contentHash: second.contentHash }, w.admin),
            ),
            thrown: yield* refused(deciding.remove(w.t, id, w.admin)),
            twice: yield* refused(confirmed(w, id)),
            // whoever goes round the service is refused by the database
            held: yield* Effect.forEach(
              [
                sql`update assessment_publication_accounts set total = 100 where publication_id = ${id}`,
                sql`delete from assessment_publication_accounts where publication_id = ${id}`,
                sql`update assessment_publications set people = 4 where id = ${id}`,
                sql`delete from assessment_publications where id = ${id}`,
                sql`update assessment_publication_events set kind = 'made' where publication_id = ${id}`,
                sql`delete from assessment_publication_events where publication_id = ${id}`,
              ],
              keptByDatabase,
            ),
          }
        }),
      ),
    )
    expect(result.totals).toEqual([6, 7])
    // what was decided about the draft goes over to the next copy
    expect(result.kept).toMatchObject({ others: 'items', items: [result.wanted] })
    expect(result).toMatchObject({
      stale: 'ASSESSMENT_PUBLICATION_CHANGED',
      moved: 'ASSESSMENT_PUBLICATION_CHANGED',
      undecided: 'ASSESSMENT_PUBLICATION_CHANGED',
      again: 'confirmed',
      thrown: 'confirmed',
      twice: 'confirmed',
      held: [true, true, true, true, true, true],
    })
  })
})
