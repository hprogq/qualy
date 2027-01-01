import { help, only, Ui } from '@qualy/plugin-ui-registry/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// How the pages of this plugin are used (docs/architecture/help.md). What is
// put into a text is a word of the screen, so it says what the screen says.

const m = messageRefs<typeof M>(import.meta.url)

export const helpTopics = [
  Ui.help({
    id: 'rbac/roles',
    title: text(m.help_roles),
    pages: ['rbac/roles'],
    ask: text(m.help_rolesAsk),
    askedBy: ['iam.role.manage'],
    body: help`A role is a set of permissions; it is given to a person at a unit, for that unit alone or with the units below it, for good or until a day (page:rbac/roles).
${only('iam.role.manage')`- ${text(m.role_new)}: ${text(m.roles_orgGroup)} roles hold at units, ${text(m.roles_tenantGroup)} roles in the whole institution. Begin empty or with the permissions of another role.`}
- ${text(m.roles_tabPermissions)}: what it may do. ${text(m.role_tabWho)}: which user types can hold it, and at which kinds of units. ${text(m.role_tabAppoint)}: which roles may give which others. ${text(m.role_tabCodes)}: all permissions against all roles.
${only('iam.role.manage')`- ${text(m.role_enable)} comes before it can be given. ${text(m.role_disable)} takes its effect from everybody who holds it.`}
${only('iam.grant.manage', 'iam.tenant-grant.manage')`- ${text(m.role_give)}: choose people, units and how long. It can also be given on the page of a person. Nobody can give more than they have, nor to themselves.`}
- ${text(m.role_holders)} lists who has it; it can be taken back there.
In batches that exist already a role given later has to be accepted by whoever runs the batch; taken back, it stops at once.`,
  }),
  Ui.help({
    id: 'rbac/own-roles',
    title: text(m.help_own),
    pages: ['rbac/account-roles'],
    ask: text(m.help_ownAsk),
    body: help`${text(m.account_title)} (page:rbac/account-roles) lists the roles one holds, at which units and until when, and what they permit.
Somebody misses a page or a key for one of these reasons: none of their roles permits it; the role is held at another unit; it has run out; in a batch, the role was given after the batch was created and nobody has accepted it there yet; or the current stage does not open it. Roles are given by administrators; the assistant cannot give any.`,
  }),
]

/** what this plugin puts on the pages of others, told beside them to whoever sees it */
export const partHelp = {
  personRoles: help`${text(m.person_places)}, on the page of a person: the roles they hold, at which unit and until when.${only('iam.grant.manage', 'iam.tenant-grant.manage')` ${text(m.person_give)} gives another one; one can be taken back there.`}`,
  personPermissions: help`${text(m.person_permissions)}, on the page of a person: all they may do, where, and which role it comes from. It answers why somebody can or cannot see something.`,
  giveRole: help`${text(m.person_give)}, for ticked people: gives all of them the same role, at their own units or at one that is chosen.`,
  unitDuties: help`${text(m.duties_here)}, on a unit: who holds a role here, and who holds one above that reaches down to it.`,
  typeRoles: help`${text(m.typeRoles_title)}, on a user type: the roles its people can be given.${only('iam.role.manage')` It is changed on the role, under who can hold it.`}`,
}
