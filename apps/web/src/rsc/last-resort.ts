import * as m from '@qualy/web-i18n/messages'
import { emergencyPage, type EmergencyWords } from './emergency-document.ts'

/** What the scripts of a page are told of it, once they are there. */
export interface LastResort {
  /** the request the document came on, which is the number of what fails in it */
  readonly number: string | undefined
  /** puts it up, in place of whatever stands */
  readonly show: () => void
  /** and in a moment, should the reader still be here */
  readonly soon: () => void
}

declare global {
  interface Window {
    qualyLastResort?: LastResort
  }
}

/**
 * The page that is shown where nothing of the product can be drawn.
 *
 * Every failure has a page of ours: a page's, its shell's, the document's
 * (route-error.tsx). They are drawn with the document's own code, and where that is
 * what did not come - a connection lost right behind the html, a server started anew at
 * that moment - they fail with it. What the reader had then was the server's html,
 * which looks ready and answers nothing they press, or the router's own page, a word
 * of English over the stack of the error.
 *
 * So a document brings the page along that a server sends when it can draw none, in the
 * reader's language and with the number of the request. It is put up where the scripts
 * could not be fetched, where they could not read what the server sent them, and in the
 * place of the router's own (uncaught.ts), and needs nothing that has still to come.
 *
 * A page that is being left is refused its files as well, by some browsers before the
 * next one is there: hence the moment. And it is put into the document that stands
 * rather than written over it, which would call off the way the reader is on.
 *
 * Runs before anything of ours has been fetched. This function must not close over
 * imports.
 */
export function keepLastResort(root: HTMLElement, page: string, number?: string): void {
  const LEAVING_MS = 1_000
  // settled before anything was drawn, and gone with whatever takes the page's place
  const lang = root.lang
  const mode = root.getAttribute('data-mode')
  const show = () => {
    // that their browser cannot run the scripts has been said
    if (root.hasAttribute('data-browser-unsupported')) return
    // a press is no longer kept for somebody who will hear it later (early-presses.ts)
    window.qualyPresses?.release()
    root.innerHTML = page
    root.lang = lang
    if (mode !== null) root.setAttribute('data-mode', mode)
    root.querySelector('h1')?.focus({ preventScroll: true })
  }
  window.qualyLastResort = { number, show, soon: () => void setTimeout(show, LEAVING_MS) }
}

/** the script that has it at hand, told of the document it is in */
export const lastResortScript = (words: Omit<EmergencyWords, 'title' | 'hint'>): string => {
  const at = { locale: words.locale }
  const page = emergencyPage({
    ...words,
    title: m.load_failedTitle({}, at),
    hint: m.load_failedHint({}, at),
  })
  const given = [page, ...(words.number === undefined ? [] : [words.number])]
    .map((one) => JSON.stringify(one).replaceAll('<', '\\u003c'))
    .join()
  return `(${keepLastResort.toString()})(document.documentElement,${given})`
}

/** `start` fetches the scripts of the page and runs them; where they do not come, that is said */
export const orLastResort = (start: string): string =>
  `${start}.catch(function(){qualyLastResort.soon()})`
