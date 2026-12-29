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

/** moves what is being read, its papers or whatever lies open beside them; false where nothing is */
export const scrollPapers = ({ pages, lines, end }: PaperScroll, held: boolean): boolean => {
  const pane = [...document.querySelectorAll<HTMLElement>('[data-papers], [data-read]')].find(
    (one) => one.closest('[inert]') === null,
  )
  if (pane === undefined) return false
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

/** how far down the pane a part of a file is brought: what stands above it is read with it */
const DOWN_THE_PANE = 0.32

/**
 * Brings a file into sight in the pane it lies in, or a part of it: that is
 * four edges in thousandths of the sheet.
 */
export const showPaper = (
  n: number,
  place: PaperPlace = 'papers',
  part: readonly [number, number, number, number] | null = null,
): void => {
  const pane = document.querySelector<HTMLElement>(`[data-${place}]`)
  const paper = pane?.querySelector<HTMLElement>(`[data-paper="${String(n)}"]`)
  if (pane == null || paper == null) return
  pane.dispatchEvent(new CustomEvent(PAPER_ASKED, { detail: n }))
  const from = pane.getBoundingClientRect()
  const top = pane.scrollTop + paper.getBoundingClientRect().top - from.top - 14
  const sheet = part === null ? null : paper.querySelector<HTMLElement>('[data-sheet]')
  if (part === null || sheet === null) return pane.scrollTo({ top, behavior: scrollMotion() })
  const box = sheet.getBoundingClientRect()
  const [l, t, r] = part
  pane.scrollTo({
    top: Math.max(
      top,
      pane.scrollTop + box.top - from.top + (t / 1000) * box.height - DOWN_THE_PANE * from.height,
    ),
    // drawn larger than the pane, it is brought into its middle from the side as well
    left: pane.scrollLeft + box.left - from.left + ((l + r) / 2000) * box.width - from.width / 2,
    behavior: scrollMotion(),
  })
}
