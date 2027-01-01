import { help, only, Ui } from '@qualy/plugin-ui-registry/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// How the pages of this plugin are used (docs/architecture/help.md). What is
// put into a text is a word of the screen, so it says what the screen says.

const m = messageRefs<typeof M>(import.meta.url)

export const helpTopics = [
  Ui.help({
    id: 'auth/account',
    title: text(m.help_account),
    pages: ['auth/account', 'auth/account-security', 'auth/account-profile'],
    ask: text(m.help_accountAsk),
    body: help`On ${text(m.account_security)} (page:auth/account-security) everybody manages their own account.
- ${text(m.account_emailBind)}: enter the address, then open the link in the mail that arrives. The address is for signing in, for notices and for a forgotten password. Changing it asks the person to prove who they are first.
- ${text(m.account_passwordSet)} needs a verified email. ${text(m.account_passwordChange)} asks for the present one. It must not be a common or regular one.
- ${text(m.account_logins)}: other ways to sign in that the institution offers can be bound and unbound here, as long as one way remains.
Name, user type and unit are kept by administrators and cannot be changed here. ${text(m.account_preferences)}, light or dark and the language, are on ${text(m.account_profile)} (page:auth/account-profile).
A password or a code from a mail is never to be written in the conversation; the assistant has no use for it.`,
  }),
  Ui.help({
    id: 'auth/devices',
    title: text(m.help_devices),
    pages: ['auth/account-activity', 'auth/account-security', 'auth/account'],
    ask: text(m.help_devicesAsk),
    body: help`- ${text(m.activity_title)} (page:auth/account-activity) has one's own sign-ins, when, how and on what device, and under ${text(m.activity_changes)} what was changed of the account and by whom.
- On ${text(m.account_security)} (page:auth/account-security) the devices that are signed in are listed. One can be signed out with ${text(m.sessions_end)}, or all others with ${text(m.account_devicesEnd)}.
Whoever sees a sign-in that was not theirs should sign out the other devices and change the password at once.`,
  }),
  Ui.help({
    id: 'auth/users',
    title: text(m.help_users),
    pages: ['auth/users'],
    ask: text(m.help_usersAsk),
    askedBy: ['auth.user.manage'],
    body: help`${text(m.users_title)} (page:auth/users) is where the accounts of all people are kept: who they are, which unit and user type they belong to, and whether they can sign in. They can be searched by name, number or email and filtered by type, status and role.
${only('auth.user.manage')`- ${text(m.users_new)}: name, user type and unit, and if wanted a number, an email and roles. Many at once are brought in from Excel.`}
${only('auth.user.manage')`- Ticked people, or one on their page: ${text(m.people_move)} puts them in another unit, ${text(m.type_act)} changes what kind of user they are, ${text(m.people_disable)} keeps them from signing in and ends their sessions, ${text(m.people_enable)} undoes that, ${text(m.people_delete)} removes the account; what they did stays recorded. Before it is done the page says what it does to their roles and to running batches.`}
- The page of a person has their unit and roles, ways to sign in, sessions and records, as far as the reader is permitted.${only('auth.user.manage')` A forgotten password is reset there as well.`}
A move does not change batches that run: whoever runs them decides on their list of participants.`,
  }),
  Ui.help({
    id: 'auth/user-types',
    title: text(m.help_userTypes),
    pages: ['auth/user-types'],
    ask: text(m.help_userTypesAsk),
    body: help`A user type says what somebody is and where they can belong; a role says what they may do. Everybody has exactly one type and any number of roles.
On ${text(m.types_title)} (page:auth/user-types): ${only('auth.user-type.manage')`${text(m.types_new)}, which kinds of units its people can belong to (${text(m.types_units)}), and which ways to sign in are for them. ${text(m.types_disable)} keeps all people of the type from signing in. One in use cannot be deleted. Which roles a type can hold is set on the role.`}`,
  }),
  Ui.help({
    id: 'auth/login-methods',
    title: text(m.help_loginMethods),
    pages: ['auth/login-methods'],
    ask: text(m.help_loginMethodsAsk),
    askedBy: ['auth.provider.manage'],
    body: help`On ${text(m.loginMethods_title)} (page:auth/login-methods):
${only(
  'auth.provider.manage',
)`1. ${text(m.doors_new)}: choose the kind and the name shown on the sign-in page.
2. ${text(m.doors_connection)}: what the other system gave you. ${text(m.doors_callback)} has to be entered in that system.
3. ${text(m.trial_act)} signs in once with the saved settings and says what came back, without signing anybody in.
4. ${text(m.doors_audience)}: for which user types it is.
5. ${text(m.types_enable)}.`}
${text(m.doors_page)} sets the order: the main ones stand large, the others as icons below, and one can be recommended. Under each way are its sign-ins of the last 30 days and why some failed. Passwords and keys of other systems are typed on the page, never in the conversation.`,
  }),
]

/** what this plugin puts on the pages of others, told beside them to whoever sees it */
export const partHelp = {
  personSignIns: help`${text(m.activity_signIns)}, on the page of a person: when, how and on what device they signed in, and where they are signed in now. ${text(m.person_sessionsEndAll)} signs them out everywhere.`,
}
