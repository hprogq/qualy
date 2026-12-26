import { Clock, Effect } from 'effect'
import type { Orm } from '@qualy/plugin-database/server'
import { KeptRoundNotFound } from '../errors.ts'
import { activeItemChannelsOf } from '../item/db.ts'
import type { MemberScope } from '../roster/table-db.ts'
import type { Standings, StandingsMethods } from '../scoring/standings.ts'
import { orgTypesNamed } from '../units/db.ts'
import { type KeptAccounts, type KeptRound, KeptRoundCatalog } from './kept.ts'
import { everReached, peopledPlaces, unitsCalled } from './people-db.ts'
import { type Located, locatedOf } from './places.ts'
import { type FiledBy, type Sheet, sheetOf } from './sheet.ts'

// What statistics are read of: the round as it stands, or a copy of it
// somebody keeps. Either way they are the points the accounts themselves say,
// put beside where the people stand, and only of the people a reader's own
// standing reaches now.

export interface Read {
  /** the moment it is of, and for a copy the last change of the round it takes in */
  readonly at: number
  readonly position: string | null
  /** null while nobody has been scored yet: it is being worked out */
  readonly sheet: Sheet | null
  readonly located: Located
}

export interface SourcesDeps {
  /** a query that fails is a fault of ours, and is nothing a caller could act on */
  readonly withDb: <A, E, R>(
    effect: Effect.Effect<A, E, R>,
  ) => Effect.Effect<A, Exclude<E, { _tag: 'QueryFailed' }>, Exclude<R, Orm>>
  readonly standingsOf: StandingsMethods['standingsOf']
}

/** how many copies are kept ready, the ones asked for last */
const READY = 6

const filedBy = (channels: readonly string[]): FiledBy =>
  channels.includes('participant') ? 'participant' : channels.length > 0 ? 'office' : 'rule'

const liveSheet = (standings: Standings, channels: ReadonlyMap<string, readonly string[]>): Sheet =>
  sheetOf(
    {
      groups: standings.round.groups.map(({ parentGroupId, sortOrder, ...group }) => ({
        ...group,
        parentId: parentGroupId,
        order: sortOrder,
      })),
      items: standings.round.items.map(({ id, title, scoreGroupId, sortOrder, derived }) => ({
        id,
        title,
        groupId: scoreGroupId,
        order: sortOrder,
        by: derived ? 'rule' : filedBy(channels.get(id) ?? []),
      })),
    },
    [...standings.people].map(([id, { items }]) => ({ id, items })),
  )

const keptSheet = ({ groups, items, people }: KeptAccounts): Sheet =>
  sheetOf(
    {
      groups,
      items: items
        .filter(({ status }) => status === 'active')
        .map(({ id, title, groupId, order, channels }) => ({
          id,
          title,
          groupId,
          order,
          by: filedBy(channels),
        })),
    },
    people.map(({ participantId, items: came }) => ({
      id: participantId,
      items: Object.entries(came),
    })),
  )

/** where the people of a copy stood, each place once */
const keptPlaces = ({ people, unitTypes }: KeptAccounts, order: ReadonlyMap<string, number>) => {
  const places = new Map<
    string,
    { units: { id: string; typeId: string }[]; people: string[]; names: string[] }
  >()
  for (const { participantId, units } of people) {
    const key = units.map(({ id }) => id).join()
    const place = places.get(key)
    if (place === undefined)
      places.set(key, {
        units: units.map(({ id, typeId }) => ({ id, typeId })),
        people: [participantId],
        names: units.map(({ name }) => name),
      })
    else place.people.push(participantId)
  }
  const called = new Map(
    [...places.values()].flatMap(({ units, names }) =>
      units.map(({ id }, at) => [id, names[at]!] as const),
    ),
  )
  return locatedOf([...places.values()], {
    named: [...called].map(([id, name]) => ({ id, name, sortOrder: order.get(id) ?? 0 })),
    types: unitTypes,
  })
}

export const makeSources = ({ withDb, standingsOf }: SourcesDeps) => {
  // by the people a round was scored with, which is one object until any of
  // them is scored again
  const sheets = new WeakMap<Standings['people'], Sheet>()
  const ready = new Map<string, { readonly sheet: Sheet; readonly located: Located }>()

  /** where the people of the round stand now */
  const placed = (scope: MemberScope) =>
    withDb(
      Effect.gen(function* () {
        const { tenantId } = scope
        const peopled = yield* peopledPlaces(scope)
        const units = peopled.flatMap((place) => place.units)
        return locatedOf(peopled, {
          named: yield* unitsCalled(tenantId, [...new Set(units.map(({ id }) => id))]),
          types: yield* orgTypesNamed(tenantId, [...new Set(units.map(({ typeId }) => typeId))]),
        })
      }),
    )

  /** the round as it stands */
  const live = Effect.fnUntraced(function* (scope: MemberScope) {
    const { tenantId, batchId } = scope
    const { standings, working } = yield* standingsOf(tenantId, batchId)
    const located = yield* placed(scope)
    let sheet: Sheet | null = null
    if (standings !== null) {
      sheet = sheets.get(standings.people) ?? null
      if (sheet === null) {
        const channels = yield* withDb(activeItemChannelsOf(tenantId, batchId))
        sheet = liveSheet(
          standings,
          new Map(channels.map(({ itemId, entryChannels }) => [itemId, entryChannels])),
        )
        sheets.set(standings.people, sheet)
      }
    }
    // told to be what the round says now, unless something is being added up again
    const at = working && standings !== null ? standings.at : yield* Clock.currentTimeMillis
    return { at, position: null, sheet, located } satisfies Read
  })

  /** a copy, whole */
  const content = Effect.fnUntraced(function* (scope: MemberScope, { id, mark }: KeptRound) {
    const { tenantId, batchId } = scope
    const key = `${id}:${mark}`
    const had = ready.get(key)
    if (had !== undefined) {
      // asked for last again
      ready.delete(key)
      ready.set(key, had)
      return had
    }
    const accounts = yield* (yield* KeptRoundCatalog).read(tenantId, batchId, id)
    if (accounts === null) return yield* new KeptRoundNotFound()
    const units = [...new Set(accounts.people.flatMap((one) => one.units.map((unit) => unit.id)))]
    const order = yield* withDb(unitsCalled(tenantId, units))
    const found = {
      sheet: keptSheet(accounts),
      located: keptPlaces(
        accounts,
        new Map(order.map(({ id: unit, sortOrder }) => [unit, sortOrder])),
      ),
    }
    ready.set(key, found)
    for (const old of [...ready.keys()].slice(0, -READY)) ready.delete(old)
    return found
  })

  const copy = Effect.fnUntraced(function* (scope: MemberScope, source: string) {
    const all = yield* (yield* KeptRoundCatalog).list(scope.tenantId, scope.batchId)
    const kept = all.find(({ id }) => id === source)
    if (kept === undefined) return yield* new KeptRoundNotFound()
    const { sheet, located } = yield* content(scope, kept)
    const reached = scope.reach === undefined ? null : yield* withDb(everReached(scope))
    return {
      ...kept.moment,
      sheet,
      located:
        reached === null
          ? located
          : { ...located, at: new Map([...located.at].filter(([person]) => reached.has(person))) },
    } satisfies Read
  })

  return {
    read: (scope: MemberScope, source: string | undefined) =>
      source === undefined ? live(scope) : copy(scope, source),
    /** where they stand alone, which nobody has to be scored for */
    located: (scope: MemberScope, source: string | undefined) =>
      source === undefined
        ? placed(scope)
        : Effect.map(copy(scope, source), ({ located }) => located),
  }
}

export type Sources = ReturnType<typeof makeSources>
