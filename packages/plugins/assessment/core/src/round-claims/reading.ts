import { Effect } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { type BadRequest, pageNumber, pageSize } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import type { FieldColumn } from '../claims-table/columns.ts'
import type { TablePage } from '../claims-table/read-db.ts'
import { unitsWith } from '../claims-table/units-db.ts'
import type { StoodUnit } from '../claims-table/units.ts'
import { type BatchNotFound, EntryNotFound } from '../errors.ts'
import type { ScoringRuntimeCatalog } from '../plugin.ts'
import { dieQuery } from '../server/context.ts'
import { actCount, actsOfEach } from './acts-db.ts'
import { type ListRequest, makeAsking, type RoundClaimsDeps } from './asking.ts'
import { claimCounts, type ClaimScope, claimsPage, LATEST_FIRST } from './claims-db.ts'
import { type ClaimLine, makeLines } from './lines.ts'
import {
  type Claimant,
  claimantsBy,
  claimantsFound,
  claimsAltogether,
  claimsOfEach,
} from './people-db.ts'
import { worthOfOne } from './worths.ts'

// Every claim of a round, for whoever answers for them: how many there are,
// whose they are, and what they say, a page at a time.

/** how many claims there are, before any of them is looked at */
export interface ClaimContents {
  readonly items: readonly {
    readonly itemId: string
    readonly all: number
    /** the ones out for review, whether or not somebody can judge them */
    readonly review: number
  }[]
  /** how many acts of review there have been on them */
  readonly acts: number
  /** whoever the address names, for their names to stand in the search */
  readonly people: readonly Claimant[]
}

export interface ClaimsPageView extends Pick<
  TablePage,
  'total' | 'page' | 'people' | 'facts' | 'firstId' | 'at'
> {
  readonly items: readonly ClaimLine[]
  readonly pageSize: number
  /** every field there is, whichever of them the page was read with */
  readonly fields: readonly FieldColumn[]
  readonly units: readonly StoodUnit[]
}

export interface ClaimsRequest extends ListRequest {
  readonly page?: string | undefined
  readonly limit?: string | undefined
  readonly focus?: string | undefined
}

/** the people a few words may mean, and whatever is looked through that holds the words */
export interface ClaimantOffer {
  readonly many: number
  readonly people: readonly (Claimant & { readonly many: number })[]
  /** how many people there are in all, of whom the closest are given */
  readonly found: number
}

type Refusal = BatchNotFound | AccessDenied

export interface RoundClaimsReading {
  readonly getClaimContents: (
    tenantId: string,
    batchId: string,
    request: { readonly people?: readonly string[] | undefined },
    as: Principal,
  ) => Effect.Effect<ClaimContents, Refusal>
  readonly listClaims: (
    tenantId: string,
    batchId: string,
    request: ClaimsRequest,
    locale: SupportedLocale,
    as: Principal,
  ) => Effect.Effect<ClaimsPageView, Refusal | BadRequest, ScoringRuntimeCatalog>
  /** one claim, wherever it was met: also one that is in no list any more */
  readonly getClaim: (
    tenantId: string,
    batchId: string,
    entryId: string,
    as: Principal,
  ) => Effect.Effect<ClaimLine, Refusal | EntryNotFound, ScoringRuntimeCatalog>
  readonly findClaimants: (
    tenantId: string,
    batchId: string,
    request: {
      readonly search: string
      readonly itemId?: string | undefined
      readonly people?: readonly string[] | undefined
      /** what is being looked through: the claims, or what reviewers did with them */
      readonly among?: 'claims' | 'acts' | undefined
    },
    as: Principal,
  ) => Effect.Effect<ClaimantOffer, Refusal>
}

/** how many claims a page of the table holds, unless somebody says */
const PAGE = 50
/** as many people as are offered at once while a name is typed */
const OFFERED = 6

export const makeRoundClaimsReading = (deps: RoundClaimsDeps): RoundClaimsReading => {
  const { withDb } = deps
  const linesOf = makeLines(deps)
  const { readerOf, tableOf } = makeAsking(deps)

  const getClaimContents: RoundClaimsReading['getClaimContents'] = Effect.fn(
    'Assessment.getClaimContents',
  )(function* (tenantId, batchId, request, as) {
    const { reach } = yield* readerOf(tenantId, batchId, as)
    const people = request.people ?? []
    const scope: ClaimScope = {
      tenantId,
      batchId,
      reach,
      itemId: null,
      // whoever is asked about by name is told of also after they left the roster
      former: people.length > 0,
      people,
      search: '',
    }
    return yield* dieQuery(
      withDb(
        transaction(
          Effect.gen(function* () {
            return {
              items: yield* claimCounts(scope),
              acts: yield* actCount({ ...scope, readerId: as.userId, since: null }),
              people: yield* claimantsBy(scope, people),
            }
          }),
          { isolation: 'repeatable read', readOnly: true },
        ),
      ),
    )
  })

  const listClaims: RoundClaimsReading['listClaims'] = Effect.fn('Assessment.listClaims')(
    function* (tenantId, batchId, request, locale, as) {
      const { batch, reach } = yield* readerOf(tenantId, batchId, as)
      const limit = pageSize(request.limit, PAGE)
      const { all, asked } = yield* tableOf({ tenantId, batchId, reach }, request, locale)
      return yield* dieQuery(
        withDb(
          transaction(
            Effect.gen(function* () {
              const table = yield* claimsPage({
                ...asked,
                page: pageNumber(request.page),
                limit,
                focus: request.focus ?? null,
              })
              return {
                items: yield* linesOf(tenantId, batch, table.rows, { search: asked.search, as }),
                total: table.total,
                page: table.page,
                pageSize: limit,
                people: table.people,
                fields: all,
                facts: table.facts,
                units: yield* unitsWith(tenantId, batchId, table.places),
                firstId: table.firstId,
                at: table.at,
              }
            }),
            { isolation: 'repeatable read', readOnly: true },
          ),
        ),
      )
    },
  )

  const getClaim: RoundClaimsReading['getClaim'] = Effect.fn('Assessment.getClaim')(
    function* (tenantId, batchId, entryId, as) {
      const { batch, reach } = yield* readerOf(tenantId, batchId, as)
      const scope: ClaimScope = {
        tenantId,
        batchId,
        reach,
        itemId: null,
        named: true,
        people: [],
        search: '',
      }
      const worths = yield* dieQuery(withDb(worthOfOne(scope, entryId)))
      const [claim] = yield* dieQuery(
        withDb(
          Effect.gen(function* () {
            const table = yield* claimsPage({
              ...scope,
              only: [entryId],
              fields: [],
              worths,
              under: null,
              narrowings: [],
              order: LATEST_FIRST,
              page: 1,
              limit: 1,
              focus: null,
            })
            return yield* linesOf(tenantId, batch, table.rows, { search: '', as })
          }),
        ),
      )
      // one refusal for a claim that is not there and one that is not the
      // reader's to read
      return claim ?? (yield* new EntryNotFound())
    },
  )

  const findClaimants: RoundClaimsReading['findClaimants'] = Effect.fn('Assessment.findClaimants')(
    function* (tenantId, batchId, request, as) {
      const { reach } = yield* readerOf(tenantId, batchId, as)
      const words = request.search.trim()
      const chosen = request.people ?? []
      const scope: ClaimScope = {
        tenantId,
        batchId,
        reach,
        itemId: request.itemId ?? null,
        people: chosen,
        search: words,
      }
      if (words === '') return { many: 0, people: [], found: 0 }
      const acts = (over: Partial<ClaimScope>) => ({
        ...scope,
        ...over,
        readerId: as.userId,
        since: null,
      })
      return yield* dieQuery(
        withDb(
          transaction(
            Effect.gen(function* () {
              const { people, found } = yield* claimantsFound(scope, {
                words,
                besides: chosen,
                limit: OFFERED,
              })
              const theirs = {
                people: people.map(({ participantId }) => participantId),
                search: '',
              }
              const many =
                people.length === 0
                  ? new Map<string, number>()
                  : request.among === 'acts'
                    ? yield* actsOfEach(acts(theirs))
                    : yield* claimsOfEach({ ...scope, ...theirs })
              return {
                many:
                  request.among === 'acts'
                    ? yield* actCount(acts({}))
                    : yield* claimsAltogether(scope),
                people: people.map((person) => ({
                  ...person,
                  many: many.get(person.participantId) ?? 0,
                })),
                found,
              }
            }),
            { isolation: 'repeatable read', readOnly: true },
          ),
        ),
      )
    },
  )

  return { getClaimContents, listClaims, getClaim, findClaimants }
}
