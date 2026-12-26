import { Effect } from 'effect'
import { pageNumber, pageSize, pageWindow } from '@qualy/api-kit/schema'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import type { Principal } from '@qualy/rbac-contract'
import type { BatchNotFound, KeptRoundNotFound } from '../errors.ts'
import type { ScoringRuntimeCatalog } from '../plugin.ts'
import { type Asked, type AskedQuota, NEAR, quotaOf, type StatisticsAsking } from './asking.ts'
import { axisOf, hundredths, lineOf, placesOf, type Spread } from './figures.ts'
import type { KeptRoundCatalog } from './kept.ts'
import type { UnitOrder } from './kinds.ts'
import { peopleCalled } from './people-db.ts'
import { type Level, levelsOf, unitStatistics, type UnitStatistics, unitsOf } from './places.ts'
import type { SheetGroup, SheetItem } from './sheet.ts'
import {
  groupStatistics,
  type GroupStatistics,
  itemStatistics,
  type ItemStatistics,
  spreadOfTally,
} from './tally.ts'
import { type ItemClaims, itemClaims } from './reviews-db.ts'

// What people came to, told all together: how their totals lie, what each
// group, question and unit has to do with it, and who stands close to the
// line of a quota.

/** as wide as the page draws its columns at the most, which its units are drawn along as well */
export const AXIS_ROOM = 84

/** how many units, and how many people close to the line, a page has where nobody says */
const UNITS = 40
const PEOPLE = 50

export interface ScoreSpread {
  readonly at: number
  /** false while nobody has been scored yet */
  readonly ready: boolean
  readonly spread: Spread
  /** how many of the people asked about have no points anybody can say */
  readonly missing: number
}

export interface GroupLine extends GroupStatistics, SheetGroup {
  readonly parentId: string | null
}
export interface ItemLine extends ItemStatistics, SheetItem {
  /** the group it is told under: the widest it is part of */
  readonly groupId: string
  readonly claims: ItemClaims | null
}

export interface UnitsAsked extends Asked, AskedQuota {
  /** the kind of unit; the widest there is where none is named, or one that is not there */
  readonly level?: string | undefined
  readonly order?: UnitOrder | undefined
  readonly page?: string | undefined
  readonly limit?: string | undefined
}

export interface NearAsked extends Asked, AskedQuota {
  /** how far from the line, as an amount */
  readonly within?: string | undefined
  readonly page?: string | undefined
  readonly limit?: string | undefined
}

export interface NearPerson {
  readonly participantId: string
  readonly name: string
  readonly businessNo: string | null
  readonly unitName: string | null
  readonly total: number
}

type Paged<Item> = {
  readonly items: readonly Item[]
  readonly total: number
  readonly page: number
  readonly pageSize: number
}

type Told<A> = Effect.Effect<
  A,
  BatchNotFound | AccessDenied | KeptRoundNotFound,
  ScoringRuntimeCatalog | KeptRoundCatalog
>

export interface ScoreStatisticsMethods {
  readonly getScoreSpread: (
    tenantId: string,
    batchId: string,
    asked: Asked,
    as: Principal,
  ) => Told<ScoreSpread>
  readonly getGroupStatistics: (
    tenantId: string,
    batchId: string,
    asked: Asked & AskedQuota,
    as: Principal,
  ) => Told<{ readonly places: number; readonly groups: readonly GroupLine[] }>
  readonly getItemStatistics: (
    tenantId: string,
    batchId: string,
    asked: Asked & AskedQuota,
    as: Principal,
  ) => Told<{
    readonly at: number
    readonly ready: boolean
    readonly people: number
    readonly places: number
    readonly items: readonly ItemLine[]
    /** the groups the questions are told under, in order */
    readonly groups: readonly { readonly id: string; readonly name: string }[]
  }>
  readonly listUnitStatistics: (
    tenantId: string,
    batchId: string,
    asked: UnitsAsked,
    as: Principal,
  ) => Told<
    Paged<UnitStatistics> & {
      readonly places: number
      readonly levels: readonly Level[]
      /** the one it is told by; null where there is nothing to compare */
      readonly level: string | null
      /** what the cells of every unit are told along */
      readonly from: number
      readonly to: number
      readonly between: number | null
      readonly expected: number | null
    }
  >
  readonly listPeopleNearLine: (
    tenantId: string,
    batchId: string,
    asked: NearAsked,
    as: Principal,
  ) => Told<Paged<NearPerson> & { readonly cut: number | null }>
}

export const makeScoreStatistics = ({
  withDb,
  readerOf,
  readOf,
}: StatisticsAsking): ScoreStatisticsMethods => ({
  getScoreSpread: Effect.fn('Assessment.getScoreSpread')(function* (tenantId, batchId, asked, as) {
    const { scope } = yield* readerOf(tenantId, batchId, as)
    const { at, sheet, tally, people } = yield* readOf(scope, asked)
    return {
      at,
      ready: sheet !== null,
      spread: spreadOfTally(tally),
      missing: sheet === null ? 0 : people - tally.who.length,
    }
  }),

  getGroupStatistics: Effect.fn('Assessment.getGroupStatistics')(
    function* (tenantId, batchId, asked, as) {
      const { scope } = yield* readerOf(tenantId, batchId, as)
      const { tally } = yield* readOf(scope, asked)
      const { places, groups } = yield* groupStatistics(tally, quotaOf(asked))
      const all = tally.sheet.groups
      return {
        places,
        groups: groups.map((told): GroupLine => {
          const group = all[told.group]!
          const above = group.within === null ? undefined : all[group.within]
          return {
            ...group,
            ...told,
            // the one everything stands in is not told, and so nobody's parent
            parentId: above === undefined || above.depth === null ? null : above.id,
          }
        }),
      }
    },
  ),

  getItemStatistics: Effect.fn('Assessment.getItemStatistics')(
    function* (tenantId, batchId, asked, as) {
      const { scope } = yield* readerOf(tenantId, batchId, as)
      const { at, position, sheet, tally, whose } = yield* readOf(scope, asked)
      const { places, items } = yield* itemStatistics(tally, quotaOf(asked))
      const claims = yield* withDb(
        itemClaims({ tenantId, batchId, whose }, position === null ? null : { at, position }),
      )
      const { groups } = tally.sheet
      const top = (group: number): SheetGroup => {
        const { within } = groups[group]!
        return within === null || groups[within]!.depth === null ? groups[group]! : top(within)
      }
      return {
        at,
        ready: sheet !== null,
        people: tally.who.length,
        places,
        items: items.map((told): ItemLine => {
          const item = tally.sheet.items[told.item]!
          return {
            ...item,
            ...told,
            groupId: top(item.group).id,
            claims: item.by === 'rule' ? null : (claims.get(item.id) ?? NO_CLAIMS),
          }
        }),
        groups: groups
          .filter((group) => group.depth !== null && top(groups.indexOf(group)) === group)
          .map(({ id, name }) => ({ id, name })),
      }
    },
  ),

  listUnitStatistics: Effect.fn('Assessment.listUnitStatistics')(
    function* (tenantId, batchId, asked, as) {
      const { scope } = yield* readerOf(tenantId, batchId, as)
      const { tally, located } = yield* readOf(scope, asked)
      const spread = spreadOfTally(tally)
      const axis = axisOf(spread, AXIS_ROOM)
      const places = placesOf(quotaOf(asked), tally.who.length)
      const cut = lineOf(spread, places)?.cut ?? null
      const levels = levelsOf(located, tally)
      const level = levels.find(({ typeId }) => typeId === asked.level) ?? levels[0]
      const told =
        level === undefined
          ? { rows: [], between: null, expected: null }
          : unitStatistics(located, tally, level.typeId, axis, cut)
      const down = new Map(unitsOf(located).map(({ id }, index) => [id, index]))
      const share = ({ inside, people }: UnitStatistics) => (inside ?? 0) / people
      const rows = told.rows.toSorted(
        (a, b) =>
          (asked.order === 'share' ? share(b) - share(a) : 0) ||
          (asked.order === 'name' ? 0 : b.median - a.median) ||
          (down.get(a.unitId) ?? 0) - (down.get(b.unitId) ?? 0),
      )
      const size = pageSize(asked.limit, UNITS)
      const { page, offset } = pageWindow(pageNumber(asked.page), size, rows.length)
      return {
        items: rows.slice(offset, offset + size),
        total: rows.length,
        page,
        pageSize: size,
        places,
        levels,
        level: level?.typeId ?? null,
        from: axis.from,
        to: axis.to,
        between: told.between,
        expected: told.expected,
      }
    },
  ),

  listPeopleNearLine: Effect.fn('Assessment.listPeopleNearLine')(
    function* (tenantId, batchId, asked, as) {
      const { scope } = yield* readerOf(tenantId, batchId, as)
      const { tally, located } = yield* readOf(scope, asked)
      const places = placesOf(quotaOf(asked), tally.who.length)
      const cut = lineOf(spreadOfTally(tally), places)?.cut ?? null
      const within = asked.within === undefined ? NEAR : hundredths(asked.within)
      const near =
        cut === null
          ? []
          : [...tally.totals]
              .map((total, index) => ({ total, id: tally.sheet.people[tally.who[index]!]! }))
              .filter(({ total }) => Math.abs(total - cut) <= within)
              .toSorted((a, b) => b.total - a.total || (a.id < b.id ? -1 : 1))
      const size = pageSize(asked.limit, PEOPLE)
      const { page, offset } = pageWindow(pageNumber(asked.page), size, near.length)
      const shown = near.slice(offset, offset + size)
      const called = yield* withDb(
        peopleCalled(
          tenantId,
          batchId,
          shown.map(({ id }) => id),
        ),
      )
      const names = new Map(located.named.map(({ id, name }) => [id, name]))
      return {
        items: shown.map(({ id, total }): NearPerson => {
          const unit = located.places[located.at.get(id) ?? -1]?.units[0]
          return {
            participantId: id,
            name: called.get(id)?.name ?? '',
            businessNo: called.get(id)?.businessNo ?? null,
            unitName: unit === undefined ? null : (names.get(unit.id) ?? null),
            total,
          }
        }),
        total: near.length,
        page,
        pageSize: size,
        cut,
      }
    },
  ),
})

const NO_CLAIMS: ItemClaims = { filed: 0, passed: 0, refused: 0, middle: null }
