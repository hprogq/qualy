import { help, only } from '@qualy/plugin-ui-registry/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

const m = messageRefs<typeof M>(import.meta.url)

/** what this plugin puts on the pages of others, told beside them to whoever sees it */
export const partHelp = {
  roundChecks: help`${only('assessment.batch.manage')`${text(m.round_title)}: ${text(m.round_switch)} has each submitted claim compared with its materials, and the reviewer is shown hints with the place in the original. Only claims of participants who agreed are read, and nothing is decided by it. ${text(m.round_repeats)} compares with other claims of this batch, or of more batches of the same people. It can be turned on and off at any time, and needs to be opened for the institution first.`}`,
}
