import { Effect } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { type BadRequest, pageNumber, pageSize } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import type { FieldColumn } from '../claims-table/columns.ts'
import type { TablePage } from '../claims-table/read-db.ts'
import { placesUnder, unitsWith } from '../claims-table/units-db.ts'
import type { StoodUnit } from '../claims-table/units.ts'
import { identityPartsOf, type LinePart, lineOf } from '../entry/identity.ts'
import { type BatchNotFound, EntryNotFound, type ItemNotFound } from '../errors.ts'
import type { ScoringRuntimeCatalog } from '../plugin.ts'
import { type ListRequest, makeTableOf } from '../round-claims/asking.ts'
import {
  claimRowsOf,
  type ClaimScope,
  claimsPage,
  LATEST_RECORDED,
  type RecordingAct,
} from '../round-claims/claims-db.ts'
import { worthOfOne } from '../round-claims/worths.ts'
import { dieQuery } from '../server/context.ts'
import { officeActCount, revocationsOf } from './acts-db.ts'
import type { OfficeAsking, OfficeDeps, OfficeScope } from './asking.ts'
import { makeRecordLines, type RecordLine } from './lines.ts'
import {
  officePeopleCount,
  officePeoplePage,
  officePeoplePlaces,
  officeReachCount,
} from './people-db.ts'
import {
  recordedPeople,
  revokedCount,
  revokedPage,
  revokedPlaces,
  type RevokedSought,
} from './records-db.ts'
import { refusalOf, type TargetPerson } from './targets.ts'

// What the office has recorded in a round, for whoever may record in it: how
// far each question has got, the records themselves, who has none yet, and
// what was taken back.

export interface OfficeContents {
  readonly items: readonly {
    readonly itemId: string
    /** how many people have something recorded on it */
    readonly recorded: number
  }[]
  /** how many people the reader may record on */
  readonly people: number
  readonly acts: number
}

/** who and what somebody looks for beside the records themselves */
export interface BesideRequest {
  readonly itemId?: string | undefined
  readonly unitId?: string | undefined
  readonly search?: string | undefined
}

export interface OfficeRecordsRequest extends ListRequest {
  readonly act?: RecordingAct | undefined
  readonly page?: string | undefined
  readonly limit?: string | undefined
  readonly focus?: string | undefined
}

export interface OfficeRecordsPage extends Pick<
  TablePage,
  'total' | 'page' | 'people' | 'facts' | 'firstId' | 'at'
> {
  readonly items: readonly RecordLine[]
  readonly pageSize: number
  readonly fields: readonly FieldColumn[]
  readonly units: readonly StoodUnit[]
}

export interface RevokedLine {
  readonly entryId: string
  readonly itemId: string
  readonly itemTitle: string
  readonly participantId: string
  readonly participantName: string
  readonly businessNo: string | null
  readonly unitName: string | null
  readonly name: readonly LinePart[]
  readonly at: number
  readonly byName: string | null
  readonly reason: string | null
}

interface Paged<Row> {
  readonly items: readonly Row[]
  /** the units there are some of them in, for the list to be narrowed to one */
  readonly units: readonly StoodUnit[]
  readonly total: number
  readonly page: number
  readonly pageSize: number
}

type Refusal = BatchNotFound | AccessDenied

export interface OfficeReading {
  readonly getOfficeContents: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<OfficeContents, Refusal>
  /** how many people have none yet, where a question is open, and how many records were taken back */
  readonly countBesideRecords: (
    tenantId: string,
    batchId: string,
    request: BesideRequest,
    as: Principal,
  ) => Effect.Effect<{ readonly open: number | null; readonly revoked: number }, Refusal>
  readonly listOfficeRecords: (
    tenantId: string,
    batchId: string,
    request: OfficeRecordsRequest,
    locale: SupportedLocale,
    as: Principal,
  ) => Effect.Effect<OfficeRecordsPage, Refusal | BadRequest, ScoringRuntimeCatalog>
  /** one record, wherever it was met: also one that was taken back */
  readonly getOfficeRecord: (
    tenantId: string,
    batchId: string,
    entryId: string,
    as: Principal,
  ) => Effect.Effect<RecordLine, Refusal | EntryNotFound, ScoringRuntimeCatalog>
  /** the people nothing is recorded for on a question */
  readonly listUnrecorded: (
    tenantId: string,
    batchId: string,
    request: BesideRequest & {
      readonly itemId: string
      readonly page?: string | undefined
      readonly limit?: string | undefined
    },
    as: Principal,
  ) => Effect.Effect<Paged<TargetPerson>, Refusal | ItemNotFound>
  readonly listRevokedRecords: (
    tenantId: string,
    batchId: string,
    request: BesideRequest & {
      readonly page?: string | undefined
      readonly limit?: string | undefined
    },
    as: Principal,
  ) => Effect.Effect<Paged<RevokedLine>, Refusal>
}

/** how many of them a page holds, unless somebody says */
const PAGE = 50

export const makeOfficeReading = (
  deps: OfficeDeps,
  { readerOf, questionOf }: OfficeAsking,
): OfficeReading => {
  const { withDb, recordGate } = deps
  const tableOf = makeTableOf(deps)
  const linesOf = makeRecordLines(deps)
  /** everything of one read at one moment */
  const together = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    dieQuery(withDb(transaction(effect, { isolation: 'repeatable read', readOnly: true })))
  const underOf = ({ tenantId, batchId }: OfficeScope, unitId: string | undefined) =>
    unitId === undefined ? Effect.succeed(null) : placesUnder(tenantId, batchId, unitId)
  const revokedAs = (scope: OfficeScope, request: BesideRequest) =>
    Effect.map(underOf(scope, request.unitId), (under): RevokedSought => ({
      itemId: request.itemId ?? null,
      under,
      search: request.search?.trim() ?? '',
    }))

  return {
    getOfficeContents: Effect.fn('Assessment.getOfficeContents')(function* (tenantId, batchId, as) {
      const { scope } = yield* readerOf(tenantId, batchId, as)
      return yield* together(
        Effect.gen(function* () {
          return {
            items: [...(yield* recordedPeople(scope))].map(([itemId, recorded]) => ({
              itemId,
              recorded,
            })),
            people: yield* officeReachCount(scope),
            acts: yield* officeActCount({ ...scope, search: '' }),
          }
        }),
      )
    }),

    countBesideRecords: Effect.fn('Assessment.countBesideRecords')(
      function* (tenantId, batchId, request, as) {
        const { scope } = yield* readerOf(tenantId, batchId, as)
        return yield* together(
          Effect.gen(function* () {
            const under = yield* underOf(scope, request.unitId)
            return {
              open:
                request.itemId === undefined
                  ? null
                  : yield* officePeopleCount(scope, request.itemId, {
                      under,
                      search: request.search,
                      open: true,
                    }),
              revoked: yield* revokedCount(scope, yield* revokedAs(scope, request)),
            }
          }),
        )
      },
    ),

    listOfficeRecords: Effect.fn('Assessment.listOfficeRecords')(
      function* (tenantId, batchId, request, locale, as) {
        const { batch, scope } = yield* readerOf(tenantId, batchId, as)
        const limit = pageSize(request.limit, PAGE)
        const { all, asked } = yield* tableOf(
          { ...scope, office: true, act: request.act },
          request,
          locale,
        )
        return yield* together(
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
        )
      },
    ),

    getOfficeRecord: Effect.fn('Assessment.getOfficeRecord')(
      function* (tenantId, batchId, entryId, as) {
        const { batch, scope } = yield* readerOf(tenantId, batchId, as)
        const one: ClaimScope = {
          ...scope,
          office: true,
          itemId: null,
          named: true,
          people: [],
          search: '',
        }
        const worths = yield* dieQuery(withDb(worthOfOne(one, entryId)))
        const [record] = yield* together(
          Effect.gen(function* () {
            const table = yield* claimsPage({
              ...one,
              only: [entryId],
              fields: [],
              worths,
              under: null,
              narrowings: [],
              order: LATEST_RECORDED,
              page: 1,
              limit: 1,
              focus: null,
            })
            return yield* linesOf(tenantId, batch, table.rows, { search: '', as })
          }),
        )
        // one refusal for a record that is not there and one that is not the
        // reader's to read
        return record ?? (yield* new EntryNotFound())
      },
    ),

    listUnrecorded: Effect.fn('Assessment.listUnrecorded')(
      function* (tenantId, batchId, request, as) {
        const { scope } = yield* readerOf(tenantId, batchId, as)
        const question = yield* questionOf(scope, request.itemId)
        const admits = yield* recordGate(as, batchId, question.id)
        const limit = pageSize(request.limit, PAGE)
        const { items, total, page, units } = yield* together(
          Effect.gen(function* () {
            const sought = { search: request.search, open: true }
            const people = yield* officePeoplePage(
              scope,
              question.id,
              { ...sought, under: yield* underOf(scope, request.unitId) },
              { page: pageNumber(request.page), limit },
            )
            // of all of them, for another unit to be turned to
            const places = yield* officePeoplePlaces(scope, question.id, sought)
            return { ...people, units: yield* unitsWith(tenantId, batchId, places) }
          }),
        )
        return {
          units,
          items: items.map((person) => ({
            ...person,
            refused: refusalOf(person, question, admits, as),
          })),
          total,
          page,
          pageSize: limit,
        }
      },
    ),

    listRevokedRecords: Effect.fn('Assessment.listRevokedRecords')(
      function* (tenantId, batchId, request, as) {
        const { scope } = yield* readerOf(tenantId, batchId, as)
        const limit = pageSize(request.limit, PAGE)
        return yield* together(
          Effect.gen(function* () {
            const sought = yield* revokedAs(scope, request)
            const { ids, total, page } = yield* revokedPage(scope, sought, {
              page: pageNumber(request.page),
              limit,
            })
            const places = yield* revokedPlaces(scope, { ...sought, under: null })
            const rows = yield* claimRowsOf(tenantId, ids)
            const back = yield* revocationsOf(tenantId, ids)
            return {
              units: yield* unitsWith(tenantId, batchId, places),
              items: ids.flatMap((id): readonly RevokedLine[] => {
                const row = rows.get(id)
                const how = back.get(id)
                return row === undefined || how === undefined
                  ? []
                  : [
                      {
                        entryId: id,
                        itemId: row.itemId,
                        itemTitle: row.itemTitle,
                        participantId: row.participantId,
                        participantName: row.participantName,
                        businessNo: row.businessNo,
                        unitName: row.unitName,
                        name: lineOf(identityPartsOf(row)),
                        ...how,
                      },
                    ]
              }),
              total,
              page,
              pageSize: limit,
            }
          }),
        )
      },
    ),
  }
}
