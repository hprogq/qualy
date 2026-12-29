import { type UIEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Content } from '../api.ts'
import { pageOfLine, pagesOfClause } from './paper-places.ts'
import type { Wanted } from './Papers.tsx'
import type { Text } from './text/state.ts'
import type { TextStore } from './text/store.ts'
import { useHand } from './text/use-hand.ts'
import { usePagesOf } from './use-paper.ts'

// What of a text is in sight beside its file: the clause that is looked at
// and where it stands on the paper, the place that is asked about, and which
// of the headings one is under.

export const useTextSight = ({
  charterId,
  content,
  text,
  store,
  entries,
  first = null,
}: {
  readonly charterId: string
  readonly content: Content
  readonly text: Text
  readonly store: TextStore | null
  /** the headings and articles the list of contents has */
  readonly entries: ReadonlySet<string>
  /** the clause somebody came here for, by its id */
  readonly first?: string | null
}) => {
  const { edition, doubts } = content
  const paged = edition.paged === true
  const [looked, setLooked] = useState<string | null>(null)
  /** the clause that is looked at, as it is by now */
  const seen = useMemo(
    () => (looked === null ? null : (text.rows.find(({ uid }) => uid === looked) ?? null)),
    [text.rows, looked],
  )
  const [wanted, setWanted] = useState<Wanted | null>(null)
  const [asked, setAsked] = useState<string | null>(null)
  const doubt = doubts.find(({ id }) => id === asked) ?? null
  const needed = [
    ...(seen === null ? [] : pagesOfClause(seen)),
    ...(doubt === null ? [] : [doubt.page]),
    ...content.dropped.flatMap(({ lines }) => lines.map(pageOfLine)),
    ...doubts.flatMap(({ page, settled }) => (settled === null ? [page] : [])),
    // and those a model read, which may have come to nothing
    ...content.pages.flatMap(({ number, read }) => (read ? [number] : [])),
  ]
  const known = usePagesOf(charterId, edition.id, paged ? [...new Set(needed)] : [])
  const words = useMemo(
    () =>
      new Map([...known.values()].flatMap(({ lines }) => lines.map((one) => [one.id, one.text]))),
    [known],
  )
  const said = useCallback((line: string) => words.get(line), [words])
  const toPage = useCallback((page: number | undefined) => {
    if (page !== undefined) setWanted((before) => ({ page, turn: (before?.turn ?? 0) + 1 }))
  }, [])
  const hand = useHand({
    rows: text.rows,
    store,
    said,
    onChoose: (row) => {
      setLooked(row?.uid ?? null)
      if (row !== null) toPage(pagesOfClause(row)[0])
    },
    onAsk: setAsked,
  })

  // ---- which of the headings and articles is in sight ----
  const box = useRef<HTMLDivElement | null>(null)
  const [here, setHere] = useState<string | null>(null)
  /** one that was asked for is the one, however far down the last of them can be brought */
  const until = useRef(0)
  const look = useCallback(
    (scroller: HTMLElement) => {
      if (performance.now() < until.current) return
      const edge = scroller.getBoundingClientRect().top + 90
      let found: string | null = null
      for (const one of scroller.querySelectorAll<HTMLElement>('[data-clause]')) {
        const uid = one.dataset['clause']!
        if (!entries.has(uid)) continue
        if (found !== null && one.getBoundingClientRect().top > edge) break
        found = uid
      }
      setHere(found)
    },
    [entries],
  )
  const see = useCallback(
    ({ currentTarget }: UIEvent<HTMLDivElement>) => look(currentTarget),
    [look],
  )
  const bring = useCallback(
    (uid: string, block: ScrollLogicalPosition = 'start', behavior: ScrollBehavior = 'smooth') => {
      until.current = performance.now() + (behavior === 'smooth' ? 900 : 100)
      box.current
        ?.querySelector(`[data-clause="${CSS.escape(uid)}"]`)
        ?.scrollIntoView({ block, behavior })
    },
    [],
  )
  // once, and as soon as it is there: whoever came for a clause sees it first
  const { choose } = hand
  const came = useRef<string | null>(null)
  useEffect(() => {
    if (first === null || came.current === first) return
    const row = text.rows.find(({ id }) => id === first)
    if (row === undefined) return
    came.current = first
    setHere(row.uid)
    choose([row.uid])
    bring(row.uid, 'center', 'instant')
  }, [first, text.rows, choose, bring])
  const go = useCallback(
    (uid: string) => {
      setHere(uid)
      const row = text.rows.find((one) => one.uid === uid)
      if (row !== undefined) toPage(pagesOfClause(row)[0])
      bring(uid)
    },
    [text, toPage, bring],
  )

  return {
    hand,
    here: here ?? [...entries][0] ?? null,
    go,
    bring,
    box,
    see,
    look,
    /** somebody came here for one of its clauses, and is taken there */
    came: first !== null,
    seen,
    known,
    said,
    wanted,
    toPage,
    asked,
    setAsked,
  }
}

export type Sight = ReturnType<typeof useTextSight>
