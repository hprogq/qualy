import { Effect } from 'effect'
import type { BatchNotFound } from '@qualy/plugin-assessment/errors'
import type { ClaimChange } from '@qualy/plugin-assessment/plugin'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import type { Audience, Shown } from '../audience.ts'
import type { FrozenAccount, FrozenRound } from '../content.ts'
import { PublicationNotFound } from '../errors.ts'
import { itemsInOrder, mainGroups } from '../paper.ts'
import { stageAt, type Standing } from '../standing.ts'
import type { Services } from './common.ts'
import {
  type AccountRow,
  accountOf,
  accountsPage,
  totalOf,
  type PublicationContentRow,
  type PublicationRow,
} from './db.ts'
import { type AccountRead, accountRead, type Page } from './reading.ts'

// What the people of a round see of a publication.
//
// Themselves, whole, from the day it opens and after it has closed. The
// others only while it is open, only as far as was decided, and never more
// than a name, a unit and what they came to: no claim of anybody else's, no
// number, no reason something was refused.
//
// Everything said about somebody else leaves through `personSeen`, and it
// picks what to say rather than what to leave out.

/** how many characters of a number tell two people of the same name apart */
const TAG = 4

export interface PersonSeen {
  readonly id: string
  readonly displayName: string
  readonly tag: string | null
  readonly units: readonly string[]
  readonly self: boolean
  readonly total: string
  readonly rank: Rank | null
  readonly values: readonly (string | null)[]
}

export interface Rank {
  readonly place: number
  readonly of: number
}

export interface Mine extends AccountRead {
  readonly rank: Rank | null
  /** the unit it is counted within; null for the whole round */
  readonly rankWithin: { readonly id: string; readonly name: string } | null
  /** what they came to in the one before it, when they were in it */
  readonly previous: { readonly name: string; readonly total: string } | null
  readonly since: readonly ClaimChange[]
}

export interface PublicationSeen {
  readonly publication: PublicationContentRow
  readonly standing: Standing
  readonly timezone: string
  /** whether a conclusion can be contested in the stage now in force */
  readonly appeals: boolean
  readonly others: { readonly shown: Shown; readonly within: string | null }
  readonly mine: Mine | null
}

/** the reader, or somebody whoever publishes wants to see it as */
type Reader = { readonly as: string | null }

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
      }[]
    },
    BatchNotFound | AccessDenied
  >
  readonly read: (
    tenantId: string,
    id: string,
    reader: Reader,
    as: Principal,
  ) => Effect.Effect<PublicationSeen, PublicationNotFound | AccessDenied>
  readonly people: (
    tenantId: string,
    id: string,
    query: Reader & {
      readonly q?: string | undefined
      readonly unitId?: string | undefined
      readonly page: number
      readonly limit: number
    },
    as: Principal,
  ) => Effect.Effect<
    Page<PersonSeen> & {
      readonly columns: readonly { readonly id: string; readonly name: string }[]
      readonly ranked: boolean
      readonly rankedWithin: string | null
      readonly within: string | null
    },
    PublicationNotFound | AccessDenied
  >
}

/** the unit of a kind somebody stands in */
const unitOf = (units: FrozenAccount['units'], typeId: string | null) =>
  typeId === null ? null : (units.find((unit) => unit.typeId === typeId) ?? null)

export const rankOf = ({ place, of }: Pick<AccountRow, 'place' | 'of'>): Rank | null =>
  place === null ? null : { place, of }

/** what the others' results are divided into, as far as was decided */
const columnsOf = (round: FrozenRound, { others, items }: Audience) => {
  if (others === 'groups') return mainGroups(round.groups).map(({ id, name }) => ({ id, name }))
  if (others !== 'items') return []
  const shown = new Set(items)
  return itemsInOrder(round.groups, round.items)
    .filter(({ id }) => shown.has(id))
    .map(({ id, title }) => ({ id, name: title }))
}

const personSeen = (
  row: AccountRow,
  audience: Audience,
  columns: readonly { readonly id: string }[],
  self: string,
): PersonSeen => {
  const parts = audience.others === 'groups' ? row.groups : row.items
  return {
    id: row.id,
    displayName: row.displayName,
    tag: row.namesake && row.businessNo !== null ? row.businessNo.slice(-TAG) : null,
    units: row.units.map(({ name }) => name),
    self: row.participantId === self,
    total: row.total,
    rank: audience.ranks ? rankOf(row) : null,
    values: columns.map(({ id }) => parts[id] ?? null),
  }
}

export const showingOf = ({
  withDb,
  history,
  requirePublisher,
  find,
  standings,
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
    // the last one people could see before this one is, or will be, on show
    const opens = standing.opensAt ?? Infinity
    const previous = publications
      .map((one) => ({ one, at: of(one.id) }))
      .filter(
        ({ one, at }) =>
          one.id !== id &&
          (at.state === 'open' || at.state === 'ended') &&
          at.opensAt !== null &&
          at.opensAt < opens,
      )
      .sort((a, b) => b.at.opensAt! - a.at.opensAt!)
      .at(0)?.one
    const appeals = round.status === 'active' && (stageAt(round.stages, now)?.appeals ?? false)
    const { audience } = publication
    if (reader.as !== null) {
      yield* requirePublisher(tenantId, publication.batchId, as)
      const account = yield* withDb(accountOf(tenantId, id, audience, { participantId: reader.as }))
      if (account === null) return yield* new PublicationNotFound()
      return { publication, standing, round, appeals, previous, account, others: audience.others }
    }
    if (standing.state !== 'open' && standing.state !== 'ended') {
      return yield* new PublicationNotFound()
    }
    const account = yield* withDb(accountOf(tenantId, id, audience, { userId: as.userId }))
    if (account === null) {
      const participant = yield* history
        .participantOf(tenantId, publication.batchId, as.userId)
        .pipe(Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', (gone) => Effect.die(gone)))
      if (participant === null) return yield* new PublicationNotFound()
    }
    return {
      publication,
      standing,
      round,
      appeals,
      previous,
      account,
      others: account !== null && standing.state === 'open' ? audience.others : 'none',
    }
  })

  return {
    mine: Effect.fn('Publications.mine')(function* (tenantId, batchId, as) {
      const participant = yield* history.participantOf(tenantId, batchId, as.userId)
      if (participant === null) {
        return yield* new AccessDenied({ reason: 'not one of the people of this round' })
      }
      const { round, publications, of } = yield* standings(tenantId, batchId)
      return {
        timezone: round.timezone,
        publications: publications
          .map((publication) => ({ publication, standing: of(publication.id) }))
          .filter(
            ({ standing: { state, opensAt } }) =>
              // one that is on its way is announced once it is known when
              state === 'open' || state === 'ended' || (state === 'scheduled' && opensAt !== null),
          ),
      }
    }),

    read: Effect.fn('Publications.read')(function* (tenantId, id, reader, as) {
      const { publication, standing, round, appeals, previous, account, others } = yield* before(
        tenantId,
        id,
        reader,
        as,
      )
      const { audience, batchId, position } = publication
      const came =
        previous === undefined || account === null
          ? null
          : yield* withDb(totalOf(tenantId, previous.id, account.userId))
      return {
        publication,
        standing,
        timezone: round.timezone,
        appeals,
        others: {
          shown: others,
          within:
            account === null || others === 'none'
              ? null
              : (unitOf(account.units, audience.within)?.name ?? null),
        },
        mine:
          account === null
            ? null
            : {
                ...(yield* accountRead({ history }, tenantId, publication.round, account)),
                rank: audience.ranks ? rankOf(account) : null,
                rankWithin: unitOf(account.units, audience.rankWithin),
                previous:
                  previous === undefined || came === null
                    ? null
                    : { name: previous.name, total: came },
                since: yield* history.claimsSince(
                  tenantId,
                  batchId,
                  account.participantId,
                  position,
                ),
              },
      }
    }),

    people: Effect.fn('Publications.people')(function* (
      tenantId,
      id,
      { q, unitId, page, limit, ...reader },
      as,
    ) {
      const { publication, account, others } = yield* before(tenantId, id, reader, as)
      if (account === null || others === 'none') {
        return yield* new AccessDenied({ reason: 'the results of others are not shown' })
      }
      const { audience, round } = publication
      const unit = unitOf(account.units, audience.within)
      const columns = columnsOf(round, audience)
      const found = yield* withDb(
        accountsPage(tenantId, id, audience, {
          page,
          limit,
          ...(q === undefined ? {} : { q }),
          ...(unitId === undefined ? {} : { unitId }),
          ...(audience.within === null
            ? {}
            : unit === null
              ? { only: account.participantId }
              : { within: { typeId: audience.within, id: unit.id } }),
          // a list in the order of its results is a ranking by itself
          sort: audience.ranks ? 'rank' : 'name',
        }),
      )
      return {
        ...found,
        items: found.items.map((row) => personSeen(row, audience, columns, account.participantId)),
        columns,
        ranked: audience.ranks,
        rankedWithin: round.unitTypes.find((kind) => kind.id === audience.rankWithin)?.name ?? null,
        within: unit?.name ?? null,
      }
    }),
  }
}
