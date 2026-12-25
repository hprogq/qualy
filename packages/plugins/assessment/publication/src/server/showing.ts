import { Effect } from 'effect'
import { pageWindow } from '@qualy/api-kit/schema'
import type { BatchNotFound } from '@qualy/plugin-assessment/errors'
import type { ClaimChange, Conclusion } from '@qualy/plugin-assessment/plugin'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { amountOf } from '../amounts.ts'
import { type Audience, audienceFits, type ListOrder, WHOLE } from '../audience.ts'
import type { FrozenRound } from '../content.ts'
import { PublicationNotFound, PublicationRefused } from '../errors.ts'
import { type Move, movesOf } from '../moves.ts'
import { frameOf, itemsInOrder, mainGroups, tiesIn } from '../paper.ts'
import { binOf, type Sheet } from '../sheet.ts'
import { stageAt, type Standing } from '../standing.ts'
import { previousOf, type Services } from './common.ts'
import {
  type AccountWhole,
  accountOf,
  itemAmountsOf,
  noteView,
  type PublicationContentRow,
  type PublicationRow,
  seenBy,
  totalsOf,
  viewOf,
} from './db.ts'
import { type AccountRead, accountRead, type Page } from './reading.ts'

// What the people of a round see of a publication.
//
// Themselves, whole, from the day it opens and after it has closed, and where
// they stand in as many of their units as was decided. The others only while
// it is open, only as far as was decided, and never more than who they are, a
// unit and what they came to: no claim of anybody else's, no reason something
// was refused.
//
// Everything said about somebody else leaves through `personSeen`, and it
// picks what to say rather than what to leave out.
//
// Whoever publishes reads the same as anybody in it, from the same code, and
// with decisions nobody has saved yet if they are still at them.

/** how many characters of a number tell two people of the same name apart */
const TAG = 4

/** a unit with fewer people than this says nothing of how they did on the whole: one could be worked out */
export const ENOUGH = 10

/** how many units a list can be narrowed to before they are told by a wider kind */
const MOST_PARTS = 100

export interface PersonSeen {
  readonly id: string
  readonly displayName: string
  /** null where the publication does not say people's numbers */
  readonly businessNo: string | null
  /** the end of it, where only that tells two of one unit apart */
  readonly tag: string | null
  readonly unit: string | null
  readonly self: boolean
  readonly total: string
  readonly place: number | null
  readonly values: readonly (string | null)[]
}

/** where somebody stands within one of their units */
export interface Place {
  readonly level: string
  /** the unit it is counted within; null for the whole round */
  readonly unit: { readonly id: string; readonly name: string } | null
  readonly place: number
  readonly of: number
}

export interface MovedClaim extends Move {
  readonly by: Conclusion['by'] | null
}

export interface Mine extends AccountRead {
  /** the narrowest unit first, and none that holds the same people as the one before it */
  readonly places: readonly Place[]
  /** what they came to in the publication before this one, when they were in it */
  readonly previous: {
    readonly id: string
    readonly name: string
    readonly total: string
    readonly moves: readonly MovedClaim[]
  } | null
  readonly since: readonly ClaimChange[]
}

/** the list of the others, as far as it is opened to the reader */
export interface ListSeen {
  readonly shows: Exclude<Audience['others'], 'none'>
  readonly numbers: boolean
  readonly order: ListOrder
  readonly orders: readonly ListOrder[]
  /** the unit it stops at; null for everybody in the round */
  readonly within: { readonly level: string; readonly name: string } | null
  readonly columns: readonly { readonly id: string; readonly name: string }[]
}

export interface PublicationSeen {
  readonly publication: PublicationContentRow
  readonly standing: Standing
  readonly timezone: string
  /** whether a conclusion can be contested in the stage now in force, and until when */
  readonly appeals: { readonly open: boolean; readonly until: number | null }
  /** when the reader first had it before them */
  readonly seenAt: number | null
  readonly list: ListSeen | null
  /** there was a list of the others, and it went as the publication ended */
  readonly listOver: boolean
  readonly mine: Mine | null
}

/** the reader themselves; or one of the people, as whoever publishes would have them see it */
export type Reader =
  | { readonly kind: 'own' }
  | {
      readonly kind: 'as'
      readonly participantId: string
      /** decisions in place of the ones that are saved */
      readonly audience: Audience | null
    }

/** how what somebody came to lies among the results of a unit */
export interface StandingSeen {
  readonly people: number
  /** null where the unit is too small to say */
  readonly rows:
    | readonly {
        /** the group; null for the total */
        readonly id: string | null
        readonly name: string
        readonly own: string
        readonly mean: string
        readonly bins: readonly number[]
        /** the piece they are in themselves */
        readonly at: number
      }[]
    | null
}

export interface PeopleQuery {
  readonly level?: string | undefined
  readonly q?: string | undefined
  readonly unitId?: string | undefined
  readonly order?: ListOrder | undefined
  readonly page: number
  readonly limit: number
}

type Known = PublicationNotFound | AccessDenied

export interface Showing {
  readonly mine: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<
    {
      readonly timezone: string
      readonly publications: readonly {
        readonly publication: PublicationRow
        readonly standing: Standing
        /** what the reader came to in it, once it may be seen; null where they are not in it */
        readonly total: string | null
        readonly seenAt: number | null
      }[]
    },
    BatchNotFound | AccessDenied
  >
  readonly read: (
    tenantId: string,
    id: string,
    reader: Reader,
    as: Principal,
  ) => Effect.Effect<PublicationSeen, Known | PublicationRefused>
  /** notes that the reader has their result before them; answers when they first had */
  readonly see: (tenantId: string, id: string, as: Principal) => Effect.Effect<number, Known>
  readonly standing: (
    tenantId: string,
    id: string,
    reader: Reader,
    level: string,
    as: Principal,
  ) => Effect.Effect<StandingSeen, Known | PublicationRefused>
  readonly people: (
    tenantId: string,
    id: string,
    reader: Reader,
    query: PeopleQuery,
    as: Principal,
  ) => Effect.Effect<
    Page<PersonSeen> & {
      /** the reader's own line, where the page does not have it */
      readonly own: PersonSeen | null
      /** the page of this list they are on; null where it does not have them */
      readonly ownPage: number | null
      /** the units it can be narrowed to, where it is of more than one, and their kind */
      readonly parts: readonly { readonly id: string; readonly name: string }[]
      readonly partsOf: string | null
      /** the kind of unit people are told with, where they are of more than one */
      readonly unitsOf: string | null
    },
    Known | PublicationRefused
  >
}

/** what the others' results are divided into, as far as was decided */
export const columnsOf = (round: FrozenRound, { others, items }: Audience) => {
  if (others === 'groups') return mainGroups(round.groups).map(({ id, name }) => ({ id, name }))
  if (others !== 'items') return []
  const shown = new Set(items)
  return itemsInOrder(round.groups, round.items)
    .filter(({ id }) => shown.has(id))
    .map(({ id, title }) => ({ id, name: title }))
}

/** where somebody stands in as many of their units as places are told in */
export const placesFor = (
  sheet: Sheet,
  person: number,
  { ranks }: Pick<Audience, 'ranks'>,
  ties: readonly number[],
): readonly Place[] => {
  const wanted = sheet.levelsOf(ranks)
  const places: Place[] = []
  for (const { id: level } of sheet.levels) {
    if (!wanted.has(level)) continue
    const at = sheet.standsIn(person, level)
    if (at === undefined) continue
    const of = sheet.among(at).length
    // units stand in one another, so one of the same size holds the same people
    if (places.at(-1)?.of === of) continue
    const unit = at === null ? null : sheet.units[at]!
    places.push({
      level,
      unit: unit === null ? null : { id: unit.id, name: unit.name },
      place: sheet.places(level, ties)[person]!,
      of,
    })
  }
  return places
}

export const showingOf = ({
  withDb,
  history,
  requirePublisher,
  find,
  standings,
  sheetFor,
}: Services): Showing => {
  /**
   * A publication as one of its people has it before them. One that is not
   * open to them yet answers as one that is not there, and so does one of a
   * round they have no part in.
   */
  const before = Effect.fnUntraced(function* (
    tenantId: string,
    id: string,
    reader: Reader,
    as: Principal,
  ) {
    const publication = yield* find(tenantId, id)
    const { round, publications, now, of } = yield* standings(tenantId, publication.batchId)
    const standing = of(id)
    const previous = previousOf(publications, of, id)
    const stage = stageAt(round.stages, now)
    const appeals = {
      open: round.status === 'active' && stage?.appeals === true && standing.state === 'open',
      until: stage?.endsAt ?? null,
    }
    const found = { publication, standing, round, appeals, previous }
    if (reader.kind === 'as') {
      yield* requirePublisher(tenantId, publication.batchId, as)
      const audience = reader.audience ?? publication.audience
      if (!audienceFits(audience, frameOf(publication.round))) {
        return yield* new PublicationRefused({ reason: 'audience-unknown' })
      }
      const account = yield* withDb(
        accountOf(tenantId, id, { participantId: reader.participantId }),
      )
      if (account === null) return yield* new PublicationNotFound()
      return { ...found, account, audience, listed: standing.state !== 'ended' }
    }
    if (standing.state !== 'open' && standing.state !== 'ended') {
      return yield* new PublicationNotFound()
    }
    const account = yield* withDb(accountOf(tenantId, id, { userId: as.userId }))
    if (account === null) {
      const participant = yield* history
        .participantOf(tenantId, publication.batchId, as.userId)
        .pipe(Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', (gone) => Effect.die(gone)))
      if (participant === null) return yield* new PublicationNotFound()
    }
    return {
      ...found,
      account,
      audience: publication.audience,
      listed: account !== null && standing.state === 'open',
    }
  })

  const listOf = (
    sheet: Sheet,
    round: FrozenRound,
    audience: Audience,
    person: number,
  ): ListSeen | null => {
    const { others: shows, within, numbers, ranks } = audience
    if (shows === 'none') return null
    const unit = within === null ? null : sheet.standsIn(person, within)
    return {
      shows,
      numbers,
      order: audience.order,
      // a list in the order of its results is a ranking by itself
      orders: [
        ...(ranks.length > 0 ? (['rank'] as const) : []),
        ...(numbers ? (['number'] as const) : []),
        'name',
      ],
      within:
        within === null || unit == null ? null : { level: within, name: sheet.units[unit]!.name },
      columns: columnsOf(round, audience),
    }
  }

  /** what became of the claims that count for something else than in the one before */
  const movedSince = Effect.fnUntraced(function* (
    tenantId: string,
    account: AccountWhole,
    previous: PublicationRow | undefined,
    until: number,
  ) {
    if (previous === undefined) return null
    const earlier = yield* withDb(accountOf(tenantId, previous.id, { userId: account.userId }))
    if (earlier === null) return null
    const moves = movesOf(earlier, account)
    const conclusions = yield* history.conclusions(
      tenantId,
      moves.flatMap(({ entryId }) => (entryId === null ? [] : [entryId])),
      { after: previous.asOf, until },
    )
    return {
      id: previous.id,
      name: previous.name,
      total: earlier.total,
      moves: moves.map((move) => ({
        ...move,
        by: conclusions.get(move.entryId ?? '')?.by ?? null,
      })),
    }
  })

  return {
    mine: Effect.fn('Publications.mine')(function* (tenantId, batchId, as) {
      const participant = yield* history.participantOf(tenantId, batchId, as.userId)
      if (participant === null) {
        return yield* new AccessDenied({ reason: 'not one of the people of this round' })
      }
      const { round, publications, of } = yield* standings(tenantId, batchId)
      const [totals, seen] = yield* withDb(
        Effect.all([totalsOf(tenantId, batchId, as.userId), seenBy(tenantId, batchId, as.userId)]),
      )
      return {
        timezone: round.timezone,
        publications: publications
          .map((publication) => ({ publication, standing: of(publication.id) }))
          .filter(
            ({ standing: { state, opensAt } }) =>
              // one that is on its way is announced once it is known when
              state === 'open' || state === 'ended' || (state === 'scheduled' && opensAt !== null),
          )
          .map(({ publication, standing }) => ({
            publication,
            standing,
            total: standing.state === 'scheduled' ? null : (totals.get(publication.id) ?? null),
            seenAt: seen.get(publication.id) ?? null,
          })),
      }
    }),

    read: Effect.fn('Publications.read')(function* (tenantId, id, reader, as) {
      const { publication, standing, round, appeals, previous, account, audience, listed } =
        yield* before(tenantId, id, reader, as)
      const read = { publication, standing, timezone: round.timezone, appeals }
      if (account === null) {
        return { ...read, seenAt: null, list: null, listOver: false, mine: null }
      }
      const sheet = yield* sheetFor(tenantId, publication)
      const person = sheet.participantOf(account.participantId)!
      return {
        ...read,
        seenAt: yield* withDb(viewOf(tenantId, id, account.participantId)),
        list: listed ? listOf(sheet, publication.round, audience, person) : null,
        listOver: !listed && audience.others !== 'none',
        mine: {
          ...(yield* accountRead({ history }, tenantId, publication.round, account)),
          places: placesFor(sheet, person, audience, tiesIn(publication.round, audience)),
          previous: yield* movedSince(tenantId, account, previous, publication.asOf),
          since: yield* history.claimsSince(
            tenantId,
            publication.batchId,
            account.participantId,
            publication.position,
          ),
        },
      }
    }),

    see: Effect.fn('Publications.see')(function* (tenantId, id, as) {
      const { account } = yield* before(tenantId, id, { kind: 'own' }, as).pipe(
        // only decisions somebody handed over are refused, and these are the saved ones
        Effect.catchTag('ASSESSMENT_PUBLICATION_REFUSED', Effect.die),
      )
      if (account === null) return yield* new PublicationNotFound()
      const { participantId } = account
      return yield* withDb(
        Effect.gen(function* () {
          yield* noteView(tenantId, id, participantId)
          return (yield* viewOf(tenantId, id, participantId))!
        }),
      )
    }),

    standing: Effect.fn('Publications.standing')(function* (tenantId, id, reader, level, as) {
      const { publication, account, audience } = yield* before(tenantId, id, reader, as)
      const sheet = yield* sheetFor(tenantId, publication)
      if (account === null || !sheet.levelsOf(audience.ranks).has(level)) {
        return yield* new AccessDenied({ reason: 'places are not told within this' })
      }
      const person = sheet.participantOf(account.participantId)!
      const unit = sheet.standsIn(person, level)
      if (unit === undefined) {
        return yield* new AccessDenied({ reason: 'not in any unit of this kind' })
      }
      const people = sheet.among(unit).length
      if (people < ENOUGH) return { people, rows: null }
      const { total, parts } = sheet.people[person]!
      const groups = mainGroups(publication.round.groups)
      return {
        people,
        rows: sheet.lies(unit, 'itself').map(({ mean, bins, lowest, highest }, column) => {
          const own = column === 0 ? total : parts[column - 1]!
          const group = column === 0 ? null : groups[column - 1]!
          return {
            id: group?.id ?? null,
            name: group?.name ?? '',
            own: amountOf(own),
            mean: amountOf(mean),
            bins,
            at: binOf(own, lowest, highest),
          }
        }),
      }
    }),

    people: Effect.fn('Publications.people')(function* (tenantId, id, reader, query, as) {
      const { publication, account, audience, listed } = yield* before(tenantId, id, reader, as)
      const { round } = publication
      if (account === null || !listed || audience.others === 'none') {
        return yield* new AccessDenied({ reason: 'the results of others are not shown' })
      }
      const sheet = yield* sheetFor(tenantId, publication)
      const ties = tiesIn(round, audience)
      const self = sheet.participantOf(account.participantId)!
      const list = listOf(sheet, round, audience, self)!
      const level =
        query.level !== undefined && sheet.levelsOf(audience.ranks).has(query.level)
          ? query.level
          : null
      const scope = (kind: string | null) => {
        const unit = kind === null ? null : sheet.standsIn(self, kind)
        return unit === undefined ? undefined : sheet.among(unit)
      }
      const counted = scope(level)
      if (counted === undefined) {
        return yield* new AccessDenied({ reason: 'not in any unit of this kind' })
      }
      // whoever has no unit to share sees nobody else; and of the unit the
      // places are of and the one the list stops at, the smaller is in the other
      const opened = scope(audience.within) ?? [self]
      const reached = counted.length < opened.length ? counted : opened
      const within = new Set(reached)

      const kindOf = (typeId: string | undefined) =>
        round.unitTypes.find(({ id: kind }) => kind === typeId)?.name ?? null
      const parts = partsOf(sheet, reached)
      const wanted = query.unitId === undefined ? undefined : sheet.unitOf(query.unitId)
      const under = wanted === undefined ? null : new Set(sheet.among(wanted))
      const sought = (query.q ?? '').trim().toLocaleLowerCase()
      const matches = (at: number) => {
        if (sought === '') return true
        const { name, number, units } = sheet.people[at]!
        return [name, ...(list.numbers ? [number] : []), sheet.units[units[0] ?? -1]?.name].some(
          (word) => word?.toLocaleLowerCase().includes(sought) === true,
        )
      }
      const order =
        query.order !== undefined && list.orders.includes(query.order) ? query.order : list.order
      const chosen = sheet
        .inOrder(order, ties)
        .filter((at) => within.has(at) && (under === null || under.has(at)) && matches(at))
      const window = pageWindow(query.page, query.limit, chosen.length)
      const shown = chosen.slice(window.offset, window.offset + query.limit)
      const places = level === null ? null : sheet.places(level, ties)
      const pinned = shown.includes(self) || sought !== '' || under !== null ? [] : [self]
      const ids = [...pinned, ...shown].map((at) => sheet.people[at]!.id)
      const amounts =
        list.shows === 'items' ? yield* withDb(itemAmountsOf(tenantId, id, ids)) : undefined
      const seen = (at: number) =>
        personSeen(sheet, at, {
          list,
          self,
          place: places?.[at] ?? null,
          amounts,
        })
      return {
        items: shown.map(seen),
        total: chosen.length,
        page: window.page,
        pageSize: query.limit,
        own: pinned.length === 0 ? null : seen(self),
        ownPage: chosen.includes(self) ? Math.floor(chosen.indexOf(self) / query.limit) + 1 : null,
        parts: parts.map((unit) => ({ id: sheet.units[unit]!.id, name: sheet.units[unit]!.name })),
        partsOf: kindOf(sheet.units[parts[0] ?? -1]?.typeId),
        unitsOf: parts.length === 0 ? null : kindOf(ownKind(sheet, reached)),
      }
    }),
  }
}

const personSeen = (
  sheet: Sheet,
  at: number,
  told: {
    readonly list: ListSeen
    readonly self: number
    readonly place: number | null
    readonly amounts: ReadonlyMap<string, Readonly<Record<string, string>>> | undefined
  },
): PersonSeen => {
  const { list, self, place, amounts } = told
  const { id, name, number, units, total, parts } = sheet.people[at]!
  return {
    id,
    displayName: name,
    businessNo: list.numbers ? number : null,
    tag: !list.numbers && number !== null && sheet.namesake(at) ? number.slice(-TAG) : null,
    unit: sheet.units[units[0] ?? -1]?.name ?? null,
    self: at === self,
    total: amountOf(total),
    place: place === 0 ? null : place,
    values: list.columns.map((column, index) =>
      list.shows === 'groups'
        ? amountOf(parts[index] ?? 0)
        : (amounts?.get(id)?.[column.id] ?? null),
    ),
  }
}

/** the kind of unit most of these people stand in themselves */
const ownKind = (sheet: Sheet, people: readonly number[]): string | undefined => {
  const kinds = new Map<string, number>()
  for (const at of people) {
    const kind = sheet.units[sheet.people[at]!.units[0] ?? -1]?.typeId
    if (kind !== undefined) kinds.set(kind, (kinds.get(kind) ?? 0) + 1)
  }
  return [...kinds].sort(([, a], [, b]) => b - a)[0]?.[0]
}

/**
 * The units these people can be told apart by: those of the narrowest kind
 * that a menu has room for. None where all of them are of one.
 */
export const partsOf = (sheet: Sheet, people: readonly number[]): readonly number[] => {
  let widest: readonly number[] = []
  for (const { id: level } of sheet.levels) {
    if (level === WHOLE) continue
    const found = new Set<number>()
    for (const at of people) {
      const unit = sheet.standsIn(at, level)
      if (unit != null) found.add(unit)
    }
    if (found.size < 2) continue
    widest = [...found].sort((a, b) => a - b)
    if (found.size <= MOST_PARTS) return widest
  }
  return widest
}
