import { help, only, Ui } from '@qualy/plugin-ui-registry/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// How the pages of this plugin are used (docs/architecture/help.md). What is
// put into a text is a word of the screen, so it says what the screen says.

const m = messageRefs<typeof M>(import.meta.url)

export const helpTopics = [
  Ui.help({
    id: 'org/units',
    title: text(m.help_units),
    pages: ['org/page'],
    ask: text(m.help_unitsAsk),
    askedBy: ['org.tree.manage'],
    body: help`${text(m.navigation_organization)} (page:org/page) shows the units as a chart or a list; pressing one opens it.
${only(
  'org.tree.manage',
)`- ${text(m.new_title)}: several at once, one name per line. What kinds of units can stand under another is set on the types. ${text(m.act_copy)} makes a whole branch after the pattern of another and replaces words in the names.
- ${text(m.act_rename)}, ${text(m.act_move)} (with everything below it), ${text(m.act_retype)}. Before it is done the page says what follows for roles and batches.
- Deleting is possible once nothing holds the unit: people, roles in use or running batches; the page lists them and leads there. Deleted units are in ${text(m.bin_title)} and can be restored.`}
Roles held at a unit usually reach the units below it, so a move can change who may do what.`,
  }),
  Ui.help({
    id: 'org/types',
    title: text(m.help_types),
    pages: ['org/types'],
    body: help`${text(m.types_title)} (page:org/types), such as college, department, class, say which levels an organization has. For each type: ${text(m.types_children)}. Units can only be created and moved as these rules allow. Review flows of batches refer to these types as levels ("the one at the college of the participant"), and roles can be limited to types. A type in use cannot be deleted; the page says what uses it.`,
  }),
  Ui.help({
    id: 'org/front',
    title: text(m.help_front),
    pages: ['org/front'],
    ask: text(m.help_frontAsk),
    body: help`This page (page:org/front) gathers what says who belongs where and who may do what, as far as the person is permitted to see it.
- Units (page:org/page) are the tree of the organization; types of units (page:org/types) say which levels it has.
- User types (page:auth/user-types) say what somebody is and at which kinds of units they can belong. Users (page:auth/users) each have one unit and one type.
- Roles (page:rbac/roles) say what somebody may do. A role is given to a person at a unit, and can reach the units below it.
Setting up an institution goes in this order: types of units, units, user types, roles, then users, one by one or from Excel.`,
  }),
]
