// Where the keyboard goes on the bench: the next thing to be written has it
// without being pressed, and what is still missing is gone to and shown.

const WRITES = 'input:not([type="hidden"]), textarea, select, button, [tabindex]'

/** the field a value is determined in, on the claim beside the window */
export const determinedAt = (id: string): HTMLElement | null =>
  document
    .querySelector<HTMLElement>(`[data-filed] [data-determination="${CSS.escape(id)}"]`)
    ?.querySelector<HTMLElement>(WRITES) ?? null

/** gives an element the keyboard, behind the words that are in it already */
export const goTo = (element: HTMLElement): void => {
  element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  element.focus({ preventScroll: true })
  if (element instanceof HTMLTextAreaElement)
    element.setSelectionRange(element.value.length, element.value.length)
}

/** says without words that this is what is still missing */
export const nudge = (element: HTMLElement): void => {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  element.animate(
    [0, -4, 4, -2, 0].map((x) => ({ transform: `translateX(${String(x)}px)` })),
    { duration: 260, easing: 'ease-in-out' },
  )
}
