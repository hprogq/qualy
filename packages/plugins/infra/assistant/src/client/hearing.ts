import { Option, Schema } from 'effect'
import type { Current } from '../view.ts'
import { Heard } from '../words.ts'

// What is written while it is written, over a connection that is there for as
// long as a turn runs. The conversation itself is read as ever: this is only
// what is not in it yet, kept apart so that a word more draws the last lines
// again and nothing else. Without the connection nothing is heard, and the
// conversation is read again and again instead.

/** what there is of a turn that is not in the conversation yet */
export interface Going {
  readonly writing: string | null
  readonly current: Current | null
}

const heardIn = Schema.decodeUnknownOption(Heard)

/**
 * Puts together what is heard. What was written down in between is read
 * before anything that comes after it is shown: until then the words it was
 * are still there, and they stand in the conversation the moment they go here.
 */
export const makeHearing = (
  /** reads the conversation anew, and says whether the turn still runs */
  read: () => Promise<{ readonly runs: boolean }>,
  /** how far of it has been read */
  revision: () => number,
) => {
  let now: Going | null = null
  let waiting: Heard[] = []
  let reading = false
  /** the connection is gone: what was heard on it is only shown until it was read */
  let gone = false
  const listeners = new Set<() => void>()
  const show = (next: Going | null) => {
    if (next === now) return
    now = next
    for (const listen of listeners) listen()
  }
  const told = (was: Going, one: Heard): Going => {
    switch (one.kind) {
      case 'sync':
        return { writing: one.writing, current: one.current }
      case 'words': {
        const text = (was.writing ?? '').slice(0, one.at) + one.text
        return { ...was, writing: text === '' ? null : text }
      }
      case 'step':
        return { ...was, current: one.current }
      case 'text': {
        const { current } = was
        return current === null
          ? was
          : {
              ...was,
              current: { ...current, text: (current.text ?? '').slice(0, one.at) + one.text },
            }
      }
      case 'changed':
        return was
    }
  }
  /** what is told against more than has been read by now */
  const isAhead = (one: Heard) =>
    one.kind === 'changed' || (one.kind === 'sync' && one.revision > revision())
  const goOn = async () => {
    if (reading) return
    reading = true
    while (waiting.length > 0 || gone) {
      const first = waiting[0]
      if (first === undefined || isAhead(first)) {
        const { runs } = await read().catch(() => ({ runs: !gone }))
        // the page has it a task later, and this comes after that
        await new Promise((later) => setTimeout(later))
        // all that was written down by then was read at once
        while (waiting[0]?.kind === 'changed') waiting.shift()
        // what is over stands in the conversation, all of it; and once nothing
        // more is heard, what was read counts
        if (!runs || (gone && waiting.length === 0)) {
          waiting = []
          gone = false
          show(null)
        }
        // one that could not be read is shown all the same: it is not read for ever
        else if (waiting[0]?.kind === 'sync') show(told(NOTHING, waiting.shift()!))
        continue
      }
      let next = now ?? NOTHING
      while (waiting.length > 0 && !isAhead(waiting[0]!)) next = told(next, waiting.shift()!)
      show(next)
    }
    reading = false
  }
  return {
    get: () => now,
    subscribe: (listen: () => void) => {
      listeners.add(listen)
      return () => void listeners.delete(listen)
    },
    hear: (word: unknown) => {
      const one = heardIn(word)
      // a newer server may say more than this page knows of
      if (Option.isNone(one)) return
      gone = false
      waiting.push(one.value)
      void goOn()
    },
    /** nothing more is heard: what was heard is shown until it can be read */
    silence: () => {
      if (now === null && waiting.length === 0) return
      gone = true
      void goOn()
    },
  }
}
const NOTHING: Going = { writing: null, current: null }
export type Hearing = ReturnType<typeof makeHearing>
