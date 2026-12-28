import { Effect } from 'effect'
import type { BasisFinder, BasisKeeper, BasisText } from '@qualy/plugin-assessment/plugin'
import { clauseTexts } from './charters/binding.ts'
import { boundRows } from './dictionaries/binding.ts'
import type { LookupMethods } from './dictionaries/looking.ts'
import { pointsOf } from './points/db.ts'

/** everything a question is judged by that is kept here, in the order it is to be read */
export const keeper: BasisKeeper = {
  of: Effect.fn('Basis.of')(function* (tenantId, batchId, itemId) {
    const points = yield* pointsOf(tenantId, batchId, itemId)
    const clauses = yield* clauseTexts(tenantId, batchId, itemId)
    const lists = yield* boundRows(tenantId, batchId, itemId)
    return [
      ...points.map(({ id, itemId: of, kind, text, revision }): BasisText => ({
        id: `point:${id}`,
        kind,
        scope: of === null ? 'round' : 'question',
        name: null,
        source: null,
        text,
        version: String(revision),
      })),
      ...clauses,
      ...lists.map(({ id, name, editionId }): BasisText => ({
        id: `list:${id}`,
        kind: 'list',
        scope: 'question',
        name: null,
        source: name,
        text: '',
        version: editionId,
      })),
    ]
  }),
}

/** as many rows as are told of all the lists of a question together: the nearest */
const TOLD = 6
/** and none that has no more in common with the words than many others have */
const NEAR_ENOUGH = 0.3

/** the rows of a question's dictionaries that come near to what a claim says */
export const finderOver = ({ lookUp }: Pick<LookupMethods, 'lookUp'>): BasisFinder => ({
  near: (tenantId, batchId, itemId, words) =>
    Effect.map(lookUp(tenantId, batchId, itemId, words), ({ dictionaries, rows }) => {
      const lists = new Map(dictionaries.map((one) => [one.id, one]))
      const told = rows.filter(({ near }) => near >= NEAR_ENOUGH).slice(0, TOLD)
      return told.flatMap(({ dictionaryId, key, cells }): readonly BasisText[] => {
        const list = lists.get(dictionaryId)
        if (list === undefined) return []
        const said = list.columns.flatMap((column) => {
          const cell = cells[column.key]
          return cell === undefined || cell === '' ? [] : [`${column.name}: ${cell}`]
        })
        return [
          {
            id: `entry:${dictionaryId}:${key}`,
            kind: 'entry',
            scope: 'question',
            name: null,
            source: list.name,
            text: said.join('; '),
            version: said.join('\n'),
          },
        ]
      })
    }),
})
