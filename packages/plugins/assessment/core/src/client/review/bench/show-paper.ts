import { scrollMotion } from '../pointer.ts'

/** how far a key goes in what is being read: whole panes, lines, or to one of its ends */
export interface PaperScroll {
  readonly pages?: 1 | -1
  readonly lines?: Readonly<{ x: number; y: number }>
  readonly end?: 'first' | 'last'
}

const LINE = 64
/** what was just read stays in sight at the edge */
const PAGE = 0.88

/** moves what is being read, its papers or the other claim beside them; false where nothing is */
export const scrollPapers = ({ pages, lines, end }: PaperScroll, held: boolean): boolean => {
  const pane =
    document.querySelector<HTMLElement>('[data-papers]:not([inert])') ??
    document.querySelector<HTMLElement>('[data-other-papers]')
  if (pane === null) return false
  // held down, the movements would be cut short by one another
  const behavior = held ? 'auto' : scrollMotion()
  if (end !== undefined) pane.scrollTo({ top: end === 'first' ? 0 : pane.scrollHeight, behavior })
  else
    pane.scrollBy({
      top: (pages ?? 0) * pane.clientHeight * PAGE + (lines?.y ?? 0) * LINE,
      left: (lines?.x ?? 0) * LINE,
      behavior,
    })
  return true
}

/** the panes files lie in: the claim's own, and another claim's beside them */
export type PaperPlace = 'papers' | 'other-papers'

/** told to the pane with the number of the file that was asked for */
export const PAPER_ASKED = 'qualy:paper-asked'

/** brings a file into sight in the pane it lies in */
export const showPaper = (n: number, place: PaperPlace = 'papers'): void => {
  const pane = document.querySelector<HTMLElement>(`[data-${place}]`)
  const paper = pane?.querySelector<HTMLElement>(`[data-paper="${String(n)}"]`)
  if (pane == null || paper == null) return
  pane.dispatchEvent(new CustomEvent(PAPER_ASKED, { detail: n }))
  pane.scrollTo({
    top: pane.scrollTop + paper.getBoundingClientRect().top - pane.getBoundingClientRect().top - 14,
    behavior: scrollMotion(),
  })
}
