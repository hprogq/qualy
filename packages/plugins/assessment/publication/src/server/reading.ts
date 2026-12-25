import { Effect } from 'effect'
import { pageWindow } from '@qualy/api-kit/schema'
import type { BatchNotFound } from '@qualy/plugin-assessment/errors'
import type { ClaimVersion, ItemVersion, StageWindow } from '@qualy/plugin-assessment/plugin'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { WHOLE } from '../audience.ts'
import { isIntact } from '../content.ts'
import type { PublicationNotFound } from '../errors.ts'
import { mainGroups, tiesIn } from '../paper.ts'
import { binOf, type Lie, type Sheet } from '../sheet.ts'
import { stageAt, type Standing, stillAhead } from '../standing.ts'
import { previousOf, type Services } from './common.ts'
import {
  type AccountWhole,
  eventsPage,
  namesOf,
  type PublicationContentRow,
  type PublicationRow,
  viewsOf,
} from './db.ts'

// What whoever publishes reads: all of the copy, how it lies unit by unit,
// and who has seen theirs.

export interface Page<T> {
  readonly items: readonly T[]
  readonly total: number
  readonly page: number
  readonly pageSize: number
}

type Known = PublicationNotFound | AccessDenied

export interface PublicationDetail {
  readonly publication: PublicationContentRow
  readonly standing: Standing
  readonly names: ReadonlyMap<string, string>
  /** whether conclusions can be contested as it opens; null while no stage says */
  readonly appeals: boolean | null
  /** the one that is open and would end as this one opens */
  readonly replaces: { readonly id: string; readonly name: string } | null
  /** the last one people could see before it */
  readonly previous: { readonly id: string; readonly name: string } | null
  readonly stages: readonly StageWindow[]
  readonly timezone: string
  readonly levels: Sheet['levels']
  /** how many have seen theirs, once it was there to be seen */
  readonly seen: number | null
}

/** an account with the round it was worked out in, and what its versions say */
export interface AccountRead {
  readonly account: AccountWhole
  readonly round: PublicationContentRow['round']
  readonly versions: {
    readonly items: ReadonlyMap<string, ItemVersion>
    readonly claims: ReadonlyMap<string, ClaimVersion>
  }
}

/**
 * Reads what is behind the lines of an account; the versions it names are
 * still there, as they were. An account that is not what was taken any more
 * is shown to nobody.
 */
export const accountRead = Effect.fnUntraced(function* (
  { history }: Pick<Services, 'history'>,
  tenantId: string,
  round: PublicationContentRow['round'],
  whole: AccountWhole,
) {
  const { id, ...account } = whole
  if (!isIntact(account)) {
    return yield* Effect.die(new Error(`published account ${id} is not what was published`))
  }
  const versions = yield* history.versions(tenantId, {
    items: round.items.map(({ revisionId }) => revisionId),
    claims: account.claims.flatMap(({ revisionId }) => (revisionId === null ? [] : [revisionId])),
  })
  return { account: whole, round, versions } satisfies AccountRead
})

/** a unit of a publication, as a list of them says it */
export interface UnitRow {
  readonly id: string
  readonly parentId: string | null
  readonly level: string
  readonly name: string
  readonly people: number
  readonly mean: number
  readonly unseen: number | null
}

/** how a column of results lies in a unit, with where it lies among everybody's */
export interface LieRow extends Lie {
  /** the group; null for the total */
  readonly id: string | null
  readonly name: string
  /** the pieces its middle half begins and ends in, and its middle */
  readonly at: { readonly lower: number; readonly median: number; readonly upper: number }
  /** which pieces anybody else is in; null for everybody, who are nobody else's */
  readonly beside: readonly boolean[] | null
}

export const SORTS = ['rank', 'number', 'name', 'change', 'seen'] as const
export type AccountsSort = (typeof SORTS)[number]

export interface AccountsFilter {
  readonly unitId?: string | undefined
  readonly q?: string | undefined
  /** only those who come to something else than in the one before */
  readonly moved?: boolean | undefined
  /** only those who have not seen theirs */
  readonly unseen?: boolean | undefined
  readonly sort?: AccountsSort | undefined
}

export interface AccountRow {
  readonly participantId: string
  readonly displayName: string
  readonly businessNo: string | null
  readonly unit: string | null
  /** in the order of the levels of the answer; null for whoever is in no unit of one */
  readonly places: readonly (number | null)[]
  readonly total: number
  readonly parts: readonly number[]
  /** how far from what they came to in the one before; null where they were not in it */
  readonly change: number | null
  readonly seenAt: number | null
}

export interface Reading {
  readonly list: (
    tenantId: string,
    batchId: string,
    page: { readonly page: number; readonly limit: number },
    as: Principal,
  ) => Effect.Effect<
    Page<{ readonly publication: PublicationRow; readonly standing: Standing }> & {
      readonly from: number | null
      readonly stages: readonly StageWindow[]
      readonly timezone: string
      readonly canMake: boolean
    },
    BatchNotFound | AccessDenied
  >
  /** those that open and close with a stage: every one there is, for the plan has them all */
  readonly following: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<
    readonly {
      readonly publication: PublicationRow
      readonly standing: Standing
      readonly stageId: string
    }[],
    BatchNotFound | AccessDenied
  >
  readonly detail: (
    tenantId: string,
    id: string,
    as: Principal,
  ) => Effect.Effect<PublicationDetail, Known>
  /** the units it can be read by, a unit before those in it; the widest where there are too many */
  readonly units: (
    tenantId: string,
    id: string,
    q: string | undefined,
    as: Principal,
  ) => Effect.Effect<
    { readonly units: readonly UnitRow[]; readonly all: boolean; readonly ring: string | null },
    Known
  >
  readonly lies: (
    tenantId: string,
    id: string,
    unitId: string | undefined,
    as: Principal,
  ) => Effect.Effect<
    {
      readonly round: PublicationContentRow['round']
      readonly unit: { readonly id: string; readonly name: string; readonly level: string } | null
      readonly people: number
      /** how many units of each kind they stand in, the widest first */
      readonly holds: readonly { readonly level: string; readonly units: number }[]
      readonly rows: readonly LieRow[]
      readonly seen: number | null
    },
    Known
  >
  readonly accounts: (
    tenantId: string,
    id: string,
    filter: AccountsFilter & { readonly page: number; readonly limit: number },
    as: Principal,
  ) => Effect.Effect<
    Page<AccountRow> & {
      readonly round: PublicationContentRow['round']
      readonly levels: readonly string[]
      /** how many of the unit come to something else, and have not seen theirs */
      readonly moved: number | null
      readonly unseen: number | null
    },
    Known
  >
  /** how many conclusions somebody contested while it was open; null where no stage let them */
  readonly contested: (
    tenantId: string,
    id: string,
    participantId: string,
    as: Principal,
  ) => Effect.Effect<number | null, Known>
  readonly events: (
    tenantId: string,
    id: string,
    page: {
      readonly before?: { readonly at: string; readonly id: string }
      readonly limit: number
    },
    as: Principal,
  ) => Effect.Effect<Effect.Success<ReturnType<typeof eventsPage>>, Known>
}

/** as many units as a menu is given at once, and as many as a search in it finds */
const MOST_UNITS = 600
const MOST_FOUND = 100
/** as many pieces as a ring can be told apart in */
const MOST_PIECES = 60

/** the levels a table of people says everybody's place in: three at most, the widest first */
export const tableLevels = (sheet: Sheet, ranks: readonly string[]): readonly string[] => {
  const all = sheet.levels.map(({ id }) => id)
  const known = sheet.levelsOf(ranks)
  const told = all.filter((level) => known.has(level))
  const wanted = told.length > 0 ? told : all
  return (
    wanted.length <= 3 ? wanted : [wanted[0]!, wanted[wanted.length >> 1]!, wanted.at(-1)!]
  ).toReversed()
}

export const readingOf = ({
  withDb,
  history,
  requireRound,
  requirePublisher,
  find,
  standings,
  sheetFor,
}: Services): Reading => {
  const known = Effect.fnUntraced(function* (tenantId: string, id: string, as: Principal) {
    const publication = yield* find(tenantId, id)
    yield* requirePublisher(tenantId, publication.batchId, as)
    return publication
  })

  /** when each has seen it, once there was something to see */
  const viewsIn = Effect.fnUntraced(function* (
    tenantId: string,
    { id }: PublicationRow,
    at: Standing,
  ) {
    return at.state === 'open' || at.state === 'ended' ? yield* withDb(viewsOf(tenantId, id)) : null
  })

  return {
    list: Effect.fn('Publications.list')(function* (tenantId, batchId, { page, limit }, as) {
      yield* requireRound(tenantId, batchId, as)
      const { round, publications, of } = yield* standings(tenantId, batchId)
      const total = publications.length
      const window = pageWindow(page, limit, total)
      return {
        items: publications
          .slice(window.offset, window.offset + limit)
          .map((publication) => ({ publication, standing: of(publication.id) })),
        total,
        page: window.page,
        pageSize: limit,
        from: round.begunAt,
        stages: round.stages,
        timezone: round.timezone,
        canMake: round.status === 'active',
      }
    }),

    following: Effect.fn('Publications.following')(function* (tenantId, batchId, as) {
      yield* requireRound(tenantId, batchId, as)
      const { publications, of } = yield* standings(tenantId, batchId)
      return publications.flatMap((publication) => {
        const standing = of(publication.id)
        // one that was ended before its stage does not last as long as it does
        return standing.stage === null ||
          (standing.state === 'ended' && standing.closedBy !== 'stage')
          ? []
          : [{ publication, standing, stageId: standing.stage.id }]
      })
    }),

    detail: Effect.fn('Publications.detail')(function* (tenantId, id, as) {
      const publication = yield* known(tenantId, id, as)
      const { round, publications, now, of } = yield* standings(tenantId, publication.batchId)
      const standing = of(id)
      const during = standing.stage ?? stageAt(round.stages, Math.max(now, standing.opensAt ?? now))
      const open = publications.find((one) => one.id !== id && of(one.id).state === 'open')
      const waiting = standing.state === 'draft' || standing.state === 'scheduled'
      const previous = previousOf(publications, of, id)
      const views = yield* viewsIn(tenantId, publication, standing)
      return {
        publication,
        standing,
        names: yield* withDb(
          namesOf(tenantId, [
            publication.madeBy,
            ...(publication.confirmedBy === null ? [] : [publication.confirmedBy]),
          ]),
        ),
        appeals: during?.appeals ?? null,
        replaces: waiting && open !== undefined ? { id: open.id, name: open.name } : null,
        previous: previous === undefined ? null : { id: previous.id, name: previous.name },
        stages: round.stages.filter((stage) => stillAhead(stage, now)),
        timezone: round.timezone,
        levels: (yield* sheetFor(tenantId, publication)).levels,
        seen: views?.size ?? null,
      }
    }),

    units: Effect.fn('Publications.units')(function* (tenantId, id, q, as) {
      const publication = yield* known(tenantId, id, as)
      const { of } = yield* standings(tenantId, publication.batchId)
      const views = yield* viewsIn(tenantId, publication, of(id))
      const sheet = yield* sheetFor(tenantId, publication)
      const everybody = sheet.people.length
      // one that holds everybody is no part of them
      const levels = sheet.levels.filter(
        ({ id: level, units }) =>
          level !== WHOLE && !(units.length === 1 && sheet.among(units[0]!).length === everybody),
      )
      const sought = (q ?? '').trim().toLocaleLowerCase()
      const wanted = new Set<number>()
      let all = true
      if (sought === '') {
        for (const { units } of levels.toReversed()) {
          all = wanted.size + units.length <= MOST_UNITS || wanted.size === 0
          if (!all) break
          for (const unit of units.slice(0, MOST_UNITS)) wanted.add(unit)
        }
      } else {
        const found = levels
          .toReversed()
          .flatMap(({ units }) => units)
          .filter((unit) => sheet.units[unit]!.name.toLocaleLowerCase().includes(sought))
        for (const unit of found.slice(0, MOST_FOUND)) wanted.add(unit)
        all = found.length <= MOST_FOUND
      }
      /** the nearest unit over it that is listed too */
      const over = (unit: number): number | null => {
        let at = sheet.units[unit]!.parent
        while (at !== null && !wanted.has(at)) at = sheet.units[at]!.parent
        return at
      }
      const inside = new Map<number | null, number[]>()
      for (const unit of wanted) {
        const parent = over(unit)
        const others = inside.get(parent)
        if (others === undefined) inside.set(parent, [unit])
        else others.push(unit)
      }
      const down = (parent: number | null): readonly UnitRow[] =>
        (inside.get(parent) ?? [])
          .sort((a, b) => byName(sheet.units[a]!, sheet.units[b]!))
          .flatMap((unit) => {
            const { id: unitId, typeId, name, people } = sheet.units[unit]!
            return [
              {
                id: unitId,
                parentId: parent === null ? null : sheet.units[parent]!.id,
                level: typeId,
                name,
                people: people.length,
                mean: sheet.lies(unit, 'everybody')[0]!.mean,
                unseen:
                  views === null
                    ? null
                    : people.filter((at) => !views.has(sheet.people[at]!.participantId)).length,
              },
              ...down(unit),
            ]
          })
      return {
        units: down(null),
        all,
        // the narrowest kind whose units can still be told apart in a ring
        ring:
          levels.find(({ units }) => units.length <= MOST_PIECES && units.length > 1)?.id ?? null,
      }
    }),

    lies: Effect.fn('Publications.lies')(function* (tenantId, id, unitId, as) {
      const publication = yield* known(tenantId, id, as)
      const { of } = yield* standings(tenantId, publication.batchId)
      const views = yield* viewsIn(tenantId, publication, of(id))
      const sheet = yield* sheetFor(tenantId, publication)
      const unit = unitId === undefined ? undefined : sheet.unitOf(unitId)
      const people = sheet.among(unit ?? null)
      const everybody = sheet.lies(null, 'everybody')
      const groups = mainGroups(publication.round.groups)
      const own = unit === undefined ? null : sheet.units[unit]!
      const level = sheet.levels.findIndex(({ id: kind }) => kind === own?.typeId)
      return {
        round: publication.round,
        unit: own === null ? null : { id: own.id, name: own.name, level: own.typeId },
        people: people.length,
        holds: sheet.levels
          .slice(0, level < 0 ? undefined : level)
          .flatMap(({ id: kind }) => {
            if (kind === WHOLE) return []
            const units = new Set(people.map((at) => sheet.standsIn(at, kind)))
            units.delete(undefined)
            return units.size > 1 ? [{ level: kind, units: units.size }] : []
          })
          .toReversed(),
        rows: sheet.lies(unit ?? null, 'everybody').map((lie, column): LieRow => {
          const { lowest, highest, bins } = everybody[column]!
          const at = (amount: number) => binOf(amount, lowest, highest)
          const group = column === 0 ? null : groups[column - 1]!
          return {
            ...lie,
            id: group?.id ?? null,
            name: group?.name ?? '',
            at: { lower: at(lie.lower), median: at(lie.median), upper: at(lie.upper) },
            beside: unit === undefined ? null : bins.map((many) => many > 0),
          }
        }),
        seen:
          views === null
            ? null
            : people.filter((person) => views.has(sheet.people[person]!.participantId)).length,
      }
    }),

    accounts: Effect.fn('Publications.accounts')(function* (tenantId, id, filter, as) {
      const publication = yield* known(tenantId, id, as)
      const { publications, of } = yield* standings(tenantId, publication.batchId)
      const views = yield* viewsIn(tenantId, publication, of(id))
      const sheet = yield* sheetFor(tenantId, publication)
      const previous = previousOf(publications, of, id)
      const before =
        previous === undefined
          ? null
          : yield* sheetFor(tenantId, previous).pipe(
              Effect.catchTag('ASSESSMENT_PUBLICATION_NOT_FOUND', () => Effect.succeed(null)),
            )
      const { audience, round } = publication
      const ties = tiesIn(round, audience)
      const chosen = chosenPeople({ sheet, before, views, ties }, filter)
      const window = pageWindow(filter.page, filter.limit, chosen.people.length)
      const levels = tableLevels(sheet, audience.ranks)
      const places = levels.map((level) => sheet.places(level, ties))
      return {
        items: chosen.people
          .slice(window.offset, window.offset + filter.limit)
          .map((at): AccountRow => {
            const { participantId, name, number, units, total, parts } = sheet.people[at]!
            return {
              participantId,
              displayName: name,
              businessNo: number,
              unit: sheet.units[units[0] ?? -1]?.name ?? null,
              places: places.map((told) => told[at]! || null),
              total,
              parts,
              change: changeOf(sheet, before, at),
              seenAt: views?.get(participantId) ?? null,
            }
          }),
        total: chosen.people.length,
        page: window.page,
        pageSize: filter.limit,
        round,
        levels,
        moved: before === null ? null : chosen.moved,
        unseen: views === null ? null : chosen.unseen,
      }
    }),

    contested: Effect.fn('Publications.contested')(function* (tenantId, id, participantId, as) {
      const { batchId } = yield* known(tenantId, id, as)
      const { round, now, of } = yield* standings(tenantId, batchId)
      const { opensAt, closesAt } = of(id)
      if (opensAt === null || opensAt > now) return null
      const until = Math.min(now, closesAt ?? now)
      const open = round.stages.some(
        ({ appeals, startsAt, endsAt }) =>
          appeals && startsAt !== null && startsAt < until && (endsAt ?? until + 1) > opensAt,
      )
      return open
        ? yield* history.contested(tenantId, participantId, { after: opensAt, until })
        : null
    }),

    events: Effect.fn('Publications.events')(function* (tenantId, id, page, as) {
      yield* known(tenantId, id, as)
      return yield* withDb(eventsPage(tenantId, id, page))
    }),
  }
}

const words = new Intl.Collator('zh-CN', { numeric: true })
const byName = (a: { name: string; id: string }, b: { name: string; id: string }) =>
  words.compare(a.name, b.name) || (a.id < b.id ? -1 : 1)

/** how far somebody is from what they came to in another making; null where they were not in it */
const changeOf = (sheet: Sheet, before: Sheet | null, at: number): number | null => {
  const { participantId, total } = sheet.people[at]!
  const was = before?.participantOf(participantId)
  return before === null || was === undefined ? null : total - before.people[was]!.total
}

/** the people a list is narrowed to, in the order it was asked for, and how many it could still be narrowed to */
export const chosenPeople = (
  {
    sheet,
    before,
    views,
    ties,
  }: {
    readonly sheet: Sheet
    readonly before: Sheet | null
    readonly views: ReadonlyMap<string, number> | null
    readonly ties: readonly number[]
  },
  { unitId, q, moved = false, unseen = false, sort = 'rank' }: AccountsFilter,
) => {
  const unit = unitId === undefined ? null : (sheet.unitOf(unitId) ?? null)
  const inside = unit === null ? null : new Set(sheet.among(unit))
  const change = (at: number) => changeOf(sheet, before, at) ?? 0
  const seen = (at: number) => views?.get(sheet.people[at]!.participantId)
  const sought = (q ?? '').trim().toLocaleLowerCase()
  const own = sheet
    .inOrder(sort === 'number' || sort === 'name' ? sort : 'rank', ties)
    .filter((at) => inside === null || inside.has(at))
  const people = own.filter((at) => {
    if (moved && change(at) === 0) return false
    if (unseen && (views === null || seen(at) !== undefined)) return false
    if (sought === '') return true
    const { name, number } = sheet.people[at]!
    return [name, number].some((word) => word?.toLocaleLowerCase().includes(sought) === true)
  })
  if (sort === 'change') people.sort((a, b) => Math.abs(change(b)) - Math.abs(change(a)))
  // those who have not seen it come last, whichever way the others are read
  if (sort === 'seen') people.sort((a, b) => (seen(a) ?? Infinity) - (seen(b) ?? Infinity) || 0)
  return {
    people,
    moved: own.filter((at) => change(at) !== 0).length,
    unseen: views === null ? 0 : own.filter((at) => seen(at) === undefined).length,
  }
}
