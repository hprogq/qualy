import { Clock, Effect, Fiber, type Scope } from 'effect'
import type { Orm } from '@qualy/plugin-database/server'
import { ScoringRuntimeCatalog } from '../plugin.ts'
import { dieQuery } from '../server/context.ts'
import {
  type Account,
  evaluateInto,
  evaluationsOf,
  ledgerInputOf,
  type ScoredItem,
} from './accounts.ts'
import { formatAmount, scaledAmount } from './builtins.ts'
import { type Breakdown, calcParticipant, type ScoringCatalogs } from './calc.ts'
import { accountsOf, type ItemTypes } from './reading.ts'
import { changedSince, lastMark, type Mark, membersOf } from './standings-db.ts'

// What everybody on a roster comes to at the moment, by the same arithmetic
// as each of their accounts, for whatever puts people beside one another: a
// roster in order of its totals, how the points of a group are spread.
//
// Worked out once and kept in the process. The round's own notes say what
// changed since (standings-db.ts), so asking again costs a look at them, and
// one decided claim costs one person's account: only a changed question or
// group has everybody scored again. A round of tens of thousands is worked
// out while nobody waits; whoever asks meanwhile gets what was known last, or
// is told that there is nothing yet.

export interface PersonStanding {
  readonly total: string
  /** what each of the top groups came to, held to its limits */
  readonly points: readonly string[]
  /** what each question came to, where it came to anything or was asked */
  readonly items: ReadonlyMap<string, string>
}

/** one of the groups a round's points are told by, as a column of a table of people */
export interface TopGroup {
  readonly id: string
  readonly name: string
  readonly cap: string | null
}

/**
 * The groups a round's points are told by, in the order it has them: those
 * nothing stands above, with a question to them or to a group below. The one
 * group a round is held together by is lifted away, as it is from everybody's
 * statement: what it came to is the total.
 */
export const topGroups = (
  groups: readonly (TopGroup & {
    readonly parentGroupId: string | null
    readonly sortOrder: number
  })[],
  /** the groups the questions of the round stand in */
  asked: ReadonlySet<string>,
): readonly TopGroup[] => {
  const known = new Set(groups.map(({ id }) => id))
  const under = (parent: string | null): typeof groups =>
    groups.filter(({ parentGroupId }) =>
      parent === null
        ? parentGroupId === null || !known.has(parentGroupId)
        : parentGroupId === parent,
    )
  const holds = (id: string): boolean => asked.has(id) || under(id).some((one) => holds(one.id))
  const roots = under(null).filter(({ id }) => holds(id))
  const [only] = roots
  return (roots.length === 1 ? under(only!.id).filter(({ id }) => holds(id)) : roots)
    .toSorted((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id))
    .map(({ id, name, cap }) => ({ id, name, cap }))
}

export interface Standings {
  /** when they were found to be current */
  readonly at: number
  readonly groups: readonly TopGroup[]
  /** what the round asked and how it adds up, as everybody was scored by it */
  readonly round: Pick<Account, 'groups'> & { readonly items: readonly ScoredItem[] }
  /** nobody is here whose account cannot be worked out at the moment */
  readonly people: ReadonlyMap<string, PersonStanding>
}

export interface StandingsRead {
  readonly standings: Standings | null
  /** newer ones are being worked out */
  readonly working: boolean
}

export interface StandingsDeps {
  readonly withDb: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, Exclude<R, Orm>>
  readonly itemTypes: ItemTypes
  readonly catalogs: ScoringCatalogs
}

/** as many accounts as are read and added up before anything else has a turn */
const AT_ONCE = 200
/** how long somebody waits for them before they are told to come back */
const PATIENCE = 2_000
/** how many rounds are kept, and for how long nobody may ask for one */
const KEPT = 24
const FORGOTTEN_AFTER = 30 * 60_000
/** a rule that could not be reached is asked again no sooner than this */
const ASK_AGAIN = 10_000

interface Held {
  standings: Standings | null
  mark: Mark | null
  /** accounts that waited for a rule nobody could reach, and since when */
  waiting: { readonly people: ReadonlySet<string>; readonly since: number }
  running: Fiber.Fiber<void> | null
  usedAt: number
}

const pause = Effect.promise(() => new Promise<void>((resolve) => setImmediate(resolve)))

/** what an account's page says, in as few figures as a list of people needs */
const summedUp = (
  { total, groups, lines }: Breakdown,
  tops: readonly TopGroup[],
): PersonStanding => {
  const items = new Map<string, bigint>()
  for (const { itemId, value } of lines)
    if (itemId !== undefined) items.set(itemId, (items.get(itemId) ?? 0n) + scaledAmount(value))
  return {
    total,
    points: tops.map(({ id }) => groups.find(({ groupId }) => groupId === id)?.final ?? '0'),
    items: new Map([...items].map(([id, amount]) => [id, formatAmount(amount)])),
  }
}

export interface StandingsMethods {
  /** what everybody comes to, as fresh as `patience` allows */
  readonly standingsOf: (
    tenantId: string,
    batchId: string,
    patience?: number,
  ) => Effect.Effect<StandingsRead, never, ScoringRuntimeCatalog>
}

export const makeStandings = (deps: StandingsDeps, scope: Scope.Scope): StandingsMethods => {
  const { withDb, itemTypes, catalogs } = deps
  const rounds = new Map<string, Held>()

  const heldFor = (key: string, now: number): Held => {
    const held = rounds.get(key) ?? {
      standings: null,
      mark: null,
      waiting: { people: new Set<string>(), since: 0 },
      running: null,
      usedAt: now,
    }
    held.usedAt = now
    rounds.set(key, held)
    for (const [other, { usedAt, running }] of rounds)
      if (
        other !== key &&
        running === null &&
        (rounds.size > KEPT || now - usedAt > FORGOTTEN_AFTER)
      )
        rounds.delete(other)
    return held
  }

  /** these accounts, added up a few at a time */
  const workedOut = Effect.fnUntraced(function* (
    tenantId: string,
    batchId: string,
    ids: readonly string[],
  ) {
    const runtime = yield* ScoringRuntimeCatalog
    const people = new Map<string, PersonStanding>()
    const waiting = new Set<string>()
    const amounts = new Map<string, bigint | 'unavailable'>()
    const unscorable = new Set<string>()
    let groups: Standings['groups'] = []
    let rules: Standings['round'] = { groups: [], items: [] }
    for (let from = 0; from < Math.max(1, ids.length); from += AT_ONCE) {
      const some = ids.slice(from, from + AT_ONCE)
      const accountOf = yield* withDb(accountsOf(itemTypes, tenantId, batchId, some))
      const round = accountOf('')
      const asked = [...round.items.values()].filter(({ status }) => status === 'active')
      groups = topGroups(round.groups, new Set(asked.map(({ scoreGroupId }) => scoreGroupId)))
      rules = { groups: round.groups, items: asked }
      const needed = new Map(
        some.flatMap((id) =>
          [...evaluationsOf(accountOf(id))].filter(
            ([key]) => !amounts.has(key) && !unscorable.has(key),
          ),
        ),
      )
      yield* evaluateInto(amounts, { tenantId, batchId }, runtime, needed, (key) =>
        unscorable.add(key),
      )
      for (const id of some) {
        const account = accountOf(id)
        const keys = [...evaluationsOf(account).keys()]
        if (keys.some((key) => amounts.get(key) === 'unavailable')) waiting.add(id)
        else if (!keys.some((key) => unscorable.has(key)))
          people.set(
            id,
            summedUp(calcParticipant(catalogs, ledgerInputOf(account, amounts)), groups),
          )
      }
      // whoever else the process answers has a turn between two handfuls
      yield* pause
    }
    return { groups, rules, people, waiting }
  })

  /** brings them up to the last note, whoever makes more of them meanwhile */
  const advance = Effect.fnUntraced(function* (tenantId: string, batchId: string, held: Held) {
    // a round somebody changes without pause is current enough after a few turns
    for (let turn = 0; turn < 5; turn += 1) {
      const now = yield* Clock.currentTimeMillis
      const changed =
        held.standings === null ? null : yield* withDb(changedSince(tenantId, batchId, held.mark))
      const again =
        held.waiting.people.size > 0 && now - held.waiting.since > ASK_AGAIN
          ? [...held.waiting.people]
          : []
      if (held.standings !== null && changed === null && again.length === 0) {
        held.standings = { ...held.standings, at: now }
        return
      }
      // the mark first: what is noted after it is told again next time
      const mark = yield* withDb(lastMark(tenantId, batchId))
      const whole = held.standings === null || changed?.everybody === true
      const asked = whole ? undefined : [...new Set([...(changed?.people ?? []), ...again])]
      const ids = yield* withDb(membersOf(tenantId, batchId, asked))
      const { groups, rules, people, waiting } = yield* workedOut(tenantId, batchId, ids)
      const all = whole ? people : new Map(held.standings!.people)
      if (!whole) {
        // somebody taken off the roster is asked about and not found on it
        for (const id of asked!) all.delete(id)
        for (const [id, standing] of people) all.set(id, standing)
      }
      held.waiting = {
        people: whole
          ? waiting
          : new Set([...[...held.waiting.people].filter((id) => !asked!.includes(id)), ...waiting]),
        since: now,
      }
      held.standings = { at: now, groups, round: rules, people: all }
      held.mark = mark
    }
  })

  const standingsOf: StandingsMethods['standingsOf'] = Effect.fn('Assessment.standingsOf')(
    function* (tenantId, batchId, patience = PATIENCE) {
      const until = (yield* Clock.currentTimeMillis) + patience
      const held = heldFor(`${tenantId}:${batchId}`, until - patience)
      // One of them at a time for a round, whoever asks. A run that began
      // before somebody's own change may end without it, so what it left is
      // looked at once more.
      for (let turn = 0; turn < 3; turn += 1) {
        if (held.running === null) {
          if (
            held.standings !== null &&
            held.waiting.people.size === 0 &&
            (yield* dieQuery(withDb(changedSince(tenantId, batchId, held.mark)))) === null
          )
            return { standings: held.standings, working: false }
          held.running ??= yield* dieQuery(advance(tenantId, batchId, held)).pipe(
            Effect.catchCause((cause) =>
              Effect.logWarning('the standings of a round could not be worked out', cause).pipe(
                Effect.annotateLogs({ tenantId, batchId }),
              ),
            ),
            Effect.ensuring(Effect.sync(() => void (held.running = null))),
            Effect.forkIn(scope),
          )
        }
        const running = held.running
        if (running === null) continue
        const left = until - (yield* Clock.currentTimeMillis)
        const done =
          left <= 0 ? undefined : yield* Fiber.await(running).pipe(Effect.timeoutOption(left))
        if (done === undefined || done._tag === 'None')
          return { standings: held.standings, working: true }
        if (held.waiting.people.size > 0) break
      }
      return { standings: held.standings, working: false }
    },
  )

  return { standingsOf }
}
