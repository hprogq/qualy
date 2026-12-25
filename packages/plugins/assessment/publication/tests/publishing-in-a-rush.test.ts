import { Effect } from 'effect'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { confirmed, decided, detailOf, drafted, ok, run, world } from './support/world.ts'

// What is published of a round is the round at a moment, and people do not
// stop filing and deciding because somebody publishes. Whatever was being
// written then is either in it or not, for good.

/** one for each of those writing, and for whoever publishes */
const CONNECTIONS = 8

describe.runIf(postgresAvailable)('a publication made in a rush', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('publication-rush')
  })
  afterAll(async () => {
    await db?.dispose()
  })

  it('is one moment of a round others are writing on all the while', async () => {
    const { taken, again, checked, done } = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const w = yield* world('pub-rush')
          const office = w.principal(w.users.office)
          let open = true
          let done = 0
          /** the same over and over, until every copy has been taken */
          const keeps = <E, R>(act: (round: number) => Effect.Effect<unknown, E, R>) =>
            Effect.gen(function* () {
              for (let round = 0; open; round += 1) {
                yield* act(round)
                done += 1
              }
            })
          let version = w.groupsVersion
          const begun = (yield* w.history.round(w.t, w.batchId)).begunAt!
          const writers = [
            // claims filed and approved, for several people at a time
            keeps(() => w.approved('zhang', w.items.race)),
            keeps(() => w.approved('namesake', w.items.service)),
            keeps(() => w.approved('wang', w.items.race)),
            // the office records something and takes it back
            keeps(() =>
              Effect.flatMap(w.recorded('zhao', w.items.offence), (entry) =>
                w.assessment.interveneOnEntry(
                  w.t,
                  entry,
                  { kind: 'void', reason: 'recorded for somebody else' },
                  office,
                ),
              ),
            ),
            // a ceiling goes up and down
            keeps((round) =>
              Effect.map(
                w.assessment.replaceScoreGroups(
                  w.t,
                  w.batchId,
                  {
                    groups: w.groupsNow.map((group) =>
                      group.name === 'Conduct'
                        ? { ...group, cap: round % 2 === 0 ? '2.00' : '5.00' }
                        : group,
                    ),
                    expectedVersion: version,
                    reason: 'as it was decided this minute',
                  },
                  w.admin,
                ),
                (saved) => {
                  version = saved.version
                },
              ),
            ),
            // and somebody leaves the roster and comes back
            keeps((round) =>
              round % 2 === 0
                ? w.assessment.removeParticipants(
                    w.t,
                    w.batchId,
                    {
                      whom: { participantIds: [w.participant('li')] },
                      reason: 'as the office was told',
                    },
                    w.admin,
                  )
                : w.assessment.readmitParticipants(
                    w.t,
                    w.batchId,
                    {
                      participantIds: [w.participant('li')],
                      reason: 'as the office was told',
                    },
                    w.admin,
                  ),
            ),
            // while somebody else publishes the round too, from its beginning
            keeps(() =>
              Effect.gen(function* () {
                const other = yield* drafted(w, 'Another', begun)
                yield* confirmed(w, other)
                yield* decided(w, other, { name: 'Another one' })
                yield* w.publications.deciding.end(w.t, other, 'it was the wrong one', w.admin)
              }),
            ),
          ]
          const held = (id: string) =>
            Effect.map(detailOf(w, id), ({ publication }) => ({
              asOf: publication.asOf,
              hash: publication.contentHash,
              people: publication.people,
            }))
          const publisher = Effect.gen(function* () {
            const taken: { readonly id: string; readonly asOf: number }[] = []
            for (let copy = 0; copy < 2; copy += 1) {
              // now, which is the end of the second that has begun; and that
              // moment once more, with whoever was writing then still at it
              const id = yield* drafted(w, `Copy ${String(copy)}`)
              const { asOf } = yield* held(id)
              taken.push({ id, asOf }, { id: yield* drafted(w, 'Once more', asOf), asOf })
            }
            open = false
            return taken
          })
          const [copies] = yield* Effect.all([publisher, ...writers], { concurrency: 'unbounded' })
          return {
            done,
            taken: yield* Effect.forEach(copies, ({ id }) => held(id)),
            checked: yield* Effect.forEach(copies, ({ id }) =>
              w.publications.making.check(w.t, id, w.admin),
            ),
            // the same moments once everything has long been written
            again: yield* Effect.forEach(copies, ({ asOf }) =>
              Effect.flatMap(drafted(w, 'Again', asOf), held),
            ),
          }
        }),
        CONNECTIONS,
      ),
    )
    expect(done).toBeGreaterThan(20)
    // one content for each moment, and another at the next
    expect(new Set(taken.map(({ asOf }) => asOf)).size).toBe(2)
    expect(new Set(taken.map(({ hash }) => hash)).size).toBe(2)
    expect(checked).toEqual(taken.map(() => ({ intact: true, frame: true, differences: [] })))
    expect(again).toEqual(taken)
  }, 60_000)
})
