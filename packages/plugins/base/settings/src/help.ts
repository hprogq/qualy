import { help, Ui } from '@qualy/plugin-ui-registry/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// How the pages of this plugin are used (docs/architecture/help.md). What is
// put into a text is a word of the screen, so it says what the screen says.

const m = messageRefs<typeof M>(import.meta.url)

export const helpTopics = [
  Ui.help({
    id: 'settings/terminology',
    title: text(m.help_terms),
    pages: ['settings/terminology'],
    ask: text(m.help_termsAsk),
    body: help`${text(m.terminology_title)} (page:settings/terminology) says what this institution calls things, for example how the number of a person is called. Each word is set per language, with the place where it shows. After ${text(m.terminology_save)} it holds at once on all pages, in templates and in exported files. ${text(m.terminology_reset)} goes back to the usual word. It renames things only; nothing works differently.`,
  }),
]
