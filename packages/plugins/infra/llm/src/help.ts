import { help, Ui } from '@qualy/plugin-ui-registry/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// How the pages of this plugin are used (docs/architecture/help.md). What is
// put into a text is a word of the screen, so it says what the screen says.

const m = messageRefs<typeof M>(import.meta.url)

export const partHelp = {
  personUsage: help`${text(m.usage_title)}, on the page of a person: how much of their own AI allowance they have used. ${text(m.usage_reset)} lets it count from zero again; the allowance of the institution is not changed by it. ${text(m.usage_free)}: only what the institution may use holds them then; everybody who may manage AI has that anyway.`,
}

export const helpTopics = [
  Ui.help({
    id: 'llm/tenant',
    title: text(m.help_ai),
    pages: ['llm/tenant'],
    ask: text(m.help_aiAsk),
    body: help`${text(m.ai_title)} (page:llm/tenant) decides for the whole institution.
1. ${text(m.ai_enable)}: the name of the institution, who is responsible and a public contact are asked for, then the agreement is confirmed.
2. ${text(m.ability_open)} the abilities one by one. Each says what it reads, what it can do, who processes it and how long records are kept. One that handles personal data has further conditions.
3. ${text(m.view_people)}: ${text(m.range_roles)} (the permission for the assistant is given in page:rbac/roles), or ${text(m.range_everyone)}. Opened to everybody, each still finds only what they may see.
When terms or data of an ability change it pauses until somebody presses ${text(m.told_review)}. Closing an ability stops it at once and deletes nothing.
${text(m.budget_title)}: when the allowance is used up the assistant pauses and comes back by itself as older use runs out. The page shows how much was used in the last 30 days.
Each person has an allowance of their own inside it. They see how much is used under their account (page:auth/account); on the page of a person (page:auth/users) it can be set back with ${text(m.usage_reset)}, or lifted with ${text(m.usage_free)}. Everybody has the same; whoever is not held by it is listed under ${text(m.view_people)}.`,
  }),
]
