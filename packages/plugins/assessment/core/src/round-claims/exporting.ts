import { Effect, Semaphore } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { BadRequest } from '@qualy/api-kit/schema'
import type { Audit } from '@qualy/audit-contract/effect'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { makeWorkbook, type WorkbookWriter } from '@qualy/spreadsheet'
import { ClaimsExported } from '../actions.ts'
import { EVERY_FIELD, narrowingsOf, orderOf } from '../claims-table/columns.ts'
import { pathOfUnit } from '../claims-table/units-db.ts'
import { type BatchNotFound, ExportTooLarge } from '../errors.ts'
import type { ScoringRuntimeCatalog } from '../plugin.ts'
import { dieQuery } from '../server/context.ts'
import {
  ACT_COLUMNS,
  actRowsOf,
  actRowsOfClaims,
  type ActScope,
  actsPage,
  LATEST_ACT_FIRST,
} from './acts-db.ts'
import { type ActLine, actLinesOf, betweenIn } from './acts.ts'
import { type ListRequest, makeAsking, type RoundClaimsDeps } from './asking.ts'
import { claimRowsOf, claimsPage, type TableAsked, unitsOfClaims } from './claims-db.ts'
import { type ExportColumn, exportWords, type ExportWords } from './export-words.ts'
import { type ClaimLine, makeLines } from './lines.ts'
import { answersOf } from './match.ts'

// The claims of a round as a workbook, or what reviewers did with them: the
// ones chosen, or whatever a list is narrowed to, in its order.
//
// Read once and written a few hundred rows at a time, so that a round of tens
// of thousands of claims is a file and not a wait for everybody else. That a
// copy of it left the system is in the trail (§18); what was in it is not.

export interface ExportingDeps extends RoundClaimsDeps {
  readonly audit: Pick<typeof Audit.Service, 'record'>
  readonly businessNoLabel: (tenantId: string, locale: string) => Effect.Effect<string>
}

export interface ExportRequest extends Omit<ListRequest, 'basis'> {
  readonly of: 'claims' | 'acts'
  /** only these, whatever the list says */
  readonly ids?: readonly string[] | undefined
  /** what was done from this instant on */
  readonly since?: number | undefined
  /** the acts of review on each claim, on a sheet of their own */
  readonly course: boolean
  /** a sheet for each unit, or for each reviewer, instead of one for all of them */
  readonly sheets: 'one' | 'each'
}

export interface ExportingMethods {
  readonly exportClaims: (
    tenantId: string,
    batchId: string,
    request: ExportRequest,
    locale: SupportedLocale,
    as: Principal,
  ) => Effect.Effect<
    Uint8Array,
    BatchNotFound | AccessDenied | BadRequest | ExportTooLarge,
    ScoringRuntimeCatalog
  >
}

/** as many rows as one file holds: past this somebody narrows the list first */
export const EXPORTED_MOST = 50_000
/** as many rows as are read, and written, at once */
const AT_ONCE = 500

/** how many files are being made at a time in the whole process; the next one waits its turn */
const files = Semaphore.makeUnsafe(2)

const chunksOf = <One>(all: readonly One[]): readonly (readonly One[])[] =>
  Array.from({ length: Math.ceil(all.length / AT_ONCE) }, (_, at) =>
    all.slice(at * AT_ONCE, (at + 1) * AT_ONCE),
  )

/** a list to be written, before it is read */
type Listed = Omit<TableAsked, 'page' | 'limit' | 'focus'>
const whole = (asked: Listed) => ({ ...asked, page: 1, limit: EXPORTED_MOST, focus: null })

const tooLarge = (many: number) =>
  many > EXPORTED_MOST
    ? Effect.fail(new ExportTooLarge({ many, most: EXPORTED_MOST }))
    : Effect.void

/** the ids of a list under the sheet each goes on: the sheets as their owners stand, each in the list's order */
const sheetsOf = (
  ids: readonly string[],
  owners: ReadonlyMap<string, { readonly id: string | null; readonly name: string | null }>,
  unnamed: string,
) => {
  const sheets = new Map(
    [...owners.values()].map((one) => [
      one.id ?? '',
      { name: one.name ?? unnamed, ids: [] as string[] },
    ]),
  )
  for (const id of ids) sheets.get(owners.get(id)?.id ?? '')?.ids.push(id)
  return [...sheets.values()].filter((sheet) => sheet.ids.length > 0)
}

/** a sheet of these rows, read a few hundred at a time */
const writeSheet = <Row, E, R>(
  book: WorkbookWriter,
  name: string,
  columns: readonly ExportColumn<Row>[],
  ids: readonly string[],
  read: (ids: readonly string[]) => Effect.Effect<readonly Row[], E, R>,
) =>
  Effect.gen(function* () {
    const sheet = book.sheet(name, columns)
    for (const some of chunksOf(ids)) {
      for (const row of yield* read(some)) sheet.row(columns.map(({ value }) => value(row)))
      yield* Effect.promise(() => book.pause())
    }
    sheet.close()
  })

export const makeExporting = (deps: ExportingDeps): ExportingMethods => {
  const { withDb, audit } = deps
  const { readerOf, tableOf } = makeAsking(deps)
  const linesOf = makeLines(deps)

  /**
   * The lists a request is written as. Claims on one question are one list;
   * so are claims on several where they are told by what they are called, or
   * go on the sheets of their units. With every field of theirs, each
   * question is a list of its own: no two have the same fields.
   */
  const listsOf = Effect.fnUntraced(function* (
    scope: Pick<ActScope, 'tenantId' | 'batchId' | 'reach'>,
    request: ExportRequest,
    locale: SupportedLocale,
  ) {
    const only = request.ids === undefined ? {} : { only: request.ids }
    const { asked } = yield* tableOf(
      scope,
      { ...request, columns: request.columns ?? EVERY_FIELD },
      locale,
    )
    const list: Listed = { ...asked, ...only }
    if (request.itemId !== undefined || request.columns !== undefined || request.sheets === 'each')
      return [list]
    const table = yield* dieQuery(withDb(claimsPage(whole(list))))
    yield* tooLarge(table.total)
    const on = new Map<string, string[]>()
    for (const { id, cells } of table.rows) {
      const itemId = cells['item'] ?? ''
      const ids = on.get(itemId)
      if (ids === undefined) on.set(itemId, [id])
      else ids.push(id)
    }
    return yield* Effect.forEach(on, ([itemId, ids]) =>
      tableOf(scope, { itemId, sort: request.sort, columns: EVERY_FIELD }, locale).pipe(
        Effect.map((one): Listed => ({ ...one.asked, only: ids })),
      ),
    )
  })

  const writeClaims = (
    book: WorkbookWriter,
    words: ExportWords,
    batch: { readonly id: string; readonly status: string },
    request: ExportRequest,
    lists: readonly Listed[],
    scope: ActScope,
  ) =>
    Effect.gen(function* () {
      const { tenantId } = scope
      const { claims, acts, say } = words
      const shown = request.columns === undefined ? null : new Set(request.columns.split(','))
      const written: string[] = []
      for (const asked of lists) {
        const table = yield* claimsPage(whole(asked))
        yield* tooLarge(table.total)
        const rows = new Map(table.rows.map((row) => [row.id, row]))
        const ids = [...rows.keys()]
        written.push(...ids)
        const one = asked.itemId !== null
        // on a sheet of several questions a claim says all of itself in one place
        const answers = new Map<string, string>()
        const all: ExportColumn<ClaimLine> = {
          ...claims.called,
          value: (row) => answers.get(row.entryId) ?? '',
        }
        const columns: readonly ExportColumn<ClaimLine>[] = [
          ...claims.person,
          ...(one ? [] : [claims.question, shown === null ? all : claims.called]),
          ...asked.fields
            .filter(({ key }) => shown === null || shown.has(key))
            .flatMap((field) => claims.field(field, shown === null)),
          ...(one && shown !== null && asked.fields.some(({ judged }) => judged.length > 0)
            ? [claims.changes(asked.fields)]
            : []),
          ...claims.result,
        ]
        const read = (some: readonly string[]) =>
          Effect.gen(function* () {
            if (!one && shown === null)
              for (const [id, row] of yield* claimRowsOf(tenantId, some))
                answers.set(id, words.everything(answersOf(row)))
            return yield* linesOf(
              tenantId,
              batch,
              some.map((id) => rows.get(id)!),
              { search: '', as: null },
            )
          })
        if (request.sheets === 'each') {
          const units = yield* unitsOfClaims(tenantId, ids)
          for (const unit of sheetsOf(ids, units, say.noUnit))
            yield* writeSheet(book, unit.name, columns, unit.ids, read)
        }
        // an empty list is still a file, with the columns it would have had
        if (request.sheets === 'one' || ids.length === 0) {
          const [first] = one ? [...(yield* claimRowsOf(tenantId, ids.slice(0, 1))).values()] : []
          yield* writeSheet(book, first?.itemTitle ?? say.claims, columns, ids, read)
        }
      }
      if (request.course)
        yield* writeSheet(
          book,
          say.course,
          [...acts.person, acts.question, acts.called, ...acts.done],
          written,
          (some) =>
            Effect.flatMap(actRowsOfClaims(scope, some), (rows) => actLinesOf(tenantId, rows)),
        )
      return written.length
    })

  const writeActs = (
    book: WorkbookWriter,
    words: ExportWords,
    request: ExportRequest,
    scope: ActScope,
    locale: SupportedLocale,
  ) =>
    Effect.gen(function* () {
      const known = new Set(ACT_COLUMNS)
      const narrowings = narrowingsOf(request.filter, known)
      if (narrowings === null)
        return yield* new BadRequest({ message: 'the filter is not usable here' })
      const under =
        request.unitId === undefined ? null : yield* pathOfUnit(scope.tenantId, request.unitId)
      const table = yield* actsPage({
        ...scope,
        ...(request.unitId !== undefined && under === null ? { only: [] } : {}),
        ...(request.ids === undefined ? {} : { only: request.ids }),
        under,
        narrowings,
        order: orderOf(request.sort, known, LATEST_ACT_FIRST),
        page: 1,
        limit: EXPORTED_MOST,
        focus: null,
        between: betweenIn(locale),
      })
      yield* tooLarge(table.total)
      const ids = table.rows.map(({ id }) => id)
      const { acts, say } = words
      const columns: readonly ExportColumn<ActLine>[] = [
        ...acts.done.slice(0, 1),
        ...acts.person,
        acts.question,
        acts.called,
        ...acts.done.slice(1),
      ]
      const read = (some: readonly string[]) =>
        Effect.flatMap(actRowsOf(scope, some), (rows) =>
          actLinesOf(
            scope.tenantId,
            some.flatMap((id) => rows.get(id) ?? []),
          ),
        )
      if (request.sheets === 'each') {
        const doers = new Map<string, { id: string | null; name: string | null }>()
        for (const some of chunksOf(ids))
          for (const [id, row] of yield* actRowsOf(scope, some))
            doers.set(id, row.by ?? { id: null, name: null })
        for (const doer of sheetsOf(ids, doers, say.acts))
          yield* writeSheet(book, doer.name, columns, doer.ids, read)
      }
      if (request.sheets === 'one' || ids.length === 0)
        yield* writeSheet(book, say.acts, columns, ids, read)
      return ids.length
    })

  const exportClaims: ExportingMethods['exportClaims'] = Effect.fn('Assessment.exportClaims')(
    function* (tenantId, batchId, request, locale, as) {
      const { batch, reach } = yield* readerOf(tenantId, batchId, as)
      const words = exportWords({
        locale,
        timezone: batch.timezone,
        businessNo: yield* deps.businessNoLabel(tenantId, locale),
      })
      const scope: ActScope = {
        tenantId,
        batchId,
        reach,
        readerId: as.userId,
        itemId: null,
        people: request.people ?? [],
        search: request.of === 'acts' ? (request.search?.trim() ?? '') : '',
        since: request.since ?? null,
      }
      return yield* files.withPermits(1)(
        Effect.gen(function* () {
          const lists = request.of === 'claims' ? yield* listsOf(scope, request, locale) : []
          const book = makeWorkbook()
          const rows = yield* dieQuery(
            withDb(
              transaction(
                request.of === 'claims'
                  ? writeClaims(book, words, batch, request, lists, scope)
                  : writeActs(book, words, request, scope, locale),
                { isolation: 'repeatable read', readOnly: true },
              ),
            ),
          )
          const bytes = yield* Effect.promise(() => book.finish())
          yield* audit.record(ClaimsExported, {
            tenantId,
            actor: { kind: 'user', userId: as.userId },
            target: { id: batchId, label: batch.name },
            details: { of: request.of, rows, course: request.course },
          })
          return bytes
        }),
      )
    },
  )

  return { exportClaims }
}
