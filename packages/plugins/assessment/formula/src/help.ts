import { help, only, Ui } from '@qualy/plugin-ui-registry/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// How the pages of this plugin are used (docs/architecture/help.md). What is
// put into a text is a word of the screen, so it says what the screen says.

const m = messageRefs<typeof M>(import.meta.url)

export const helpTopics = [
  Ui.help({
    id: 'assessment-formula/write',
    title: text(m.help_write),
    pages: ['assessment-formula/list', 'assessment-formula/editor', 'assessment-formula/templates'],
    ask: text(m.help_writeAsk),
    body: help`A formula computes the points of a claim where a fixed amount or a table cannot say it, for example by hours or from three conditions and more. First look whether a table does; many items need no formula.
1. On ${text(m.navigation_formulas)} (page:assessment-formula/list) press ${text(m.list_new)}, or begin from ${text(m.navigation_templates)} (page:assessment-formula/templates), which copies a formula shared by others.
2. ${text(m.parameters_label)}: what goes in, each with a name people read, a kind and limits. On an item each of them becomes a fixed value or something determined per claim.
3. ${text(m.editor_source)}: the code. It is checked while one types.
4. ${text(m.editor_tests)}: inputs with the points they should give. Before publishing at least one is needed and all have to pass. ${text(m.editor_tryTitle)} computes any input at once.
5. ${text(m.editor_save)} keeps a draft. ${text(m.editor_publishOpen)} makes a version that never changes any more. Only published versions can be used on items: there choose the formula under the scoring of the item.
A newer version is not taken over by items by itself; they show that there is one.
${text(m.history_title)} has every saved state and version, and can restore one.${only('assessment.formula.share')` ${text(m.sharing_manage)} lets units use the formula as a template.`} ${text(m.editor_archiveFormula)} puts it away; items that use it are not affected.`,
  }),
]

/** what this plugin puts on the pages of others, told beside them to whoever sees it */
export const partHelp = {
  usingOne: help`On the page of an item for its scoring, when a formula is chosen: pick the formula and its version, and say for each parameter whether it has a fixed value or is determined for each claim. Where a newer version is there, it says so.`,
}
