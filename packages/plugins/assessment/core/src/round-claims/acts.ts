import { Effect } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { BadRequest, pageNumber, pageSize } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { oneBatch } from '../batch/db.ts'
import { narrowingsOf, orderOf } from '../claims-table/columns.ts'
import type { TablePage } from '../claims-table/read-db.ts'
import { pathOfUnit, unitsWith } from '../claims-table/units-db.ts'
import type { StepName } from '../entry/course.ts'
import { identityPartsOf, type LinePart, lineOf } from '../entry/identity.ts'
import { BatchNotFound } from '../errors.ts'
import { chainNames } from '../review/chain-db.ts'
import { dieQuery } from '../server/context.ts'
import {
  ACT_COLUMNS,
  actRowsOf,
  type ActRow,
  type ActScope,
  actsPage,
  doersOf,
  LATEST_ACT_FIRST,
} from './acts-db.ts'
import { type ActChange, changesOf } from './changes-db.ts'
import type { RoundClaimsDeps } from './asking.ts'
import type { Verdict } from './verdicts.ts'

// Every act of review of a round, whoever did it, for whoever answers for the
// round (§32.123 ③).

export interface ActLine {
  readonly id: string
  readonly at: number
  readonly verdict: Verdict
  readonly by: { readonly id: string; readonly name: string | null } | null
  readonly step: StepName | null
  readonly entryId: string
  readonly itemId: string
  readonly itemTitle: string
  readonly participantId: string
  readonly participantName: string
  readonly businessNo: string | null
  readonly unitName: string | null
  /** what the claim was called, as it was judged */
  readonly name: readonly LinePart[]
  /** the reason picked, and what was said beside it */
  readonly reason: string | null
  readonly comment: string | null
  readonly change: ActChange | null
  /** how long its step had been the one to act; null for what was done outside any round */
  readonly took: number | null
}

export interface ActsPageView extends Pick<
  TablePage,
  'total' | 'page' | 'people' | 'facts' | 'firstId' | 'at'
> {
  readonly items: readonly ActLine[]
  readonly pageSize: number
  readonly units: Effect.Success<ReturnType<typeof unitsWith>>
  /** whoever acted at all, for a column of ids to be read as names */
  readonly doers: readonly {
    readonly id: string
    readonly name: string | null
    readonly many: number
  }[]
}

export interface ActsRequest {
  readonly page?: string | undefined
  readonly limit?: string | undefined
  readonly people?: readonly string[] | undefined
  readonly unitId?: string | undefined
  readonly search?: string | undefined
  readonly filter?: string | undefined
  readonly sort?: string | undefined
  readonly focus?: string | undefined
  readonly since?: number | undefined
}

export interface RoundActs {
  readonly listRoundActs: (
    tenantId: string,
    batchId: string,
    request: ActsRequest,
    locale: SupportedLocale,
    as: Principal,
  ) => Effect.Effect<ActsPageView, BatchNotFound | AccessDenied | BadRequest>
}

const PAGE = 50

/** what several names, and a reason and its words, are joined with where they are read */
export const betweenIn = (locale: SupportedLocale) =>
  locale === 'zh-CN' ? { names: '、', reason: '：' } : { names: ', ', reason: ': ' }

/** the names of the steps these acts were done at */
const stepsOf = (tenantId: string, rows: readonly ActRow[]) =>
  Effect.gen(function* () {
    const stages = new Map(
      rows.flatMap(({ id, step }) => {
        const stage = step?.policy[step.route].find((one) => one.id === step.stageId)
        return stage === undefined ? [] : [[id, stage] as const]
      }),
    )
    const unnamed = [...stages.values()].filter(({ label }) => label === null)
    const names = yield* chainNames({
      tenantId,
      nodeIds: unnamed.flatMap(({ nodeId }) => (nodeId === null ? [] : [nodeId])),
      roleIds: unnamed.flatMap(({ roleIds }) => roleIds),
    })
    return (id: string): StepName | null => {
      const stage = stages.get(id)
      if (stage === undefined) return null
      return stage.label !== null
        ? { label: stage.label, nodeName: null, roleNames: [] }
        : {
            label: null,
            nodeName: stage.nodeId === null ? null : (names.nodes.get(stage.nodeId) ?? null),
            roleNames: stage.roleIds.map((role) => names.roles.get(role) ?? role),
          }
    }
  })

/** these acts as their lines say them */
export const actLinesOf = (tenantId: string, rows: readonly ActRow[]) =>
  Effect.gen(function* () {
    const stepOf = yield* stepsOf(tenantId, rows)
    const changes = yield* changesOf(
      tenantId,
      rows.filter(({ moved }) => moved),
    )
    return rows.map(
      ({
        source: _,
        step: __,
        moved: ___,
        payload,
        formConfig,
        displayConfig,
        ...row
      }): ActLine => ({
        ...row,
        step: stepOf(row.id),
        name: lineOf(identityPartsOf({ payload, formConfig, displayConfig })),
        change: changes.get(row.id) ?? null,
      }),
    )
  })

export const makeRoundActs = (deps: RoundClaimsDeps): RoundActs => ({
  listRoundActs: Effect.fn('Assessment.listRoundActs')(
    function* (tenantId, batchId, request, locale, as) {
      const batch = yield* dieQuery(deps.withDb(oneBatch(tenantId, batchId)))
      if (batch === null) return yield* new BatchNotFound()
      const reach = yield* deps.wholeReadingOf(tenantId, batchId, as)
      const known = new Set(ACT_COLUMNS)
      const narrowings = narrowingsOf(request.filter, known)
      if (narrowings === null)
        return yield* new BadRequest({ message: 'the filter is not usable here' })
      const limit = pageSize(request.limit, PAGE)
      const scope: ActScope = {
        tenantId,
        batchId,
        reach,
        readerId: as.userId,
        itemId: null,
        people: request.people ?? [],
        search: request.search?.trim() ?? '',
        since: request.since ?? null,
      }
      return yield* dieQuery(
        deps.withDb(
          transaction(
            Effect.gen(function* () {
              const under =
                request.unitId === undefined ? null : yield* pathOfUnit(tenantId, request.unitId)
              const table = yield* actsPage({
                ...scope,
                ...(request.unitId !== undefined && under === null ? { only: [] } : {}),
                under,
                narrowings,
                order: orderOf(request.sort, known, LATEST_ACT_FIRST),
                page: pageNumber(request.page),
                limit,
                focus: request.focus ?? null,
                between: betweenIn(locale),
              })
              const rows = yield* actRowsOf(
                scope,
                table.rows.map(({ id }) => id),
              )
              return {
                items: yield* actLinesOf(
                  tenantId,
                  table.rows.flatMap(({ id }) => rows.get(id) ?? []),
                ),
                total: table.total,
                page: table.page,
                pageSize: limit,
                people: table.people,
                facts: table.facts,
                units: yield* unitsWith(tenantId, table.units),
                // whatever is looked for or narrowed, a chosen one keeps a name
                doers: yield* doersOf({ ...scope, search: '', since: null }),
                firstId: table.firstId,
                at: table.at,
              }
            }),
            { isolation: 'repeatable read', readOnly: true },
          ),
        ),
      )
    },
  ),
})
