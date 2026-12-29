import { type MouseEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from 'react'
import { blocksOf } from '../../../charters/clause-parts.ts'
import { endOf } from '../../../charters/tree.ts'
import { addAfter, leave, merge, move, split, turn, write } from './acts.ts'
import type { RowHand, Writing } from './ClauseRow.tsx'
import type { RowAct } from './RowTools.tsx'
import type { Row } from './state.ts'
import type { TextStore } from './store.ts'

// The hand of whoever reads or writes a text: which clauses are chosen, where
// the caret is, and what the keys do.

const NONE: ReadonlySet<string> = new Set()

/** which letter of some words was pressed */
const letterAt = (within: Element, x: number, y: number): number => {
  const page = document as Document & {
    caretPositionFromPoint?: (
      x: number,
      y: number,
    ) => { readonly offsetNode: Node; readonly offset: number } | null
    caretRangeFromPoint?: (x: number, y: number) => Range | null
  }
  const seat = page.caretPositionFromPoint?.(x, y)
  const range = seat == null ? page.caretRangeFromPoint?.(x, y) : null
  const [node, offset] =
    seat != null
      ? [seat.offsetNode, seat.offset]
      : range != null
        ? [range.startContainer, range.startOffset]
        : [null, 0]
  if (node === null || !within.contains(node)) return within.textContent?.length ?? 0
  const before = document.createRange()
  before.selectNodeContents(within)
  before.setEnd(node, offset)
  return before.toString().length
}

export interface Hand {
  readonly chosen: ReadonlySet<string>
  /** the one the pointer is over */
  readonly hot: string | null
  readonly writing: Writing | null
  readonly cutting: string | null
  readonly rows: RowHand
  readonly choose: (uids: readonly string[]) => void
  readonly act: (act: RowAct, uids?: ReadonlySet<string>) => void
  readonly add: () => void
  /** what the text listens to */
  readonly listens: {
    readonly onClick: (event: MouseEvent<HTMLElement>) => void
    readonly onDoubleClick: (event: MouseEvent<HTMLElement>) => void
    readonly onPointerMove: (event: PointerEvent<HTMLElement>) => void
    readonly onPointerLeave: () => void
  }
}

export const useHand = ({
  rows,
  store,
  said,
  onChoose,
  onAsk,
}: {
  readonly rows: readonly Row[]
  /** missing where the text is only read */
  readonly store: TextStore | null
  /** what a line of the file says, as far as that is known */
  readonly said: (line: string) => string | undefined
  /** told which clause is looked at */
  readonly onChoose: (row: Row | null) => void
  readonly onAsk: (doubtId: string) => void
}): Hand => {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(NONE)
  const [hot, setHot] = useState<string | null>(null)
  const [writing, setWriting] = useState<Writing | null>(null)
  const [cutting, setCutting] = useState<string | null>(null)
  /** from which one a stretch of them is chosen */
  const from = useRef<string | null>(null)
  const now = useRef({ rows, store, said, onChoose, onAsk, chosen, writing })
  now.current = { rows, store, said, onChoose, onAsk, chosen, writing }

  const own = useMemo(() => {
    const at = (uid: string) => now.current.rows.findIndex((row) => row.uid === uid)
    const pick = (uids: readonly string[]) => {
      setCutting(null)
      setChosen(uids.length === 0 ? NONE : new Set(uids))
      const last = uids.at(-1)
      now.current.onChoose(last === undefined ? null : (now.current.rows[at(last)] ?? null))
    }
    const choose: RowHand['choose'] = (uid, how) => {
      const { rows: all, chosen: before } = now.current
      if (how === 'upTo' && from.current !== null) {
        const [one, other] = [at(from.current), at(uid)]
        if (one !== -1 && other !== -1) {
          const [first, last] = one < other ? [one, other] : [other, one]
          return pick(all.slice(first, last + 1).map((row) => row.uid))
        }
      }
      from.current = uid
      if (how === 'also') {
        const next = new Set(before)
        if (!next.delete(uid)) next.add(uid)
        return pick(all.flatMap((row) => (next.has(row.uid) ? [row.uid] : [])))
      }
      pick([uid])
    }
    const say: RowHand['say'] = (uid, change) => {
      now.current.store?.act((text) => {
        const row = text.rows.find((one) => one.uid === uid)
        const next = write(text, uid, change)
        // one that was begun here and never said anything is not kept
        const empty = { ...row, ...change }
        return row?.id === null && !empty.label && !empty.topic && !empty.body
          ? { ...text, rows: text.rows.filter((one) => one.uid !== uid) }
          : next
      })
      setWriting((before) => (before?.uid === uid ? null : before))
    }
    /** where the caret goes once a text has changed under it */
    const goOn = (uid: string | null, place: number) => {
      const row = now.current.store?.get().text.rows.find((one) => one.uid === uid)
      if (uid === null || row === undefined) return setWriting(null)
      setChosen(new Set([uid]))
      from.current = uid
      setWriting(
        row.kind === 'section' || (row.body === '' && row.topic !== '' && !row.topicDrafted)
          ? { uid, on: 'topic', at: Math.min(place, row.topic.length) }
          : { uid, ...stretchAt(row.body, place) },
      )
    }
    const act: Hand['act'] = (what, uids = now.current.chosen) => {
      const { store: text } = now.current
      if (text === null) return
      if (what === 'split') {
        const [uid] = uids
        if (uid !== undefined) setCutting((before) => (before === uid ? null : uid))
        return
      }
      if (what === 'in' || what === 'out')
        return text.act((one) => move(one, uids, what === 'in' ? 1 : -1))
      if (what === 'turn') {
        const [uid] = uids
        return uid === undefined ? undefined : text.act((one) => turn(one, uid))
      }
      const { rows: all } = text.get().text
      const first = all.findIndex(({ uid }) => uids.has(uid))
      text.act((one) => (what === 'merge' ? merge(one, uids) : leave(one, uids)))
      const after = text.get().text.rows
      // the one they became, or the one that stands there now
      const next =
        what === 'merge' && !after.some(({ uid }) => uid === all[first]?.uid)
          ? after[first - 1]
          : after[Math.min(first, after.length - 1)]
      pick(next === undefined || what === 'leave' ? [] : [next.uid])
    }
    const hand: RowHand = {
      choose,
      say,
      write: (next) => {
        setCutting(null)
        setWriting(next)
      },
      cut: (uid, body, place) => {
        const { store: text } = now.current
        if (text === null) return
        let made: string | null = null
        text.act((one) => {
          const written = body === null ? one : write(one, uid, { body })
          const done = split(written, uid, place, now.current.said)
          made = done.made
          return done.text
        })
        setCutting(null)
        if (body === null) return pick(made === null ? [uid] : [uid, made])
        // nothing before the caret or after it: a clause that is empty yet
        if (made === null) {
          const { rows: all } = text.get().text
          const row = all.find((one) => one.uid === uid)
          if (row !== undefined && place >= row.body.length) {
            text.act((one) => {
              const done = addAfter(one, uid)
              made = done.made
              return {
                ...done.text,
                rows: done.text.rows.map((fresh) =>
                  fresh.uid === made ? { ...fresh, depth: row.depth } : fresh,
                ),
              }
            })
          } else return goOn(uid, 0)
        }
        goOn(made, 0)
      },
      back: (uid, body) => {
        const { store: text } = now.current
        if (text === null) return
        const place = at(uid)
        const before = now.current.rows[place - 1]
        if (before === undefined) return goOn(uid, 0)
        text.act((one) => merge(write(one, uid, { body }), new Set([uid])))
        const host = text.get().text.rows.find((one) => one.uid === before.uid)
        // between what stood there and what has come to it
        goOn(
          before.uid,
          before.kind === 'section'
            ? before.topic.length
            : Math.min(before.body.length, host?.body.length ?? 0),
        )
      },
      level: (uid, body, by, on, place) => {
        now.current.store?.act((one) => move(write(one, uid, { body }), new Set([uid]), by))
        goOn(uid, on + place)
      },
      step: (uid, body, to) => {
        now.current.store?.act((one) => write(one, uid, { body }))
        const next = now.current.rows[at(uid) + to]
        if (next === undefined) return goOn(uid, to === 1 ? body.length : 0)
        goOn(next.uid, to === 1 ? 0 : Number.MAX_SAFE_INTEGER)
        now.current.onChoose(next)
      },
      undo: () => {
        setWriting(null)
        now.current.store?.undo()
      },
      ask: (id) => now.current.onAsk(id),
    }
    return { pick, act, hand, goOn, at }
  }, [])

  const reads = store === null
  const idle = writing === null
  useEffect(() => {
    if (reads || !idle || chosen.size === 0) return
    const press = (event: KeyboardEvent) => {
      const target = event.target as Element
      // the text has the hand, or nothing has it
      if (target !== document.body && target.closest('[data-text]') === null) return
      if (target.closest('input, textarea, [role="dialog"]') !== null) return
      const { rows: all } = now.current
      const [only] = chosen
      const row = all.find(({ uid }) => uid === only)
      if (row === undefined || event.metaKey || event.ctrlKey || event.altKey) return
      const take = (does: () => void) => {
        event.preventDefault()
        does()
      }
      switch (event.key) {
        case 'Tab':
          return take(() => own.act(event.shiftKey ? 'out' : 'in'))
        case 'Escape':
          return take(() => own.pick([]))
        case 'Backspace':
        case 'Delete':
          return take(() => own.act('leave'))
        case 'Enter':
        case 'F2':
          return take(() => own.goOn(row.uid, row.body.length || row.topic.length))
        case 'ArrowDown':
        case 'ArrowUp': {
          const down = event.key === 'ArrowDown'
          const at = down
            ? all.findLastIndex(({ uid }) => chosen.has(uid)) + 1
            : all.findIndex(({ uid }) => chosen.has(uid)) - 1
          const next = all[at]
          if (next === undefined) return
          return take(() => own.hand.choose(next.uid, event.shiftKey ? 'upTo' : 'only'))
        }
      }
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [reads, idle, chosen, own])

  const rowOf = (target: EventTarget | null): Row | undefined => {
    const uid = (target as Element | null)?.closest<HTMLElement>('[data-clause]')?.dataset['clause']
    return uid === undefined ? undefined : rows.find((row) => row.uid === uid)
  }

  return {
    chosen,
    hot,
    writing,
    cutting,
    rows: own.hand,
    choose: own.pick,
    act: own.act,
    add: () => {
      if (store === null) return
      const last = rows.findLast(({ uid }) => chosen.has(uid)) ?? rows.at(-1)
      let made = ''
      store.act((one) => {
        const done = addAfter(one, last?.uid ?? null)
        made = done.made
        return done.text
      })
      own.goOn(made, 0)
    },
    listens: {
      onClick: (event) => {
        const target = event.target as Element
        const row = rowOf(target)
        if (row === undefined) {
          if (target.closest('[data-row-tools]') === null) own.pick([])
          return
        }
        if (target.closest('[data-row-tools], [data-testid="row-cut"], textarea') !== null) return
        const doubt = target.closest<HTMLElement>('[data-doubt]')
        if (doubt !== null) return onAsk(doubt.dataset['doubt']!)
        // words that were chosen to be copied are left alone
        if ((window.getSelection()?.toString() ?? '') !== '') return
        const how = event.shiftKey ? 'upTo' : event.metaKey || event.ctrlKey ? 'also' : 'only'
        if (store === null || how !== 'only' || target.closest('[data-number]') !== null) {
          return own.hand.choose(row.uid, how)
        }
        own.hand.choose(row.uid, 'only')
        const cell = target
          .closest<HTMLElement>('[data-cell]')
          ?.dataset['cell']?.split(':')
          .map(Number)
        if (cell !== undefined) {
          const [begins = 0, y = 0, x = 0] = cell
          return setWriting({ uid: row.uid, on: 'cell', at: begins, cell: [y, x] })
        }
        const line = target.closest<HTMLElement>('[data-from], [data-topic]')
        if (line === null) return
        const letter = letterAt(line, event.clientX, event.clientY)
        if (line.dataset['from'] === undefined) {
          return setWriting({ uid: row.uid, on: 'topic', at: letter })
        }
        setWriting({ uid: row.uid, ...stretchAt(row.body, Number(line.dataset['from']) + letter) })
      },
      onDoubleClick: (event) => {
        const row = rowOf(event.target)
        if (store === null || row === undefined) return
        if ((event.target as Element).closest('[data-number]') !== null) {
          setWriting({ uid: row.uid, on: 'label', at: 0 })
        }
      },
      onPointerMove: (event) => {
        if (event.pointerType === 'touch') return
        const uid = rowOf(event.target)?.uid ?? null
        // what hangs over a clause is over the one before it, and stays its own
        if (uid !== null && uid !== hot) setHot(uid)
      },
      onPointerLeave: () => setHot(null),
    },
  }
}

/** the paragraphs of a clause a letter of it is in, and which letter of those it is */
const stretchAt = (body: string, letter: number): { readonly on: number; readonly at: number } => {
  const place = Math.max(0, Math.min(letter, body.length))
  const words = blocksOf(body).filter(({ kind }) => kind === 'text')
  const own = words.findLast(({ from }) => from <= place) ?? words[0]
  return own === undefined
    ? { on: 0, at: 0 }
    : { on: own.from, at: Math.min(place, own.to) - own.from }
}

/** everything that stands under some clauses, with them */
export const withUnder = (rows: readonly Row[], uids: ReadonlySet<string>): ReadonlySet<string> => {
  const all = new Set<string>()
  for (const [at, { uid }] of rows.entries()) {
    if (!uids.has(uid)) continue
    for (const one of rows.slice(at, endOf(rows, at))) all.add(one.uid)
  }
  return all
}
