import { scrollMotion } from '../pointer.ts'

/** brings a file into sight in the pane it lies in */
export const showPaper = (n: number): void => {
  const paper = document.querySelector<HTMLElement>(`[data-paper="${String(n)}"]`)
  const pane = paper?.closest('[data-papers]')
  if (paper == null || pane == null) return
  pane.scrollTo({
    top: pane.scrollTop + paper.getBoundingClientRect().top - pane.getBoundingClientRect().top - 14,
    behavior: scrollMotion(),
  })
}
