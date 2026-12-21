import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as Terms from '#messages'

const terms = messageRefs<typeof Terms>(import.meta.url)
export const formulaTerms = {
  formula: text(terms.list_title),
  example: text(terms.editor_releaseCaseTitle),
}
