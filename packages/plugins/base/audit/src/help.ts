import { help, Ui } from '@qualy/plugin-ui-registry/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// How the pages of this plugin are used (docs/architecture/help.md). What is
// put into a text is a word of the screen, so it says what the screen says.

const m = messageRefs<typeof M>(import.meta.url)

export const helpTopics = [
  Ui.help({
    id: 'audit/events',
    title: text(m.help_trail),
    pages: ['audit/events'],
    ask: text(m.help_trailAsk),
    body: help`${text(m.events_title)} (page:audit/events), for the last 90 days. ${text(m.acts_title)}: who did what to what, when, and whether it worked; an entry opens to show what was changed. ${text(m.signIns_title)}: who signed in, how, on what device and from which address, and why an attempt failed. Both are searched by name, number or address and filtered by kind, result and day. Nothing in it can be changed or deleted.`,
  }),
]

/** what this plugin puts on the pages of others, told beside them to whoever sees it */
export const partHelp = {
  actLog: help`The record of changes of this page: what was changed here in the last 90 days, when and by whom. All of it stands on ${text(m.events_title)} (page:audit/events).`,
  personActs: help`${text(m.userEvents_title)}, on the page of a person: what they did, or what was done to their account, for the last 90 days.`,
}
