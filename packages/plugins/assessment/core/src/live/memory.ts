import type { AssessmentLiveEvent } from './events.ts'

// What was announced lately, for a page that opens its channel a moment after
// it was drawn.
//
// A page is read by the server, sent, and taken over by the browser, and only
// then dials. Whatever happened in between it has not heard - and the only
// safe thing to say to it was to read everything again, so every page of a
// round was read twice, a second apart. The page says when it was drawn, and
// what was announced since is looked up here: nothing it would have heard, or
// just the kinds it missed.
//
// Kept by each process for itself, of what it heard itself. Where it cannot
// vouch for the whole of the time asked about - it was not listening yet, the
// listener was down, it is too long ago, or there was too much of it - it says
// so, and the page reads everything as before.

/** how long back an announcement is remembered, and how many at most */
const REMEMBERED_MS = 120_000
const REMEMBERED = 4_096

/**
 * How much earlier than asked it looks: the page's clock is another process's,
 * and an announcement may still have been under way as the page was read.
 */
const MARGIN_MS = 2_000

export interface AnnouncementMemory {
  /** the listener is up from now on */
  readonly listening: () => void
  /** the listener is gone: what is announced from now on is not heard */
  readonly deaf: () => void
  readonly heard: (event: AssessmentLiveEvent) => void
  /**
   * What was announced from this instant on; undefined where that is not known
   * for all of the time since.
   */
  readonly since: (at: number) => readonly AssessmentLiveEvent[] | undefined
}

export const announcementMemory = (now: () => number = Date.now): AnnouncementMemory => {
  let kept: { readonly at: number; readonly event: AssessmentLiveEvent }[] = []
  /** all that was announced from here on is in `kept` */
  let complete = Number.POSITIVE_INFINITY
  const forget = () => {
    const from = now() - REMEMBERED_MS
    const recent = kept.findIndex((one) => one.at >= from)
    const over = Math.max(recent === -1 ? kept.length : recent, kept.length - REMEMBERED)
    if (over <= 0) return
    complete = Math.max(complete, kept[over - 1]!.at + 1)
    kept = kept.slice(over)
  }
  return {
    listening: () => {
      kept = []
      complete = now()
    },
    deaf: () => {
      kept = []
      complete = Number.POSITIVE_INFINITY
    },
    heard: (event) => {
      kept.push({ at: now(), event })
      // tidied now and then, not at every word
      if (kept.length > REMEMBERED * 1.25) forget()
    },
    since: (at) => {
      forget()
      const from = at - MARGIN_MS
      // an instant that has not come yet is no page's
      if (!Number.isFinite(at) || at > now() + MARGIN_MS) return undefined
      if (from < complete || from < now() - REMEMBERED_MS) return undefined
      return kept.filter((one) => one.at >= from).map(({ event }) => event)
    },
  }
}
