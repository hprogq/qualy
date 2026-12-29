import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useApi, useApiQuery, useRunApi } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi, type SheetPart } from '../../api.ts'
import { sheetRead } from '../reads.ts'
import { blankRows, type Row, type Sheet } from './state.ts'
import { createSheetStore, type Moment, type SheetStore } from './store.ts'

// A list read whole: its first rows come with the page, the rest right after
// them in parts, and from then on it is the page's own.

/** as many parts as are asked for at once */
const AT_ONCE = 4

type Line = SheetPart['rows'][number]

/** what every row says in the edition in force: itself, where nothing else was said of it */
const rowsOf = (part: SheetPart, lines: readonly Line[]): readonly Row[] => {
  // where nothing was ever published, nothing is new
  const nothing = part.edition.state === 'draft' && part.edition.number === 1
  return lines.map((line) =>
    nothing || line.was !== undefined ? line : { ...line, was: line.cells },
  )
}

export interface OpenSheet {
  /** what is there to be looked at, which may be only the beginning of it */
  readonly sheet: Sheet | null
  /** missing for as long as not all of it is there, and nothing of it may be touched */
  readonly store: SheetStore | null
  /** how much of a long one is there */
  readonly coming: { readonly done: number; readonly total: number } | null
  readonly failure: unknown
  /** tries once more to read what could not be read */
  readonly again: () => void
  /** lets go of what is on the page, and reads it anew */
  readonly reload: () => void
}

export const useSheet = (
  dictionaryId: string,
  /** one that is only read; null for the one somebody works with */
  edition: string | null,
  {
    writable,
    asked,
  }: {
    readonly writable: boolean
    /** whether it is looked at at all */
    readonly asked: boolean
  },
): OpenSheet => {
  const queryClient = useQueryClient()
  const { assessmentBasis } = useApi(basisApi)
  const run = useRunApi()
  const query = useApiQuery(basisApi).assessmentBasis
  const { data, isError, error, refetch } = useQuery({
    ...query.getDictionarySheet.queryOptions(sheetRead(dictionaryId, edition)),
    enabled: asked,
    // it is the page's own once it is there, whatever somebody else does to it meanwhile
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  // one nobody looks at may be there all the same, asked for by another part of the page
  const first = asked ? data : undefined
  const [rest, setRest] = useState<{
    readonly of: SheetPart
    readonly lines: readonly Line[]
    readonly whole: boolean
  } | null>(null)
  const [broke, setBroke] = useState<unknown>(null)
  const [turn, setTurn] = useState(0)
  const long = first !== undefined && first.rows.length < first.total
  // the same for as long as the page is there: what is drawn anew meanwhile asks for nothing again
  const ask = useRef({ read: assessmentBasis.getDictionarySheet, run, refetch })
  ask.current = { read: assessmentBasis.getDictionarySheet, run, refetch }

  useEffect(() => {
    if (first === undefined || !long) return
    let on = true
    const size = first.rows.length
    const starts = Array.from(
      { length: Math.ceil((first.total - size) / size) },
      (_, at) => size * (at + 1),
    )
    const parts = new Map<number, readonly Line[]>()
    const load = async () => {
      for (let at = starts.shift(); at !== undefined && on; at = starts.shift()) {
        const from = at
        const { read, run: runs, refetch: again } = ask.current
        const part = await runs(read(sheetRead(dictionaryId, edition, from)))
        if (!on) return
        // somebody saved it between two of its parts, and it is read anew from the beginning
        if (part.edition.revision !== first.edition.revision) {
          on = false
          return void again()
        }
        parts.set(from, part.rows)
        const lines = [...parts].toSorted(([a], [b]) => a - b).flatMap(([, some]) => some)
        const whole = first.rows.length + lines.length >= first.total
        if (whole || parts.size % AT_ONCE === 0) {
          setRest({ of: first, lines: whole ? lines : [], whole })
        }
      }
    }
    setBroke(null)
    Promise.all(Array.from({ length: AT_ONCE }, load)).catch((cause: unknown) => {
      if (on) setBroke(cause)
      on = false
    })
    return () => {
      on = false
    }
  }, [first, long, dictionaryId, edition, turn])

  // once the page is left, what was read for it is older than what was saved on it: whoever
  // comes back reads it anew, and begins with nothing somebody else may refuse
  useEffect(() => {
    const { queryKey } = query.getDictionarySheet.queryOptions(sheetRead(dictionaryId, edition))
    return () => {
      setTimeout(() => queryClient.removeQueries({ queryKey, type: 'inactive' }))
    }
    // the address of what is read, and not whatever the reading is made of anew
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dictionaryId, edition, queryClient])

  const [made, setMade] = useState<{ readonly from: SheetPart; readonly store: SheetStore } | null>(
    null,
  )
  const lines =
    first === undefined
      ? null
      : !long
        ? first.rows
        : rest?.of === first && rest.whole
          ? [...first.rows, ...rest.lines]
          : null
  const newer = (part: SheetPart) => {
    if (made === null) return true
    const stand = made.store.stand()
    // what was read before it was saved here is older than what is on the page
    if (made.from === part || made.store.get().unsaved) return false
    return stand.editionId !== part.edition.id || stand.revision < part.edition.revision
  }
  let own = made
  // another edition is another list
  if (
    own !== null &&
    first !== undefined &&
    first.edition.id !== own.from.edition.id &&
    edition !== null
  ) {
    own = null
  }
  if (first !== undefined && lines !== null && newer(first)) {
    const { edition: stands, columns, removed, total } = first
    const rows = total === 0 && writable ? blankRows() : rowsOf(first, lines)
    own = {
      from: first,
      store: createSheetStore(
        { columns, rows, imports: [] },
        { editionId: stands.id, revision: stands.revision },
        removed,
      ),
    }
    setMade(own)
  }
  const store = own?.store ?? null
  const beginning: Sheet | null =
    store !== null || first === undefined
      ? null
      : { columns: first.columns, rows: rowsOf(first, first.rows), imports: [] }
  return {
    sheet: store?.get().sheet ?? beginning,
    store,
    coming:
      store === null && first !== undefined
        ? { done: first.rows.length, total: first.total }
        : null,
    failure: isError && first === undefined ? error : broke,
    reload: () => {
      setMade(null)
      void queryClient.resetQueries({ queryKey: query.getDictionarySheet.key() })
    },
    again: () => {
      setBroke(null)
      setTurn((before) => before + 1)
      if (first === undefined) void refetch()
    },
  }
}

const NOTHING: Moment = {
  sheet: { columns: [], rows: [], imports: [] },
  unsaved: false,
  undoable: false,
  redoable: false,
}
const never = () => () => {}

/** the list as it is now, drawn anew with every act */
export const useMoment = (store: SheetStore | null): Moment =>
  useSyncExternalStore(
    store?.subscribe ?? never,
    store?.get ?? (() => NOTHING),
    store?.get ?? (() => NOTHING),
  )
