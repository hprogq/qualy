import { useState } from 'react'
import { matchQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from '@qualy/ui/toast'
import { formatPlatformFailure, isUseCaseApiFailure } from '@qualy/web-i18n'
import { useApi, useApiQuery, useRunApi } from '@qualy/web-runtime'
import { basisApi } from '../../api.ts'
import { type DictionaryRefusal, dictionaryWords } from '../../words/dictionary-words.ts'
import { type Changes, partsOf } from './changes.ts'
import type { SheetStore, Stand } from './store.ts'
import * as m from '#messages'

// Sending what was changed on somebody's page: to the dictionary it was read
// from, to a copy of it, and out as an edition.

export const refusedWords = (error: unknown): string =>
  isUseCaseApiFailure(error)
    ? dictionaryWords(error as DictionaryRefusal)
    : formatPlatformFailure(error)

const tagOf = (error: unknown): string => (error as { readonly _tag?: string } | null)?._tag ?? ''

export interface Saving {
  /** which of the three is on its way */
  readonly busy: 'saving' | 'copying' | 'publishing' | null
  /** somebody else saved the dictionary since it was read, and what was changed here cannot go into it */
  readonly late: boolean
  readonly onLate: (late: boolean) => void
  /** whether everything is with the server */
  readonly save: () => Promise<boolean>
  /** what is on the page as a dictionary of its own; null where that was refused */
  readonly copy: (input: {
    readonly orgNodeId: string
    readonly name: string
    /** another edition than the one on the page, which goes as it is */
    readonly editionId?: string
  }) => Promise<string | null>
  readonly publish: (label: string) => Promise<boolean>
}

export const useSaving = (dictionaryId: string, store: SheetStore | null): Saving => {
  const { assessmentBasis } = useApi(basisApi)
  const run = useRunApi()
  const query = useApiQuery(basisApi).assessmentBasis
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState<Saving['busy']>(null)
  const [late, setLate] = useState(false)

  const sheets = { queryKey: query.getDictionarySheet.key() }
  /** what else is said of the dictionaries is asked for anew; the list on the page is the page's own */
  const told = () =>
    queryClient.invalidateQueries({
      queryKey: query.key(),
      predicate: (one) => !matchQuery(sheets, one),
    })

  const during = async <A>(what: NonNullable<Saving['busy']>, does: () => Promise<A>) => {
    setBusy(what)
    try {
      return await does()
    } catch (error) {
      if (tagOf(error) === 'ASSESSMENT_DICTIONARY_CHANGED') setLate(true)
      else toast.error(refusedWords(error))
      return null
    } finally {
      setBusy(null)
      void told()
    }
  }

  /** everything that is not saved, one part after another; each says what the next one goes by */
  const send = async (
    to: string,
    from: SheetStore,
    stand: Stand,
    through: (part: Changes, stand: Stand) => void,
  ) => {
    const { sheet } = from.get()
    let now = stand
    for (const [at, part] of partsOf(sheet.columns, from.changes()).entries()) {
      const { editionId, revision } = await run(
        assessmentBasis.putDictionarySheet({
          params: { dictionaryId: to },
          payload: {
            ...now,
            ...(part.columns === undefined ? {} : { columns: part.columns }),
            rows: part.rows.map(({ key, position, cells, offered }) => ({
              key,
              position,
              cells,
              ...(offered === undefined ? {} : { offered }),
            })),
            removed: part.removed,
            imports: at === 0 ? sheet.imports : [],
          },
        }),
      )
      now = { editionId, revision }
      through(part, now)
    }
  }
  /** to the dictionary the page is of; what is through is kept, whatever comes after it */
  const keep = async (own: SheetStore) => {
    if (own.get().unsaved) await send(dictionaryId, own, own.stand(), own.keep)
  }

  return {
    busy,
    late,
    onLate: setLate,
    save: async () => {
      if (store === null) return false
      const done = await during('saving', async () => {
        await keep(store)
        return true
      })
      if (done === true) toast.success(m.sheet_saved())
      return done === true
    },
    copy: async (input) => {
      const from = input.editionId ?? store?.stand().editionId
      if (from === undefined) return null
      return during('copying', async () => {
        const { dictionaryId: made, ...stand } = await run(
          assessmentBasis.copyDictionary({
            params: { dictionaryId },
            payload: { ...input, editionId: from },
          }),
        )
        // what was changed here and not saved goes into the copy, and this one stays as it was
        if (input.editionId === undefined && store?.get().unsaved === true) {
          const { editionId, revision } = stand
          await send(made, store, { editionId, revision }, () => {})
        }
        return made
      })
    },
    publish: async (label) => {
      if (store === null) return false
      const done = await during('publishing', async () => {
        await keep(store)
        await run(
          assessmentBasis.publishDictionary({
            params: { dictionaryId },
            payload: { label, ...store.stand() },
          }),
        )
        store.issued()
        return true
      })
      if (done === true) toast.success(m.dictionary_published({ name: label }))
      return done === true
    },
  }
}
