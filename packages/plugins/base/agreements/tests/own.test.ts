import { Effect, Layer } from 'effect'
import { TestClock } from 'effect/testing'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Principal } from '@qualy/rbac-contract'
import {
  createTestContext,
  databaseFor,
  postgresAvailable,
  runSql,
} from '@qualy/plugin-database/testkit'
import { Entrances, entrancesLayer } from '@qualy/plugin-ui-registry/entrance'
import { literal } from '@qualy/text'
import { entities } from '../src/db/entities.ts'
import type { Agreement, Answer } from '../src/plugin.ts'
import { answersOf, covers } from '../src/server/index.ts'
import { dropExpired } from '../src/server/keeping.ts'
import { OwnAgreements, ownAgreements } from '../src/server/own.ts'

// What people are asked, what they said, and when they are asked again: with
// two things to say something to that are made up.

const TENANT = '01920000-0000-7000-8000-000000000001'
const person = (n: number): Principal => ({
  tenantId: TENANT,
  userId: `01920000-0000-7000-8000-0000000001${String(n).padStart(2, '0')}`,
  sessionId: 's',
})

/**
 * A thing somebody may say yes to, whose terms and reach a case changes as it
 * goes. With `needs` it goes on for whoever agreed to that much of it.
 */
const made = (code: string, order: number, needs?: readonly string[]) => {
  const terms = {
    conditions: ['sends:name'],
    concerned: new Set<string>(),
    needs,
    /** what it is to need from a day on, and the day */
    later: undefined as { readonly from: Date; readonly needs: readonly string[] } | undefined,
    /** the day the terms there are took effect */
    from: new Date(0),
  }
  const heard: string[] = []
  const agreement: Agreement = {
    code,
    name: literal(code),
    icon: 'box',
    order,
    bind: Effect.succeed({
      conditions: () => Effect.sync(() => terms.conditions),
      concerns: ({ userId }) => Effect.sync(() => terms.concerned.has(userId)),
      told: (_tenantId, _locale, agreed) =>
        Effect.sync(() => ({
          title: `Terms of ${code}`,
          says: 'what it does',
          facts: [
            { name: 'Sent', lines: terms.conditions.map((key) => ({ key, text: key })) },
            { name: 'Kept', lines: [{ key: null, text: 'a year' }] },
          ],
          declined: 'nothing is sent',
          ends: 'nothing more is sent',
          // whoever has agreed already is told of the change itself
          from: agreed.length > 0 ? (terms.later?.from ?? terms.from) : terms.from,
        })),
      ...(needs !== undefined && {
        suffices: (_tenantId: string, agreed: readonly string[]) =>
          Effect.sync(() => covers(agreed, terms.needs ?? [])),
        lapses: (_tenantId: string, agreed: readonly string[]) =>
          Effect.sync(() =>
            terms.later === undefined || covers(agreed, terms.later.needs)
              ? null
              : terms.later.from,
          ),
      }),
      answered: ({ userId }, answer) =>
        Effect.sync(() => void heard.push(`${userId.slice(-2)} ${answer}`)),
    }),
  }
  return { terms, heard, agreement }
}

describe.runIf(postgresAvailable)('what somebody is asked', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    db = await createTestContext('agreements-own')
  })
  afterAll(() => db?.dispose())

  const run = <A, E>(
    agreements: readonly Agreement[],
    effect: (own: OwnAgreements['Service']) => Effect.Effect<A, E, any>,
  ): Promise<A> =>
    Effect.runPromise(
      Effect.flatMap(OwnAgreements, effect).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.merge(
            ownAgreements(agreements.map((value) => ({ pluginId: 'test', value }))),
            TestClock.layer(),
          ).pipe(
            Layer.provideMerge(Layer.merge(databaseFor(db.url, { entities }), entrancesLayer)),
          ) as Layer.Layer<any>,
        ),
      ),
    )

  it('takes a code of its own for each', async () => {
    const one = made('things.read', 1).agreement
    const nothing = () => Effect.void
    await expect(run([one, made('things.read', 2).agreement], nothing)).rejects.toThrow(
      /declared by both/,
    )
    await expect(run([made('Things', 1).agreement], nothing)).rejects.toThrow(/is no code/)
  })

  it('is asked once, one thing after another, and only of whom it concerns', async () => {
    const [first, second] = [made('first.of-two', 1), made('second.of-two', 2)]
    const me = person(1)
    first.terms.concerned.add(me.userId)
    second.terms.concerned.add(me.userId)
    await run([second.agreement, first.agreement], (own) =>
      Effect.gen(function* () {
        expect(yield* own.due(me)).toBe(true)
        expect(yield* own.due(person(2))).toBe(false)
        // and before any other page
        const entrances = yield* Entrances
        expect(yield* entrances.of(me)).toBe('agreements/ask')
        expect(yield* entrances.of(person(2))).toBeNull()
        expect(yield* own.of(person(2), 'en-US')).toEqual([])

        const [one, two] = yield* own.of(me, 'en-US')
        expect([one!.code, two!.code]).toEqual(['first.of-two', 'second.of-two'])
        expect(one).toMatchObject({ answer: null, answeredAt: null, due: true })
        expect(one!.told).toMatchObject({
          title: 'Terms of first.of-two',
          says: 'what it does These terms have been in effect since January 1, 1970.',
          declined: 'nothing is sent',
        })
        // what is there from the beginning is not news to anybody
        expect(one!.told!.facts[0]!.lines).toEqual([{ text: 'sends:name', fresh: false }])

        const said = yield* own.answer(
          me,
          one!.code,
          { answer: 'agreed', digest: one!.told!.digest },
          'en-US',
        )
        expect(said).toMatchObject({ answer: 'agreed', due: false })
        expect(yield* own.due(me)).toBe(true)
        // saying no is an answer as well, and is not asked about again
        yield* own.answer(me, two!.code, { answer: 'declined' }, 'en-US')
        expect(yield* own.due(me)).toBe(false)
      }),
    )
    expect(first.heard).toEqual(['01 agreed'])
    expect(second.heard).toEqual(['01 declined'])
  })

  it('is asked again when it comes to mean more, and never for less', async () => {
    const one = made('grows.with-time', 1)
    const [yes, no] = [person(3), person(4)]
    for (const { userId } of [yes, no]) one.terms.concerned.add(userId)
    await run([one.agreement], (own) =>
      Effect.gen(function* () {
        const [asked] = yield* own.of(yes, 'zh-CN')
        const digest = asked!.told!.digest
        yield* own.answer(yes, one.agreement.code, { answer: 'agreed', digest }, 'zh-CN')
        yield* own.answer(no, one.agreement.code, { answer: 'declined' }, 'zh-CN')

        one.terms.conditions = ['sends:name', 'sends:history']
        for (const who of [yes, no]) {
          expect(yield* own.due(who)).toBe(true)
          const [again] = yield* own.of(who, 'zh-CN')
          // it is all or nothing where nobody says that less is enough, and
          // what has ended is asked about at once, of whoever had agreed
          expect(again).toMatchObject({ holds: false, due: true, lapsed: who === yes })
          // under the name it had, and with nothing more about it than that
          expect(again!.told).toMatchObject({
            title: 'Terms of grows.with-time',
            says: '我们更新了「grows.with-time」的使用协议，自 1970年1月1日起生效。',
            declined: 'nothing is sent',
          })
          expect(yield* own.lapsed(who)).toBe(who === yes)
          expect(again!.told!.facts[0]!.lines).toEqual([
            { text: 'sends:name', fresh: false },
            { text: 'sends:history', fresh: true },
          ])
          // and what is only said is never marked
          expect(again!.told!.facts[1]!.lines[0]!.fresh).toBe(false)
        }
        // nobody agrees to what they were not shown
        const stale = own.answer(yes, one.agreement.code, { answer: 'agreed', digest }, 'zh-CN')
        expect(yield* Effect.flip(stale)).toMatchObject({ _tag: 'AGREEMENT_CHANGED' })

        one.terms.conditions = []
        expect(yield* own.due(yes)).toBe(false)
      }),
    )
  })

  it('goes on as far as somebody agreed to it, where that is something by itself', async () => {
    const one = made('reads.more-by-now', 1, ['sends:name'])
    const me = person(9)
    const { code } = one.agreement
    one.terms.concerned.add(me.userId)
    await run([one.agreement], (own) =>
      Effect.gen(function* () {
        const asked = Effect.map(own.of(me, 'en-US'), ([found]) => found!)
        const digest = Effect.map(asked, ({ told }) => told!.digest)
        const say = (answer: Answer, shown?: string) =>
          own.answer(me, code, { answer, digest: shown }, 'en-US')
        const refused = (answer: Answer, shown?: string) => Effect.flip(say(answer, shown))
        const stands = Effect.map(answersOf(TENANT, code, [me.userId]), (all) => all.get(me.userId))

        // there is nothing to keep to for whoever agreed to nothing
        expect(yield* refused('kept', yield* digest)).toMatchObject({ _tag: 'AGREEMENT_CHANGED' })
        const before = yield* digest
        yield* say('agreed', before)

        one.terms.conditions = ['sends:name', 'sends:history']
        const keeps = 'Only what is new stays off. Everything else goes on.'
        expect(yield* asked).toMatchObject({
          answer: 'agreed',
          holds: true,
          due: true,
          told: { declined: keeps },
        })
        // it goes on, so there is no hurry about the rest
        expect(yield* own.lapsed(me)).toBe(false)
        // nor does anybody say no to what they were not shown
        expect(yield* refused('kept', before)).toMatchObject({ _tag: 'AGREEMENT_CHANGED' })
        expect(yield* say('kept', yield* digest)).toMatchObject({
          answer: 'kept',
          holds: true,
          due: false,
        })
        expect(yield* own.due(me)).toBe(false)
        expect(yield* stands).toMatchObject({
          answer: 'kept',
          shown: ['sends:name', 'sends:history'],
          agreed: ['sends:name'],
        })
        // what they did not agree to is still told from what they did
        const { says, declined, facts } = (yield* asked).told!
        expect(facts[0]!.lines.map(({ fresh }) => fresh)).toEqual([false, true])
        expect([says.startsWith('We have updated'), declined]).toEqual([true, keeps])

        yield* say('agreed', yield* digest)
        expect(yield* asked).toMatchObject({ answer: 'agreed', holds: true, due: false })
        const read = (yield* asked).told!
        expect(read.facts[0]!.lines[1]!.fresh).toBe(false)
        expect([read.says.startsWith('what it does'), read.declined]).toEqual([
          true,
          'nothing is sent',
        ])

        // and what does not go on without more is not kept
        one.terms.conditions = ['sends:name', 'sends:history', 'to:others']
        one.terms.needs = ['to:others']
        expect(yield* asked).toMatchObject({ answer: 'agreed', holds: false, due: true })
        expect(yield* own.lapsed(me)).toBe(true)
        expect(yield* refused('kept', yield* digest)).toMatchObject({ _tag: 'AGREEMENT_CHANGED' })
        expect(yield* say('declined')).toMatchObject({ answer: 'declined', holds: false })
        expect(yield* own.lapsed(me)).toBe(false)
      }),
    )
    // to keep to it is to change nothing
    expect(one.heard).toEqual(['09 agreed', '09 agreed', '09 declined'])
  })

  it('goes on by what they agreed to until the day that was named, and asks at once on it', async () => {
    const one = made('goes.over', 1, ['to:one'])
    const [early, late, no] = [person(11), person(12), person(13)]
    const { code } = one.agreement
    one.terms.conditions = ['to:one']
    for (const { userId } of [early, late, no]) one.terms.concerned.add(userId)
    await run([one.agreement], (own) =>
      Effect.gen(function* () {
        const asked = (who: Principal) => Effect.map(own.of(who, 'en-US'), ([found]) => found!)
        const say = (who: Principal, answer: Answer) =>
          Effect.flatMap(asked(who), ({ told }) =>
            own.answer(who, code, { answer, digest: told!.digest }, 'en-US'),
          )
        for (const who of [early, late, no]) yield* say(who, 'agreed')
        // said beforehand: the other one is to take over
        const from = new Date('2099-01-14T16:00:00.000Z')
        one.terms.conditions = ['to:one', 'to:other']
        one.terms.later = { from, needs: ['to:other'] }
        const on = 'They take effect on January 15, 2099.'
        for (const who of [early, late, no]) {
          expect(yield* asked(who)).toMatchObject({ holds: true, due: true, lapsed: false })
          expect((yield* asked(who)).told).toMatchObject({
            title: 'Terms of goes.over',
            says: `We have updated the terms of use of goes.over. ${on}`,
            // what they agreed to does not go on after that
            declined: 'nothing is sent',
          })
        }
        expect(yield* say(early, 'agreed')).toMatchObject({
          holds: true,
          due: false,
          told: { says: 'what it does These terms take effect on January 15, 2099.' },
        })
        expect(yield* say(no, 'kept')).toMatchObject({ holds: true, due: false })

        // the day has come
        one.terms.needs = ['to:other']
        one.terms.conditions = ['to:other']
        one.terms.later = undefined
        expect(yield* asked(early)).toMatchObject({ holds: true, due: false, lapsed: false })
        // whoever has not come in since is asked where they are
        expect(yield* asked(late)).toMatchObject({ holds: false, due: true, lapsed: true })
        // and whoever said no beforehand has said it
        expect(yield* asked(no)).toMatchObject({ holds: false, due: false, lapsed: false })
        for (const [who, at] of [
          [early, false],
          [late, true],
          [no, false],
        ] as const) {
          expect(yield* own.lapsed(who)).toBe(at)
        }
      }),
    )
  })

  it('can be taken back after it stopped concerning them, and not given', async () => {
    const one = made('gone.by-now', 1)
    const [had, never] = [person(5), person(6)]
    one.terms.concerned.add(had.userId)
    await run([one.agreement], (own) =>
      Effect.gen(function* () {
        const [asked] = yield* own.of(had, 'en-US')
        const digest = asked!.told!.digest
        yield* own.answer(had, one.agreement.code, { answer: 'agreed', digest }, 'en-US')
        one.terms.concerned.clear()
        expect(yield* own.of(had, 'en-US')).toMatchObject([
          { code: 'gone.by-now', told: null, answer: 'agreed', due: false, lapsed: false },
        ])
        const say = (who: Principal, answer: 'agreed' | 'declined') =>
          own.answer(who, one.agreement.code, { answer, digest }, 'en-US')
        expect(yield* say(had, 'declined')).toMatchObject({ answer: 'declined' })
        for (const [who, answer] of [
          [had, 'agreed'],
          [had, 'declined'],
          [never, 'declined'],
        ] as const) {
          expect(yield* Effect.flip(say(who, answer))).toMatchObject({
            _tag: 'AGREEMENT_UNAVAILABLE',
          })
        }
        const nothing = own.answer(had, 'no.such-thing', { answer: 'declined' }, 'en-US')
        expect(yield* Effect.flip(nothing)).toMatchObject({ _tag: 'AGREEMENT_UNAVAILABLE' })
      }),
    )
  })

  it('keeps what was said before for three years after it was changed', async () => {
    const one = made('kept.a-while', 1)
    const me = person(7)
    one.terms.concerned.add(me.userId)
    await run([one.agreement], (own) =>
      Effect.gen(function* () {
        const say = (answer: 'agreed' | 'declined', digest?: string) =>
          own.answer(me, one.agreement.code, { answer, digest }, 'en-US')
        const [asked] = yield* own.of(me, 'en-US')
        yield* TestClock.setTime(Date.UTC(2020, 0, 1))
        yield* say('agreed', asked!.told!.digest)
        yield* TestClock.setTime(Date.UTC(2024, 0, 1))
        yield* say('declined')
        const answers = runSql<{ answer: string }>(sql`
          select answer from agreement_answers
          where user_id = ${me.userId} order by id`).pipe(
          Effect.map(({ rows }) => rows.map(({ answer }) => answer)),
        )
        // six years after it was given, and two after it was taken back
        yield* TestClock.setTime(Date.UTC(2026, 0, 1))
        yield* dropExpired()
        expect(yield* answers).toEqual(['agreed', 'declined'])
        yield* TestClock.setTime(Date.UTC(2027, 1, 1))
        yield* dropExpired()
        expect(yield* answers).toEqual(['declined'])
        // and whoever has a use for it finds the last one
        const all = yield* answersOf(TENANT, one.agreement.code, [me.userId, person(8).userId])
        expect([...all].map(([who, { answer }]) => [who, answer])).toEqual([
          [me.userId, 'declined'],
        ])
      }),
    )
  })

  it('never drops what somebody agreed to while they do no more than keep to it', async () => {
    const one = made('kept.to-this-day', 1, ['sends:name'])
    const me = person(10)
    one.terms.concerned.add(me.userId)
    await run([one.agreement], (own) =>
      Effect.gen(function* () {
        const say = (year: number, answer: Answer) =>
          Effect.gen(function* () {
            yield* TestClock.setTime(Date.UTC(year, 0, 1))
            const [asked] = yield* own.of(me, 'en-US')
            yield* own.answer(
              me,
              one.agreement.code,
              { answer, digest: asked!.told!.digest },
              'en-US',
            )
          })
        const left = (year: number) =>
          Effect.gen(function* () {
            yield* TestClock.setTime(Date.UTC(year, 1, 1))
            yield* dropExpired()
            const { rows } = yield* runSql<{ answer: string; shown: number }>(sql`
              select answer, cardinality(conditions)::int as shown from agreement_answers
              where user_id = ${me.userId} order by id`)
            return rows.map(({ answer, shown }) => `${answer} ${shown}`)
          })
        yield* say(2020, 'agreed')
        one.terms.conditions = ['sends:name', 'sends:history']
        yield* say(2021, 'kept')
        one.terms.conditions = ['sends:name', 'sends:history', 'to:others']
        yield* say(2022, 'kept')
        expect(yield* left(2030)).toEqual(['agreed 1', 'kept 3'])
        // once they say something to all of it, that takes the place of both
        yield* say(2031, 'declined')
        expect(yield* left(2033)).toEqual(['agreed 1', 'kept 3', 'declined 3'])
        expect(yield* left(2034)).toEqual(['declined 3'])
      }),
    )
  })
})
