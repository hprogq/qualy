import { Effect } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { BadRequest } from '@qualy/api-kit/schema'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { oneBatch } from '../batch/db.ts'
import { movedColumn, narrowingsOf, orderOf } from '@qualy/table'
import { type FieldColumn, fieldsRead } from '../claims-table/columns.ts'
import { placesUnder } from '../claims-table/units-db.ts'
import { judgedColumnsOfItem } from '../claims-table/versions-db.ts'
import type { EntryDeps } from '../entry/deps.ts'
import { BatchNotFound } from '../errors.ts'
import { dieQuery } from '../server/context.ts'
import {
  CLAIM_COLUMNS,
  type ClaimScope,
  LATEST_FIRST,
  LATEST_RECORDED,
  type Reach,
  RECORD_COLUMNS,
  type TableAsked,
} from './claims-db.ts'
import { determinationWorthsIn } from './worths.ts'

// What somebody asks for when they ask for the claims of a round: who they
// are to it, and which claims, in which order, with which of their columns.

export interface RoundClaimsDeps extends Pick<
  EntryDeps,
  'withDb' | 'authorize' | 'authorizeSeveral' | 'requireRosterReach' | 'stageAnswers' | 'itemTypes'
> {
  /** how much of the round's claims somebody reads; nothing said is all of it */
  readonly wholeReadingOf: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<Reach | undefined, AccessDenied>
}

/** the claims asked for, as an address says it */
export interface ListRequest {
  readonly itemId?: string | undefined
  readonly people?: readonly string[] | undefined
  readonly unitId?: string | undefined
  readonly search?: string | undefined
  readonly filter?: string | undefined
  readonly sort?: string | undefined
  readonly columns?: string | undefined
  /** what the fields say: what was determined where it was, or only what was filed */
  readonly basis?: 'determined' | 'filed' | undefined
}

/**
 * The table a request comes to, and every field the question has whichever
 * of them it is read with. Asked before the page's own transaction is
 * opened: a rule may be worked out elsewhere, and no connection is held
 * while it is.
 */
export const makeTableOf = ({ withDb }: Pick<RoundClaimsDeps, 'withDb'>) =>
  Effect.fnUntraced(function* (
    of: Pick<ClaimScope, 'tenantId' | 'batchId' | 'reach' | 'office' | 'act'>,
    request: ListRequest,
    locale: SupportedLocale,
  ) {
    const { tenantId, batchId } = of
    const itemId = request.itemId ?? null
    const all: readonly FieldColumn[] =
      itemId === null
        ? []
        : yield* dieQuery(withDb(judgedColumnsOfItem(tenantId, batchId, itemId, locale)))
    const known = new Set([
      ...(of.office === true ? RECORD_COLUMNS : CLAIM_COLUMNS),
      ...all.flatMap(({ key, judged }) => (judged.length === 0 ? [key] : [key, movedColumn(key)])),
    ])
    const narrowings = narrowingsOf(request.filter, known)
    if (narrowings === null)
      return yield* new BadRequest({ message: 'the filter is not usable here' })
    const order = orderOf(request.sort, known, of.office === true ? LATEST_RECORDED : LATEST_FIRST)
    const read = fieldsRead(all, request.columns, [
      order.column,
      ...narrowings.map(({ column }) => column),
    ])
    const scope: ClaimScope = {
      ...of,
      itemId,
      // whoever is asked about by name is told of also after they left the roster
      former: (request.people ?? []).length > 0,
      people: request.people ?? [],
      search: request.search?.trim() ?? '',
    }
    const asked: Omit<TableAsked, 'page' | 'limit' | 'focus'> = {
      ...scope,
      // only what was filed: what nobody files still says what it was determined as
      fields:
        request.basis === 'filed'
          ? read.map((field) => (field.staff ? field : { ...field, judged: [] }))
          : read,
      worths: yield* dieQuery(withDb(determinationWorthsIn(scope))),
      under:
        request.unitId === undefined
          ? null
          : yield* dieQuery(withDb(placesUnder(tenantId, batchId, request.unitId))),
      narrowings,
      order,
    }
    return { all, asked }
  })

export const makeAsking = (deps: RoundClaimsDeps) => {
  const { withDb, wholeReadingOf } = deps
  /** the round, for a reader who may read claims in it at all, and whose they read */
  const readerOf = Effect.fnUntraced(function* (tenantId: string, batchId: string, as: Principal) {
    const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
    if (batch === null) return yield* new BatchNotFound()
    return { batch, reach: yield* wholeReadingOf(tenantId, batchId, as) }
  })
  return { readerOf, tableOf: makeTableOf(deps) }
}
