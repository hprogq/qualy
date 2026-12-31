import type { Entering } from '@qualy/ui/enters'

// What of these pages comes onto them as somebody goes there (`Enters`). What is
// marked `data-enters` is brought by each turn of a page; the words of what
// stands beside it come with the page alone, and the paper under the chosen one
// of them is there from the first, since it is one with the sheet.

const MARKED: Entering = { of: '[data-enters=""]', from: 'below' }

/** the list of the questions, a group and a question that is read */
export const paperEntering: {
  readonly beside: readonly Entering[]
  readonly parts: readonly Entering[]
} = {
  beside: [
    {
      of: '[data-slot="folio-contents"] > :not([data-slot="folio-lines"]) > *, [data-slot="folio-line"] > :not([data-line-mark])',
      from: 'start',
    },
  ],
  parts: [
    {
      of: '[data-slot="folio-head"] > *, [data-slot="folio-line-across"], [data-slot="folio-body"] [role="row"]',
      from: 'below',
    },
    MARKED,
  ],
}

/** the pages a question is set up on */
export const setupEntering: typeof paperEntering = {
  beside: [
    { of: '[data-enters="start"], [data-rail-entry] > :not([data-rail-mark])', from: 'start' },
  ],
  parts: [MARKED],
}
