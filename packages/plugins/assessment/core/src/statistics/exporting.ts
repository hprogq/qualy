import { Effect } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import type { Audit } from '@qualy/audit-contract/effect'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { makeWorkbook } from '@qualy/spreadsheet'
import { StatisticsExported } from '../actions.ts'
import type { BatchNotFound, KeptRoundNotFound } from '../errors.ts'
import { type ExportColumn, filesAtOnce, writeSheet } from '../files/sheets.ts'
import type { ScoringRuntimeCatalog } from '../plugin.ts'
import { type Asked, type AskedQuota, NEAR, quotaOf, type StatisticsAsking } from './asking.ts'
import { type Said, statisticsWords } from './export-words.ts'
import {
  amountOf,
  axisOf,
  columnsOf,
  figuresOf,
  hundredths,
  lineOf,
  nearLine,
  peopleIn,
  placesOf,
} from './figures.ts'
import type { StatisticsFrameMethods } from './frame.ts'
import type { KeptRoundCatalog } from './kept.ts'
import type { StatisticPart } from './kinds.ts'
import type { Level, UnitStatistics } from './places.ts'
import type { ReviewerLine, ReviewStatisticsMethods } from './reviewed.ts'
import { AXIS_ROOM, type ScoreStatisticsMethods } from './scores.ts'

// The statistics of a round as a workbook, each of them a sheet. What is
// written is what the page says: it is asked of the same methods, about the
// same people and the same places.

export interface StatisticsExportRequest extends Asked, AskedQuota {
  readonly parts: readonly StatisticPart[]
  /** how far from the line somebody is close to it, as an amount */
  readonly within?: string | undefined
}

export interface StatisticsExportingMethods {
  readonly exportStatistics: (
    tenantId: string,
    batchId: string,
    request: StatisticsExportRequest,
    locale: SupportedLocale,
    as: Principal,
  ) => Effect.Effect<
    Uint8Array,
    BatchNotFound | AccessDenied | KeptRoundNotFound,
    ScoringRuntimeCatalog | KeptRoundCatalog
  >
}

/** as many units as a page of them has at the most */
const UNITS = 200

export interface StatisticsReading
  extends StatisticsFrameMethods, ScoreStatisticsMethods, ReviewStatisticsMethods {}

export const makeStatisticsExporting = (
  { readerOf }: StatisticsAsking,
  reading: StatisticsReading,
  { audit }: { readonly audit: Pick<typeof Audit.Service, 'record'> },
): StatisticsExportingMethods => ({
  exportStatistics: Effect.fn('Assessment.exportStatistics')(
    function* (tenantId, batchId, request, locale, as) {
      const { batch } = yield* readerOf(tenantId, batchId, as)
      const words = statisticsWords({ locale, timezone: batch.timezone })
      const { say, m } = words
      const wants = (part: StatisticPart) => request.parts.includes(part)
      return yield* filesAtOnce.withPermits(1)(
        Effect.gen(function* () {
          const book = makeWorkbook()
          const sheet = <Row>(
            name: string,
            columns: readonly ExportColumn<Row>[],
            rows: readonly Row[],
          ) => writeSheet(book, name, columns, rows, (some: readonly Row[]) => Effect.succeed(some))

          const frame = yield* reading.getStatistics(tenantId, batchId, request, as)
          const chosen = new Set(request.unitIds ?? [])
          const unitNames = new Map(frame.units.map(({ id, name }) => [id, name]))
          const about = (at: number, source: string, people: number): readonly Said[] => [
            { name: say(m.statistics_source), value: source },
            { name: say(m.statistics_asOf), value: words.moment(at) ?? '' },
            {
              name: say(m.statistics_scope),
              value:
                chosen.size === 0
                  ? say(m.statistics_everybody)
                  : [...chosen].map((id) => unitNames.get(id) ?? '').join(words.several),
            },
            { name: say(m.statistics_people), value: String(people) },
          ]
          const source =
            frame.copies.find(({ id }) => id === request.source)?.name ?? say(m.statistics_live)
          let people = 0

          if (wants('scores')) {
            const { at, spread } = yield* reading.getScoreSpread(tenantId, batchId, request, as)
            people = peopleIn(spread)
            const places = placesOf(quotaOf(request), people)
            const line = lineOf(spread, places)
            const within = request.within === undefined ? NEAR : hundredths(request.within)
            const figures = figuresOf(spread)
            // every kind of unit there is several of, one after another
            const units: (UnitStatistics & { level: string; name: string })[] = []
            const apart: Said[] = []
            const unitsOf = Effect.fnUntraced(function* (level: string | undefined) {
              let page = 0
              let told: Effect.Success<ReturnType<typeof reading.listUnitStatistics>>
              do {
                page += 1
                told = yield* reading.listUnitStatistics(
                  tenantId,
                  batchId,
                  { ...request, level, order: 'name', page: String(page), limit: String(UNITS) },
                  as,
                )
                const name = told.levels.find(({ typeId }) => typeId === told.level)?.name ?? ''
                units.push(
                  ...told.items.map((unit) => ({
                    ...unit,
                    level: name,
                    name: unitNames.get(unit.unitId) ?? '',
                  })),
                )
                if (page === 1 && told.level !== null)
                  apart.push(
                    {
                      name: words.ofLevel(m.statistics_betweenOf, name),
                      value: words.percent(told.between),
                    },
                    {
                      name: words.ofLevel(m.statistics_expectedOf, name),
                      value: words.percent(told.expected),
                    },
                  )
              } while (page * told.pageSize < told.total)
              return told.levels
            })
            const [, ...others]: readonly Level[] = yield* unitsOf(undefined)
            for (const { typeId } of others) yield* unitsOf(typeId)

            yield* sheet(say(m.statistics_summary), words.said, [
              ...about(at, source, people),
              ...(figures === null
                ? []
                : [
                    { name: say(m.statistics_mean), value: amountOf(figures.mean) },
                    { name: say(m.statistics_median), value: amountOf(figures.median) },
                    ...(figures.deviation === null
                      ? []
                      : [
                          { name: say(m.statistics_deviation), value: amountOf(figures.deviation) },
                        ]),
                    { name: say(m.statistics_lower), value: amountOf(figures.lower) },
                    { name: say(m.statistics_upper), value: amountOf(figures.upper) },
                    { name: say(m.statistics_lowest), value: amountOf(figures.lowest) },
                    { name: say(m.statistics_highest), value: amountOf(figures.highest) },
                  ]),
              ...(line === null
                ? []
                : [
                    { name: say(m.statistics_places), value: String(places) },
                    { name: say(m.statistics_cut), value: amountOf(line.cut) },
                    ...(line.next === null
                      ? []
                      : [{ name: say(m.statistics_next), value: amountOf(line.cut - line.next) }]),
                    { name: say(m.statistics_nearWithin), value: `±${amountOf(within)}` },
                    {
                      name: say(m.statistics_near),
                      value: String(nearLine(spread, line.cut, within)),
                    },
                  ]),
              ...apart,
            ])
            const axis = axisOf(spread, AXIS_ROOM)
            yield* sheet(
              say(m.statistics_spread),
              words.spread,
              columnsOf(spread, axis, line === null ? null : { cut: line.cut, within }).map(
                (column, index) => ({
                  ...column,
                  from: axis.from + index * axis.width,
                  to: axis.from + (index + 1) * axis.width,
                }),
              ),
            )
            const { groups } = yield* reading.getGroupStatistics(tenantId, batchId, request, as)
            const groupNames = new Map(groups.map(({ id, name }) => [id, name]))
            yield* sheet(
              say(m.statistics_groups),
              words.groups((id) => (id === null ? null : (groupNames.get(id) ?? null))),
              groups,
            )
            if (units.length > 0) yield* sheet(say(m.statistics_units), words.units, units)
          }

          if (wants('items')) {
            const told = yield* reading.getItemStatistics(tenantId, batchId, request, as)
            people = told.people
            const groupNames = new Map(told.groups.map(({ id, name }) => [id, name]))
            yield* sheet(
              say(m.statistics_items),
              words.items(told.people, (id) => groupNames.get(id) ?? null),
              told.items,
            )
          }

          if (wants('reviews')) {
            const told = yield* reading.getReviewStatistics(tenantId, batchId, request, as)
            if (told.flow !== null)
              yield* sheet(say(m.statistics_progress), words.flow, told.flow.columns)
            yield* sheet(say(m.statistics_steps), words.steps(told.at), told.steps)
            const reviewers: (ReviewerLine & { step: string })[] = []
            for (const step of told.steps) {
              if (step.passed + step.refused === 0) continue
              const at = { ...request, step: step.key }
              for (const one of (yield* reading.getReviewerStatistics(tenantId, batchId, at, as))
                .reviewers)
                reviewers.push({ ...one, step: words.stepName(step) })
            }
            if (reviewers.length > 0)
              yield* sheet(say(m.statistics_reviewers), words.reviewers, reviewers)
            yield* sheet(say(m.statistics_again), words.again, told.again)
            yield* sheet(
              say(m.statistics_reasons),
              words.reasons(told.reasons.reduce((sum, { many }) => sum + many, 0)),
              told.reasons,
            )
          }

          const bytes = yield* Effect.promise(() => book.finish())
          yield* audit.record(StatisticsExported, {
            tenantId,
            actor: { kind: 'user', userId: as.userId },
            target: { id: batchId, label: batch.name },
            details: {
              people: people === 0 ? frame.people : people,
              scores: wants('scores'),
              items: wants('items'),
              reviews: wants('reviews'),
            },
          })
          return bytes
        }),
      )
    },
  ),
})
