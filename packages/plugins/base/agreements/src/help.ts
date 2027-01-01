import { help, Ui } from '@qualy/plugin-ui-registry/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// How the pages of this plugin are used (docs/architecture/help.md). What is
// put into a text is a word of the screen, so it says what the screen says.

const m = messageRefs<typeof M>(import.meta.url)

export const helpTopics = [
  Ui.help({
    id: 'agreements/own',
    title: text(m.help_own),
    pages: ['agreements/own'],
    ask: text(m.help_ownAsk),
    body: help`${text(m.title)} (page:agreements/own) lists the agreements that concern the person, when they agreed or declined, and the text as it is now. Parts marked ${text(m.own_optional)} can be turned on and off at any time, one by one; declining one only leaves out what it is for, and everything else goes on as before. ${text(m.own_look)} opens the whole text. When an agreement changes, the person is asked again.`,
  }),
]
