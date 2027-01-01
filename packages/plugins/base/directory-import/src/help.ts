import { help, Ui } from '@qualy/plugin-ui-registry/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// How the pages of this plugin are used (docs/architecture/help.md). What is
// put into a text is a word of the screen, so it says what the screen says.

const m = messageRefs<typeof M>(import.meta.url)

export const helpTopics = [
  Ui.help({
    id: 'directory-import/users',
    title: text(m.help_import),
    pages: ['auth/users'],
    permissions: ['auth.user.manage'],
    ask: text(m.help_importAsk),
    body: help`On the page of users (page:auth/users) press ${text(m.win_act)}.
1. Choose the Excel file. Its first rows need a header; the order of columns does not matter.
2. Settings: the user type of these people, the unit above the units of the file, and which column is the name, the number, the email and each level of units. They are guessed from the header and can be changed.
3. ${text(m.win_result)}: every row is checked before anything is written: how many people are new or there already, which units would be made, and which rows have mistakes, which can be downloaded as a list. People who are there already are left as they are.
4. Import. All of it is written, or nothing.
${text(m.records_title)} keeps every import with what became of its people. ${text(m.reverse_confirm)} deletes the people one import created, as long as they are still there; ${text(m.clean_action)} takes away units it made that stayed empty.`,
  }),
]

/** what this plugin puts on the pages of others, told beside them to whoever sees it */
export const partHelp = {
  importKey: help`${text(m.win_act)}: brings in users and their units from an Excel file.`,
  records: help`${text(m.records_title)}: every import with the people and units it made; one can be revoked there.`,
}
