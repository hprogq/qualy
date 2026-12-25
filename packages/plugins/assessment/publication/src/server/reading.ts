import { Effect } from 'effect'
import type { BatchNotFound, ScoringUnavailable } from '@qualy/plugin-assessment/errors'
import type {
  ClaimVersion,
  ItemVersion,
  ScoringRuntimeCatalog,
  StageWindow,
} from '@qualy/plugin-assessment/plugin'
import { pageWindow } from '@qualy/api-kit/schema'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { type Difference, differencesOf, heldOf, isIntact, sameFrame } from '../content.ts'
import { PublicationNotFound } from '../errors.ts'
import { stageAt, type Standing, stillAhead } from '../standing.ts'
import type { Services } from './common.ts'
import {
  type AccountRow,
  type AccountsFilter,
  type AccountWhole,
  accountOf,
  accountsPage,
  wholeAccountsOf,
  eventsPage,
  namesOf,
  type PublicationContentRow,
  type PublicationRow,
  unitsOf,
} from './db.ts'

// What whoever publishes reads: all of the copy, and how it lies beside the
// round as it is now or another copy of it.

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
  /** the stages it could follow */
  readonly stages: readonly StageWindow[]
  readonly timezone: string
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
  const { id, place: _place, of: _of, ...account } = whole
  if (!isIntact(account)) {
    return yield* Effect.die(new Error(`published account ${id} is not what was published`))
  }
  const versions = yield* history.versions(tenantId, {
    items: round.items.map(({ revisionId }) => revisionId),
    claims: account.claims.flatMap(({ revisionId }) => (revisionId === null ? [] : [revisionId])),
  })
  return { account: whole, round, versions } satisfies AccountRead
})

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
  readonly accounts: (
    tenantId: string,
    id: string,
    filter: AccountsFilter,
    as: Principal,
  ) => Effect.Effect<
    Page<AccountRow> & {
      readonly round: PublicationContentRow['round']
      readonly units: readonly {
        readonly id: string
        readonly typeId: string
        readonly name: string
        readonly people: number
      }[]
    },
    Known
  >
  readonly account: (
    tenantId: string,
    id: string,
    participantId: string,
    as: Principal,
  ) => Effect.Effect<AccountRead, Known>
  /** against another copy of the same round, or the round as it is now */
  readonly differences: (
    tenantId: string,
    id: string,
    against: string | null,
    page: { readonly page: number; readonly limit: number },
    as: Principal,
  ) => Effect.Effect<
    Page<Difference> & {
      readonly at: number
      /** whether both were asked and added up by the same rules */
      readonly frame: boolean
    },
    Known | ScoringUnavailable,
    ScoringRuntimeCatalog
  >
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

export const readingOf = ({
  withDb,
  history,
  requireRound,
  requirePublisher,
  find,
  standings,
}: Services): Reading => {
  const known = Effect.fnUntraced(function* (tenantId: string, id: string, as: Principal) {
    const publication = yield* find(tenantId, id)
    yield* requirePublisher(tenantId, publication.batchId, as)
    return publication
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
        stages: round.stages.filter((stage) => stillAhead(stage, now)),
        timezone: round.timezone,
      }
    }),

    accounts: Effect.fn('Publications.accounts')(function* (tenantId, id, filter, as) {
      const { audience, round } = yield* known(tenantId, id, as)
      return {
        ...(yield* withDb(accountsPage(tenantId, id, audience, { ...filter, numbers: true }))),
        round,
        units: (yield* withDb(unitsOf(tenantId, id))).map(({ unitId, unitName, ...unit }) => ({
          ...unit,
          id: unitId,
          name: unitName,
        })),
      }
    }),

    account: Effect.fn('Publications.account')(function* (tenantId, id, participantId, as) {
      const { audience, round } = yield* known(tenantId, id, as)
      const account = yield* withDb(accountOf(tenantId, id, audience, { participantId }))
      if (account === null) return yield* new PublicationNotFound()
      return yield* accountRead({ history }, tenantId, round, account)
    }),

    differences: Effect.fn('Publications.differences')(function* (
      tenantId,
      id,
      against,
      { page, limit },
      as,
    ) {
      const publication = yield* known(tenantId, id, as)
      const { batchId } = publication
      const published = yield* withDb(wholeAccountsOf(tenantId, id))
      const other = Effect.gen(function* () {
        if (against !== null) {
          const { batchId: its, asOf, round } = yield* find(tenantId, against)
          if (its !== batchId) return yield* new PublicationNotFound()
          return { at: asOf, round, people: yield* withDb(wholeAccountsOf(tenantId, against)) }
        }
        const moment = yield* history.moment(tenantId, batchId, null).pipe(
          Effect.catchTags({
            ASSESSMENT_BATCH_NOT_FOUND: Effect.die,
            // it was taken back to being written: there is nothing now to compare with
            ASSESSMENT_MOMENT_REFUSED: () => Effect.succeed(null),
          }),
        )
        if (moment === null) {
          return { at: publication.asOf, round: publication.round, people: published }
        }
        const round = yield* history.read(tenantId, batchId, moment.position)
        return { at: moment.at, round, people: heldOf(round) }
      })
      const { at, round, people } = yield* other
      const found = differencesOf(published, people).filter(
        // what somebody came to, and not every step of a claim on its way there
        ({ amounts }) => amounts,
      )
      const window = pageWindow(page, limit, found.length)
      return {
        at,
        frame: sameFrame(publication.round, round),
        items: found.slice(window.offset, window.offset + limit),
        total: found.length,
        page: window.page,
        pageSize: limit,
      }
    }),

    events: Effect.fn('Publications.events')(function* (tenantId, id, page, as) {
      yield* known(tenantId, id, as)
      return yield* withDb(eventsPage(tenantId, id, page))
    }),
  }
}
