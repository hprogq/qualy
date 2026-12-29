import { Cache, Effect, Exit } from 'effect'
import type { BatchNotFound, ItemNotFound } from '@qualy/plugin-assessment/errors'
import type { AssessmentConfigurationAccess } from '@qualy/plugin-assessment/plugin'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import type { LibraryContext } from '../charters/context.ts'
import type { RoundReach } from '../charters/round-reach.ts'
import { boundRows } from './binding.ts'
import { type Cells, type Column, readCells } from './columns.ts'
import { columnsOf, countRows, editionOf, pageOfRows, rowsByKey } from './db.ts'
import { listNames, type Near, NEAREST, nearest, wordColumns } from './finding.ts'
import { type Asked, windowOf } from './library.ts'

// What the dictionaries of a question have for the words of a claim.
//
// An edition a round refers to was published, and what was published never
// changes: its names are read once and held, for whoever asks next.

/** a row that came near to some words, with the dictionary it stands in */
export interface FoundRow extends Near {
  readonly dictionaryId: string
  readonly cells: Cells
  /** the columns whose cell is not what the column is for */
  readonly odd: readonly string[]
}

export interface Lookup {
  readonly dictionaries: readonly {
    readonly id: string
    readonly name: string
    readonly rows: number
    readonly columns: readonly Column[]
  }[]
  /** of all of them together, the nearest first */
  readonly rows: readonly FoundRow[]
}

/** rows as whoever only reads them has them */
export interface ReadPage {
  readonly columns: readonly Column[]
  readonly items: readonly {
    readonly key: string
    readonly number: number
    readonly cells: Cells
  }[]
  readonly total: number
  readonly page: number
  readonly pageSize: number
}

export interface LookupMethods {
  /**
   * The rows nearest to some words. They are a hint and nothing is counted
   * by them. Nobody's permission is asked: whoever calls it has been through
   * a gate, or is a part of the program.
   */
  readonly lookUp: (
    tenantId: string,
    batchId: string,
    itemId: string,
    words: readonly string[],
    /** one of them alone; all of the question's where it is missing */
    dictionaryId?: string,
  ) => Effect.Effect<Lookup>
  /** a page of one of the question's lists as it stands in the edition the question goes by; null for another */
  readonly read: (
    tenantId: string,
    batchId: string,
    itemId: string,
    dictionaryId: string,
    asked: Asked & { readonly search?: string | undefined },
  ) => Effect.Effect<ReadPage | null>
  /** the same for whoever runs the round */
  readonly tryLookup: (
    as: Principal,
    batchId: string,
    itemId: string,
    words: readonly string[],
  ) => Effect.Effect<Lookup, BatchNotFound | ItemNotFound | AccessDenied>
}

/** as many editions as are held in the process at a time, and for how long */
const HELD = 8
const STANDS = '10 minutes'

export const makeLookup = Effect.fnUntraced(function* (
  { withDb }: LibraryContext,
  rounds: AssessmentConfigurationAccess['Service'],
  { requireItem }: Pick<RoundReach, 'requireItem'>,
) {
  const lists = yield* Cache.makeWith(
    (key: string) => {
      const [tenantId, editionId] = key.split(' ') as [string, string]
      return withDb(
        Effect.gen(function* () {
          const edition = yield* editionOf(tenantId, editionId)
          if (edition === null) return listNames([], [])
          const columns = wordColumns(edition.columns)
          const keys = columns.map((column) => column.key)
          return listNames(columns, yield* columnsOf(tenantId, edition, keys))
        }),
      )
    },
    // what could not be read is asked for again, and not held as if it were known
    { capacity: HELD, timeToLive: (exit) => (Exit.isSuccess(exit) ? STANDS : 0) },
  )

  const lookUp: LookupMethods['lookUp'] = Effect.fn('Dictionaries.lookUp')(
    function* (tenantId, batchId, itemId, words, dictionaryId) {
      const bound = (yield* withDb(boundRows(tenantId, batchId, itemId))).filter(
        ({ id }) => dictionaryId === undefined || id === dictionaryId,
      )
      const found = yield* Effect.forEach(bound, (one) =>
        Effect.map(Cache.get(lists, `${tenantId} ${one.editionId}`), (list) =>
          nearest(list, words).map((near) => ({ ...near, from: one })),
        ),
      )
      const best = found
        .flat()
        .toSorted((a, b) => b.near - a.near)
        .slice(0, NEAREST)
      const said = yield* withDb(
        Effect.forEach(bound, ({ id, number }) =>
          rowsByKey(
            tenantId,
            { dictionaryId: id, number },
            best.flatMap(({ from, key }) => (from.id === id ? [key] : [])),
          ),
        ),
      )
      const cells = new Map(said.flat().map((row) => [row.key, row.cells]))
      return {
        dictionaries: bound.map(({ id, name, rows, columns }) => ({ id, name, rows, columns })),
        rows: best.map(({ from, ...near }) => ({
          ...near,
          dictionaryId: from.id,
          ...readCells(from.columns, cells.get(near.key) ?? {}),
        })),
      }
    },
  )

  return {
    lookUp,
    read: Effect.fn('Dictionaries.read')((tenantId, batchId, itemId, dictionaryId, asked) =>
      withDb(
        Effect.gen(function* () {
          const bound = (yield* boundRows(tenantId, batchId, itemId)).find(
            ({ id }) => id === dictionaryId,
          )
          const edition = bound && (yield* editionOf(tenantId, bound.editionId))
          if (!edition) return null
          const search = asked.search?.trim() ?? ''
          const total = yield* countRows(tenantId, edition, search)
          const { page, offset, size } = windowOf(asked, total)
          const rows = yield* pageOfRows(tenantId, edition, { search, limit: size, offset })
          return {
            columns: edition.columns,
            items: rows.map(({ key, number, cells }) => ({
              key,
              number,
              cells: readCells(edition.columns, cells).cells,
            })),
            total,
            page,
            pageSize: size,
          }
        }),
      ),
    ),
    tryLookup: Effect.fn('Dictionaries.tryLookup')(function* (as, batchId, itemId, words) {
      yield* withDb(
        Effect.andThen(
          rounds.requireManage(as.tenantId, batchId, as),
          requireItem(as, batchId, itemId),
        ),
      )
      return yield* lookUp(as.tenantId, batchId, itemId, words)
    }),
  } satisfies LookupMethods
})
