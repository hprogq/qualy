import { Effect } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import type { BadRequest } from '@qualy/api-kit/schema'
import type { Audit } from '@qualy/audit-contract/effect'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { bundle, type BundledFile, makeWorkbook } from '@qualy/spreadsheet'
import { RosterExported } from '../actions.ts'
import { placesUnder, unitsWith } from '../claims-table/units-db.ts'
import type { StoodUnit } from '../claims-table/units.ts'
import type { BatchNotFound, ExportTooLarge } from '../errors.ts'
import { chunksOf, EXPORTED_MOST, filesAtOnce, tooLarge, writeSheet } from '../files/sheets.ts'
import { itemsOf } from '../item/db.ts'
import type { ScoringRuntimeCatalog } from '../plugin.ts'
import { dieQuery } from '../server/context.ts'
import { type RosterAsking, type RosterDeps } from './asking.ts'
import { userTypeNames } from './db.ts'
import { type ExportedPerson, rosterWords } from './export-words.ts'
import type { Whom } from './membership.ts'
import { peopleUnder, removedAmong } from './reading-db.ts'
import { type MemberScope, placesOf, rosterRowsOf } from './table-db.ts'

// The roster of a round as a workbook, or as one for each unit: the people
// chosen, whoever a list finds, or everybody at some units, each with as much
// beside their name as was asked for.
//
// That a copy of it left the system is in the trail (§18); who was in it is
// not.

export interface RosterExportRequest {
  /** some people, whoever a list finds, or everybody at these units and below them */
  readonly whom: Whom | { readonly unitIds: readonly string[] }
  readonly points: boolean
  readonly items: boolean
  readonly claims: boolean
  /** one sheet, one for each unit or for the one above it, or a file for each unit */
  readonly split: 'one' | 'above' | 'unit' | 'files'
  readonly order: 'unit' | 'total'
}

export interface RosterExportingDeps extends RosterDeps {
  readonly audit: Pick<typeof Audit.Service, 'record'>
  readonly businessNoLabel: (tenantId: string, locale: string) => Effect.Effect<string>
}

export interface RosterExportingMethods {
  /** a workbook, or an archive of them where each unit has its own */
  readonly exportRoster: (
    tenantId: string,
    batchId: string,
    request: RosterExportRequest,
    locale: SupportedLocale,
    as: Principal,
  ) => Effect.Effect<
    Uint8Array,
    BatchNotFound | AccessDenied | BadRequest | ExportTooLarge,
    ScoringRuntimeCatalog
  >
}

const numbers = new Intl.Collator('en', { numeric: true })

/** down the units as they are read and by number within one, or by what people come to first */
const inOrder = (
  people: readonly ExportedPerson[],
  down: ReadonlyMap<string, number>,
  order: RosterExportRequest['order'],
): readonly ExportedPerson[] =>
  people.toSorted((a, b) => {
    const byTotal =
      order === 'total'
        ? Number(b.comes?.total ?? -Infinity) - Number(a.comes?.total ?? -Infinity)
        : 0
    if (byTotal !== 0 && !Number.isNaN(byTotal)) return byTotal
    return (
      (down.get(a.unitId) ?? 0) - (down.get(b.unitId) ?? 0) ||
      (a.businessNo === null ? 1 : 0) - (b.businessNo === null ? 1 : 0) ||
      numbers.compare(a.businessNo ?? '', b.businessNo ?? '') ||
      a.name.localeCompare(b.name, 'zh')
    )
  })

export const makeRosterExporting = (
  { withDb, audit, businessNoLabel }: RosterExportingDeps,
  { readerOf, tableOf }: RosterAsking,
): RosterExportingMethods => ({
  exportRoster: Effect.fn('Assessment.exportRoster')(
    function* (tenantId, batchId, request, locale, as) {
      const { batch, scope } = yield* readerOf(tenantId, batchId, as)
      const { whom } = request
      const words = rosterWords({
        locale,
        timezone: batch.timezone,
        businessNo: yield* businessNoLabel(tenantId, locale),
      })
      return yield* filesAtOnce.withPermits(1)(
        Effect.gen(function* () {
          const { groups, standings, read } = yield* tableOf(
            scope,
            'matching' in whom ? whom.matching : {},
          )
          const idsOf = Effect.fnUntraced(function* (reach: MemberScope) {
            if ('participantIds' in whom)
              // named one by one, and also those who are no longer on it
              return yield* peopleUnder(reach, { only: whom.participantIds })
            if ('unitIds' in whom) {
              const places = new Set<string>()
              for (const unitId of whom.unitIds)
                for (const place of yield* placesUnder(tenantId, batchId, unitId)) places.add(place)
              return yield* peopleUnder(reach, { places: [...places] })
            }
            const { table } = yield* read({ page: 1, limit: EXPORTED_MOST, focus: null })
            yield* tooLarge(table.total)
            const except = new Set(whom.except ?? [])
            return table.rows.flatMap(({ id }) => (except.has(id) ? [] : [id]))
          })
          const files: BundledFile[] = []
          const written = yield* dieQuery(
            withDb(
              transaction(
                Effect.gen(function* () {
                  const ids = yield* idsOf(scope)
                  yield* tooLarge(ids.length)
                  const units: readonly StoodUnit[] = yield* unitsWith(tenantId, batchId, [
                    ...(yield* placesOf(scope)),
                    ...(yield* placesOf(scope, 'excluded')),
                  ])
                  const unitById = new Map(units.map((unit) => [unit.id, unit]))
                  const down = new Map(units.map(({ id }, at) => [id, at]))
                  const above = (id: string): readonly StoodUnit[] => {
                    const over = unitById.get(unitById.get(id)?.parentId ?? '')
                    return over === undefined ? [] : [...above(over.id), over]
                  }
                  const gone = yield* removedAmong(tenantId, batchId, ids)
                  const found: ExportedPerson[] = []
                  const kinds = new Set<string>()
                  for (const some of chunksOf(ids)) {
                    const rows = yield* rosterRowsOf(tenantId, batchId, some)
                    for (const row of rows.values()) {
                      kinds.add(row.userTypeId)
                      found.push({
                        ...row,
                        above: above(row.unitId).map(({ name }) => name),
                        typeName: null,
                        comes: standings?.people.get(row.participantId) ?? null,
                        removedAt: gone.get(row.participantId) ?? null,
                      })
                    }
                  }
                  const typeNames = yield* userTypeNames(tenantId, [...kinds])
                  const people = inOrder(
                    found.map((one) => ({
                      ...one,
                      typeName: typeNames.get(one.userTypeId) ?? null,
                    })),
                    down,
                    request.order,
                  )
                  const items = request.items
                    ? (yield* itemsOf(tenantId, batchId)).filter(
                        ({ status }) => status === 'active',
                      )
                    : []
                  const columns = [
                    ...words.person({ types: kinds.size > 1, removed: gone.size > 0 }),
                    ...(request.points ? words.points(groups) : []),
                    ...(request.claims ? words.claims : []),
                    ...words.items(items),
                  ]
                  // the sheets as the units are read down the page, each in the order asked for
                  const sheets = new Map<string, { name: string; people: ExportedPerson[] }>()
                  if (request.split === 'one' || people.length === 0)
                    sheets.set('', { name: words.roster, people: [...people] })
                  else
                    for (const person of people) {
                      const own = unitById.get(person.unitId)
                      const unit =
                        request.split === 'above' ? (above(person.unitId).at(-1) ?? own) : own
                      const sheet = sheets.get(unit?.id ?? '')
                      if (sheet === undefined)
                        sheets.set(unit?.id ?? '', {
                          name: unit?.name ?? words.roster,
                          people: [person],
                        })
                      else sheet.people.push(person)
                    }
                  const inUnits = [...sheets].toSorted(
                    ([a], [b]) => (down.get(a) ?? 0) - (down.get(b) ?? 0),
                  )
                  const same = (some: readonly ExportedPerson[]) => Effect.succeed(some)
                  if (request.split === 'files')
                    for (const [, { name, people: these }] of inUnits) {
                      const book = makeWorkbook()
                      yield* writeSheet(book, name, columns, these, same)
                      const bytes = yield* Effect.promise(() => book.finish())
                      files.push({ name: `${name}.xlsx`, bytes })
                    }
                  else {
                    const book = makeWorkbook()
                    for (const [, { name, people: these }] of inUnits)
                      yield* writeSheet(book, name, columns, these, same)
                    const bytes = yield* Effect.promise(() => book.finish())
                    files.push({ name: '', bytes })
                  }
                  return people.length
                }),
                { isolation: 'repeatable read', readOnly: true },
              ),
            ),
          )
          yield* audit.record(RosterExported, {
            tenantId,
            actor: { kind: 'user', userId: as.userId },
            target: { id: batchId, label: batch.name },
            details: {
              people: written,
              points: request.points,
              items: request.items,
              claims: request.claims,
            },
          })
          return request.split === 'files' ? bundle(files) : files[0]!.bytes
        }),
      )
    },
  ),
})
