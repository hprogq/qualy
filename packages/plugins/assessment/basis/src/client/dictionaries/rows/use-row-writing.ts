import { useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from '@qualy/ui/toast'
import { formatPlatformFailure, isUseCaseApiFailure } from '@qualy/web-i18n'
import { useApi, useApiQuery, useRunApi } from '@qualy/web-runtime'
import { type Cells, readCells } from '../../../dictionaries/columns.ts'
import { basisApi, type Dictionary, type DictionaryRow, type RowsPage } from '../../api.ts'
import { type DictionaryRefusal, dictionaryWords } from '../../words/dictionary-words.ts'
import { dictionaryRead, type RowsPlace, rowsRead } from '../reads.ts'

// Writing in the rows of a dictionary. A cell says what was written into it at
// once, and it is on its way from then on; whatever comes back of it - what
// the row goes by now, how much there is to publish - is put in its place.

interface After {
  readonly editionId: string
  readonly rows: number
  readonly repeated: number
  readonly changes: number
}

export interface RowWriting {
  /** the cells that are named and no others; one with nothing in it is emptied */
  readonly write: (row: DictionaryRow, cells: Cells) => void
  /** adds rows at the end, and says how many there are then; null where that was refused */
  readonly add: (rows: readonly Cells[]) => Promise<number | null>
  readonly remove: (keys: readonly string[]) => Promise<boolean>
}

/** as many rows as are taken away or added with one request */
const AT_ONCE = 2_000

export const refusedWords = (error: unknown): string =>
  isUseCaseApiFailure(error)
    ? dictionaryWords(error as DictionaryRefusal)
    : formatPlatformFailure(error)

export const useRowWriting = (dictionaryId: string, place: RowsPlace): RowWriting => {
  const { assessmentBasis } = useApi(basisApi)
  const run = useRunApi()
  const query = useApiQuery(basisApi).assessmentBasis
  const queryClient = useQueryClient()
  const rowsKey = query.listDictionaryRows.queryOptions(rowsRead(dictionaryId, place)).queryKey
  const detailKey = query.getDictionary.queryOptions(dictionaryRead(dictionaryId)).queryKey
  /** what each row goes by once all that was sent of it is through; null once one of them was refused */
  const lines = useRef(new Map<string, Promise<number | null>>())

  const put = (key: string, to: (row: DictionaryRow, page: RowsPage) => DictionaryRow) =>
    queryClient.setQueryData<RowsPage>(
      rowsKey,
      (page) =>
        page && {
          ...page,
          items: page.items.map((row) => (row.key === key ? to(row, page) : row)),
        },
    )

  /** what the dictionary comes to, said at once and then asked for with everything else of it */
  const counted = ({ editionId, rows, repeated, changes }: After) => {
    queryClient.setQueryData<Dictionary>(detailKey, (known) =>
      known?.draft?.id === editionId
        ? { ...known, draft: { ...known.draft, rows, repeated, changes } }
        : known,
    )
    void queryClient.invalidateQueries({ queryKey: detailKey })
    void queryClient.invalidateQueries({ queryKey: query.listRepeatedNames.key() })
    void queryClient.invalidateQueries({ queryKey: query.listDictionaries.key() })
  }
  const refused = (error: unknown) => {
    toast.error(refusedWords(error))
    void queryClient.invalidateQueries({ queryKey: query.key() })
  }
  const several = async (many: number, send: (from: number, to: number) => Promise<After>) => {
    let after: After | null = null
    for (let from = 0; from < many; from += AT_ONCE) after = await send(from, from + AT_ONCE)
    if (after !== null) counted(after)
    await queryClient.invalidateQueries({ queryKey: query.listDictionaryRows.key() })
    return after
  }

  return {
    write: (row, cells) => {
      const { key } = row
      put(key, (now, { columns }) => ({
        ...now,
        ...readCells(columns, { ...now.cells, ...cells }),
      }))
      const sent = (lines.current.get(key) ?? Promise.resolve(row.revision)).then(
        async (revision) => {
          // the row is being asked for anew, and what was typed on top of it is gone with it
          if (revision === null) return null
          try {
            const after = await run(
              assessmentBasis.changeDictionaryRow({
                params: { dictionaryId, key },
                payload: { revision, cells },
              }),
            )
            put(key, (now) => ({ ...now, revision: after.revision }))
            counted(after)
            return after.revision
          } catch (error) {
            refused(error)
            return null
          }
        },
      )
      lines.current.set(key, sent)
      void sent.then(() => {
        if (lines.current.get(key) === sent) lines.current.delete(key)
      })
    },
    add: async (rows) => {
      try {
        const after = await several(rows.length, (from, to) =>
          run(
            assessmentBasis.addDictionaryRows({
              params: { dictionaryId },
              payload: { rows: rows.slice(from, to) },
            }),
          ),
        )
        return after?.rows ?? null
      } catch (error) {
        refused(error)
        return null
      }
    },
    remove: async (keys) => {
      try {
        await several(keys.length, (from, to) =>
          run(
            assessmentBasis.removeDictionaryRows({
              params: { dictionaryId },
              payload: { keys: keys.slice(from, to) },
            }),
          ),
        )
        return true
      } catch (error) {
        refused(error)
        return false
      }
    },
  }
}
