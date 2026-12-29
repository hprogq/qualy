import type { Stand } from '../../dictionaries/sheet/store.ts'
import { named, sameText, sentOf, type Text } from './state.ts'

// A text that is being written on, for as long as its page is open: what it
// is now, what it was before each act, and what of it the server has.

export interface TextMoment {
  readonly text: Text
  readonly unsaved: boolean
  readonly undoable: boolean
  readonly redoable: boolean
}

/** as many acts as can be taken back */
const STEPS = 200

export interface TextStore {
  readonly get: () => TextMoment
  readonly subscribe: (on: () => void) => () => void
  /** does something to it; one that comes to nothing is no act */
  readonly act: (to: (text: Text) => Text) => void
  readonly undo: () => void
  readonly redo: () => void
  readonly stand: () => Stand
  /** what is sent of it, and what has become of it once that is with the server */
  readonly sent: () => { readonly body: ReturnType<typeof sentOf>; readonly of: Text }
  readonly keep: (of: Text, ids: readonly string[], stand: Stand) => void
  /** something the server has done to it by itself, to all that can be come back to as well */
  readonly told: (to: (text: Text) => Text, stand: Stand) => void
}

export const createTextStore = (first: Text, stand: Stand): TextStore => {
  let past: readonly Text[] = []
  let future: readonly Text[] = []
  let kept = first
  let from = stand
  let now: TextMoment = { text: first, unsaved: false, undoable: false, redoable: false }
  const listeners = new Set<() => void>()
  const show = (text: Text) => {
    now = {
      text,
      unsaved: !sameText(kept, text),
      undoable: past.length > 0,
      redoable: future.length > 0,
    }
    for (const listener of listeners) listener()
  }
  return {
    get: () => now,
    subscribe: (on) => {
      listeners.add(on)
      return () => listeners.delete(on)
    },
    act: (to) => {
      const next = to(now.text)
      if (next === now.text) return
      past = [...past, now.text].slice(-STEPS)
      future = []
      show(next)
    },
    undo: () => {
      const before = past.at(-1)
      if (before === undefined) return
      past = past.slice(0, -1)
      future = [now.text, ...future]
      show(before)
    },
    redo: () => {
      const [after, ...others] = future
      if (after === undefined) return
      past = [...past, now.text]
      future = others
      show(after)
    },
    stand: () => from,
    sent: () => ({ body: sentOf(now.text, kept), of: now.text }),
    keep: (of, ids, next) => {
      from = next
      kept = named(of, ids)
      // the same clauses go by the ids they were given, wherever they are come back to
      const given = new Map(kept.rows.map(({ uid, id }) => [uid, id]))
      const known = (text: Text): Text => ({
        ...text,
        rows: text.rows.map((row) => {
          const id = given.get(row.uid) ?? null
          // one that is not with the server any more is a new one, should it come back
          return id === row.id ? row : { ...row, id }
        }),
      })
      past = past.map(known)
      future = future.map(known)
      show(known(now.text))
    },
    told: (to, next) => {
      from = next
      kept = to(kept)
      past = past.map(to)
      future = future.map(to)
      show(to(now.text))
    },
  }
}
