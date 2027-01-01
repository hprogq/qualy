import { help } from '@qualy/plugin-ui-registry/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

const m = messageRefs<typeof M>(import.meta.url)

/** what this plugin puts on the pages of others, told beside them to whoever sees it */
export const partHelp = {
  formulaReview: help`${text(m.cardTitle)}, beside the code of a formula: changes the assistant proposed, to be taken over or not. They do not enter the history by being shown.`,
  draftItems: help`${text(m.entry_items)}, in the menu for new items: drafts items from clauses or from pasted rules in a conversation with the assistant; each draft is decided one by one.`,
}
