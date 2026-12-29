import { createHash } from 'node:crypto'
import { Clock, Context, Effect, Layer } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { transaction, withDatabase, type Orm } from '@qualy/plugin-database/server'
import { Entrances } from '@qualy/plugin-ui-registry/entrance'
import type { Principal } from '@qualy/rbac-contract'
import { effectiveDay, render, text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import type { OwnAgreement } from '../api.ts'
import { AgreementChanged, AgreementUnavailable } from '../errors.ts'
import { ASK_PAGE } from '../pages.ts'
import type { Agreement, AgreementSide, AgreementTold, Answer } from '../plugin.ts'
import { answerOf, covers, type Standing, writeAnswer } from './db.ts'

// What one person is asked and what they said, and nobody else's: whoever
// has a use for an answer reads it for itself (./index.ts).

export class OwnAgreements extends Context.Service<
  OwnAgreements,
  {
    /** everything that concerns somebody, or did when they answered */
    readonly of: (as: Principal, locale: SupportedLocale) => Effect.Effect<readonly OwnAgreement[]>
    /** whether there is anything to ask them, once they come in */
    readonly due: (as: Principal) => Effect.Effect<boolean>
    /** whether something they had agreed to has ended, which does not wait until they do */
    readonly lapsed: (as: Principal) => Effect.Effect<boolean>
    readonly answer: (
      as: Principal,
      code: string,
      said: { readonly answer: Answer; readonly digest?: string | undefined },
      locale: SupportedLocale,
    ) => Effect.Effect<OwnAgreement, AgreementUnavailable | AgreementChanged>
  }
>()('@qualy/plugin-agreements/Own') {}

const m = messageRefs<typeof M>(import.meta.url)

const CODE = /^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)+$/

interface Declared<R> {
  readonly pluginId: string
  readonly value: Agreement<R>
}

/** one of them with everything it needs to answer */
interface Bound extends AgreementSide, Pick<Agreement, 'code' | 'name' | 'icon'> {}

/** every agreement there is, in the order they are asked in */
const bound = Effect.fnUntraced(function* <R>(declared: readonly Declared<R>[]) {
  const owners = new Map<string, string>()
  for (const { pluginId, value } of declared) {
    const { code } = value
    if (!CODE.test(code)) return yield* Effect.die(new Error(`agreement ${code} is no code`))
    const previous = owners.get(code)
    if (previous !== undefined) {
      return yield* Effect.die(
        new Error(`agreement ${code} is declared by both ${previous} and ${pluginId}`),
      )
    }
    owners.set(code, pluginId)
  }
  const ordered = declared
    .map(({ value }) => value)
    .toSorted((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.code.localeCompare(b.code))
  return yield* Effect.forEach(ordered, ({ code, name, icon, bind }) =>
    Effect.map(bind, (side): Bound => ({ code, name, icon, ...side })),
  )
})

/** what somebody is shown, or null where it has nothing to do with them */
interface Shown {
  readonly told: AgreementTold
  readonly conditions: readonly string[]
}

/** what somebody is shown and said, and what follows from the two */
interface Seen {
  readonly shown: Shown | null
  readonly last: Standing | null
  /** what they agreed to is enough for it to go on, or for as much of it as they agreed to */
  readonly holds: boolean
  /** and until when, where that is known */
  readonly until: Date | null
  /** there is something to it now they were not shown */
  readonly due: boolean
  /** they had agreed, and it no longer goes on by that */
  readonly lapsed: boolean
}

const digestOf = ({ title, says, facts, declined, ends, from }: AgreementTold) =>
  createHash('sha256')
    .update(JSON.stringify([title, says, facts, declined, ends, from.toISOString()]))
    .digest('hex')

/**
 * What somebody reads: what the agreement is, the first time, and after that
 * only that it was updated; both with the day it takes effect.
 */
const saidTo = (
  { name }: Bound,
  { told }: Shown,
  { last, holds, until, due }: Seen,
  locale: SupportedLocale,
  now: number,
) => {
  const say = (message: Parameters<typeof render>[0]) => render(message, { locale })
  // what they did not agree to when it came is still news
  const news = last !== null && (due || last.answer === 'kept')
  const coming = told.from.getTime() > now
  const from = { coming: String(coming), day: effectiveDay(told.from, locale, coming) }
  return {
    says: say(
      news
        ? text(m.told_updated, { name, ...from })
        : text(m.told_first, { says: told.says, ...from }),
    ),
    // what they agreed to is something by itself, and goes on without the rest
    declined: news && holds && until === null ? say(text(m.told_keeps)) : told.declined,
  }
}

const viewOf = (one: Bound, seen: Seen, locale: SupportedLocale, now: number): OwnAgreement => {
  const { shown, last, holds, due, lapsed } = seen
  // to somebody who said no, what they were shown is not news
  const known = last?.answer === 'declined' ? last.shown : last?.agreed
  return {
    code: one.code,
    name: render(one.name, { locale }),
    icon: one.icon,
    told:
      shown === null
        ? null
        : {
            title: shown.told.title,
            ...saidTo(one, shown, seen, locale, now),
            facts: shown.told.facts.map(({ name: of, lines }) => ({
              name: of,
              lines: lines.map(({ key, text: said }) => ({
                text: said,
                fresh: known !== undefined && key !== null && !known.includes(key),
              })),
            })),
            ends: shown.told.ends,
            digest: digestOf(shown.told),
          },
    answer: last?.answer ?? null,
    answeredAt: last?.answeredAt.toISOString() ?? null,
    holds,
    due,
    lapsed,
  }
}

const make = Effect.fnUntraced(function* (catalog: readonly Bound[]) {
  const provided = yield* withDatabase
  const withDb = <A, E>(effect: Effect.Effect<A, E, Orm>) =>
    provided(effect).pipe(
      Effect.catchIf(
        (error): error is E & { _tag: 'QueryFailed' } =>
          (error as { _tag?: string } | null)?._tag === 'QueryFailed',
        (error) => Effect.die(error),
      ),
    ) as Effect.Effect<A, Exclude<E, { _tag: 'QueryFailed' }>>

  const shownTo = Effect.fnUntraced(function* (
    one: Bound,
    as: Principal,
    last: Standing | null,
    locale: SupportedLocale,
  ) {
    if (!(yield* one.concerns(as))) return null
    return {
      told: yield* one.told(as.tenantId, locale, last?.agreed ?? []),
      conditions: yield* one.conditions(as.tenantId),
    } satisfies Shown
  })

  /** where it stands between what somebody is shown and what they said */
  const seen = Effect.fnUntraced(function* (
    one: Bound,
    tenantId: string,
    shown: Shown | null,
    last: Standing | null,
  ) {
    const agreed = last?.agreed ?? []
    const holds =
      agreed.length > 0 &&
      (shown === null ||
        covers(agreed, shown.conditions) ||
        (yield* one.suffices?.(tenantId, agreed) ?? Effect.succeed(false)))
    const due = shown !== null && (last === null || !covers(last.shown, shown.conditions))
    const until = holds ? yield* one.lapses?.(tenantId, agreed) ?? Effect.succeed(null) : null
    const lapsed = due && agreed.length > 0 && !holds
    return { shown, last, holds, until, due, lapsed } satisfies Seen
  })

  return OwnAgreements.of({
    of: Effect.fn('Agreements.of')((as, locale) =>
      withDb(
        Effect.gen(function* () {
          const found: OwnAgreement[] = []
          const now = yield* Clock.currentTimeMillis
          for (const one of catalog) {
            const last = yield* answerOf(as.tenantId, one.code, as.userId)
            const shown = yield* shownTo(one, as, last, locale)
            if (shown === null && last === null) continue
            found.push(viewOf(one, yield* seen(one, as.tenantId, shown, last), locale, now))
          }
          return found
        }),
      ),
    ),

    // Everybody is asked this with every page, and nearly everybody has
    // answered: that is one short read, and nothing further is looked at.
    due: Effect.fn('Agreements.due')((as) =>
      withDb(
        Effect.gen(function* () {
          for (const one of catalog) {
            const last = yield* answerOf(as.tenantId, one.code, as.userId)
            if (last !== null && covers(last.shown, yield* one.conditions(as.tenantId))) continue
            if (yield* one.concerns(as)) return true
          }
          return false
        }),
      ),
    ),

    // Asked by every open page now and then: whoever agreed to nothing is done
    // after one read, and so is whoever was shown all there is.
    lapsed: Effect.fn('Agreements.lapsed')((as) =>
      withDb(
        Effect.gen(function* () {
          const { tenantId, userId } = as
          for (const one of catalog) {
            const last = yield* answerOf(tenantId, one.code, userId)
            if (last === null || last.agreed.length === 0) continue
            if (covers(last.shown, yield* one.conditions(tenantId))) continue
            if (yield* one.suffices?.(tenantId, last.agreed) ?? Effect.succeed(false)) continue
            if (yield* one.concerns(as)) return true
          }
          return false
        }),
      ),
    ),

    // The answers are the history of it, and who may see them is their owner:
    // nothing of this goes into the audit.
    answer: Effect.fn('Agreements.answer')((as, code, { answer, digest }, locale) =>
      withDb(
        transaction(
          Effect.gen(function* () {
            const one = catalog.find((declared) => declared.code === code)
            if (one === undefined) return yield* new AgreementUnavailable()
            const { tenantId, userId } = as
            const last = yield* answerOf(tenantId, code, userId)
            const shown = yield* shownTo(one, as, last, locale)
            // taking it back is possible wherever it was given, whatever
            // became of it since
            if (shown === null && !(answer === 'declined' && last && last.agreed.length > 0)) {
              return yield* new AgreementUnavailable()
            }
            // nobody agrees to what they were not shown, and nobody keeps to
            // what does not go on without it
            const before = yield* seen(one, tenantId, shown, last)
            if (
              shown !== null &&
              answer !== 'declined' &&
              (digest !== digestOf(shown.told) || (answer === 'kept' && !before.holds))
            ) {
              return yield* new AgreementChanged()
            }
            const answeredAt = new Date(yield* Clock.currentTimeMillis)
            const conditions = shown?.conditions ?? last?.shown ?? []
            yield* writeAnswer({ tenantId, userId, code, answer, conditions, answeredAt })
            if (answer !== 'kept') {
              yield* one.answered?.({ tenantId, userId }, answer, answeredAt) ?? Effect.void
            }
            // read anew: what they are told goes by what they agreed to
            const now = yield* answerOf(tenantId, code, userId)
            const after = yield* seen(one, tenantId, yield* shownTo(one, as, now, locale), now)
            return viewOf(one, after, locale, answeredAt.getTime())
          }),
        ),
      ),
    ),
  })
})

/**
 * What this assembly asks of people, from everybody who declared something.
 * Above every service there is, since that is what they answer with, and at
 * the door from then on.
 */
export const ownAgreements = <R>(declared: readonly Declared<R>[]) =>
  Layer.effect(
    OwnAgreements,
    Effect.gen(function* () {
      const own = yield* make(yield* bound(declared))
      const entrances = yield* Entrances
      yield* entrances.add({ page: ASK_PAGE, asks: own.due })
      return own
    }),
  )
