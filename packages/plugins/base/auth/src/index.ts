import { Layer } from 'effect'
import { Metering } from '@qualy/allowance-contract/plugin'
import { OrgUsage } from '@qualy/org-contract/plugin'
import { peopleAtNode, peopleInMove, userTypesOfUnitType } from './server/node-usage.ts'
import { Plugin } from '@qualy/plugin-kit'
import { Cli } from '@qualy/plugin-kit/cli'
import { Api } from '@qualy/api-kit/plugin'
import { Db } from '@qualy/plugin-database/plugin'
import { Login, People } from '@qualy/auth-contract/plugin'
import { Ui } from '@qualy/plugin-ui-registry/plugin'
import { Access } from '@qualy/rbac-contract/plugin'
import { Audit } from '@qualy/audit-contract/plugin'
import { Settings } from '@qualy/settings-contract/plugin'
import { authTermCategories, authTermDefinitions } from './terms.ts'
import { SIGN_IN_PAGE, SIGN_IN_PAGE_PATH } from '@qualy/auth-contract/sign-in-failure'
import { CONFIRM_EMAIL_PATH, LOGIN_METHODS_PATH, RESET_PASSWORD_PATH } from './constants.ts'
import { userActions } from './actions.ts'
import { SIGN_INS_SIDE } from './sides.ts'
import {
  APP_SHELL,
  AUTHENTICATED,
  BLANK_SHELL,
  ENTRANCE,
  PUBLIC,
  orgNodePicker,
  peoplePicker,
  peoplePickerView,
  permissionOf,
  personAside,
  personEnd,
  personSection,
  personSections,
  drawerAccount,
  drawerIdentity,
  drawerSignOut,
  applicationFigure,
  sidebarUser,
  ACCOUNT_SHELL,
  accountAside,
  accountHeader,
  accountNavigation,
  primaryNavigation,
  personPlaces,
  peopleActs,
  usersPageActions,
  peopleView,
  peopleViewFigure,
  actLog,
  userTypePart,
} from '@qualy/ui-contract'
import { config } from './server/auth-config.ts'
import { identityApiGroup } from './api.ts'
import { loginIconApiGroup } from './api/login-icons.ts'
import { selfApiGroup } from './api/self.ts'
import { sessionApiGroup } from './api/session.ts'
import { loginIconApiHandlers } from './server/icons.ts'
import { compositeForeignKeys, entities } from './db/entities.ts'
import { permissions } from './permissions.ts'
import { peopleMeter } from './server/population.ts'
import { identityApiHandlers } from './server/http/identity.ts'
import { pluginLayer } from './server/index.ts'
import { personName, signInName, userTypeName } from './server/objects.ts'
import { selfApiHandlers } from './server/http/self.ts'
import { sessionApiHandlers } from './server/http/session.ts'
import { helpTopics, partHelp } from './help.ts'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

// The plugin, as one description: identity itself, its tables, four screens,
// a header slot, its permission codes, and its two api groups.

const plugin = Plugin.define(
  '@qualy/plugin-auth',
  {
    dependsOn: [
      '@qualy/plugin-allowances',
      '@qualy/plugin-audit',
      '@qualy/plugin-captcha',
      '@qualy/plugin-database',
      '@qualy/plugin-mail',
      '@qualy/plugin-rbac',
      '@qualy/plugin-secrets',
      '@qualy/plugin-storage',
      '@qualy/plugin-ui-registry',
    ],
    config,
  },
  Db.entities(entities, {
    compositeForeignKeys,
    dependsOn: ['@qualy/plugin-org'],
    baselineDir: 'db/baseline',
  }),
  Audit.actions('auth', userActions),
  // an operator's way to give an imported account this deployment's password,
  // run over the assembled services and never by the serving process
  Cli.command({
    namespace: 'auth',
    name: 'set-password',
    summary: "set a person's password from a variable in this process's environment",
    context: 'runtime',
    load: () => import('./cli/set-password.ts'),
  }),
  // the words a tenant may choose for this domain, compiled by the settings plugin
  Settings.definitions({
    categories: Object.values(authTermCategories),
    settings: Object.values(authTermDefinitions),
  }),
  // the deployment's own address, which is no institution's: where one says
  // which is theirs, and goes on to sign in there
  Ui.page({
    id: 'auth/institutions',
    path: '/',
    component: Ui.react('./client/InstitutionsPage'),
    layout: BLANK_SHELL,
    visibility: ENTRANCE,
    title: text(m.institutions_title),
  }),
  Ui.page({
    // the page the browser sends an anonymous visitor to sign in at, by id
    id: SIGN_IN_PAGE,
    // the address redirect drivers send a failed sign-in back to
    path: SIGN_IN_PAGE_PATH,
    component: Ui.react('./client/LoginPage'),
    layout: BLANK_SHELL,
    visibility: PUBLIC,
    // no menu entry to borrow the words from: a page reached before there is
    // anybody to show a menu to
    title: text(m.navigation_login),
  }),
  Ui.object({
    type: 'auth.user',
    label: text(m.object_user),
    icon: 'user-round',
    person: true,
    bind: personName,
  }),
  Ui.object({
    type: 'auth.user-type',
    label: text(m.object_userType),
    icon: 'id-card',
    bind: userTypeName,
  }),
  Ui.object({
    type: 'auth.provider',
    label: text(m.object_provider),
    icon: 'key-round',
    bind: signInName,
  }),
  Ui.page({
    id: 'auth/users',
    path: '/organization/users',
    component: Ui.react('./client/iam/UsersPage'),
    layout: APP_SHELL,
    visibility: permissionOf('auth.user.read'),
    slots: [
      personSection,
      personAside,
      personEnd,
      personPlaces,
      peopleActs,
      usersPageActions,
      peopleView,
      peopleViewFigure,
      actLog,
    ],
    // somebody is read beside the list they stand in, with whatever every
    // plugin keeps about them: a link to them opens them there
    object: { type: 'auth.user', param: 'person', in: 'query' },
    navigation: {
      label: text(m.navigation_users),
      icon: 'users',
      order: 10,
      group: 'org/people',
    },
  }),
  // How somebody comes in, among the sides of them. It is security data, so it
  // is there for whoever may administer accounts, and read only of the ones
  // they do.
  Ui.surfaces({
    collections: [
      {
        collection: personSections,
        id: SIGN_INS_SIDE,
        value: { id: SIGN_INS_SIDE, label: text(m.activity_signIns), order: 40 },
        visibility: permissionOf('auth.user.manage'),
      },
    ],
    slots: [
      {
        key: personSection.key,
        id: SIGN_INS_SIDE,
        component: Ui.react('./client/iam/users/SignInsSide'),
        visibility: permissionOf('auth.user.manage'),
        help: partHelp.personSignIns,
      },
      {
        key: personAside.key,
        id: SIGN_INS_SIDE,
        component: Ui.react('./client/iam/users/SignInsAside'),
        order: 20,
        visibility: permissionOf('auth.user.manage'),
      },
    ],
  }),
  // The reader's own account. An entry of its own at the end of the top bar
  // for anybody signed in; the pages are about the reader and nobody else, so
  // a session is all they ask for. The first of them is the sections
  // themselves on a phone.
  Ui.page({
    id: 'auth/account',
    path: '/account',
    component: Ui.react('./client/account/AccountHomePage'),
    layout: ACCOUNT_SHELL,
    title: text(m.account_home),
    visibility: AUTHENTICATED,
  }),
  Ui.page({
    id: 'auth/account-profile',
    path: '/account/profile',
    component: Ui.react('./client/account/AccountProfilePage'),
    layout: ACCOUNT_SHELL,
    title: text(m.account_profile),
    visibility: AUTHENTICATED,
  }),
  // how they come in, how well that is kept, and where they are signed in
  Ui.page({
    id: 'auth/account-security',
    path: '/account/security',
    component: Ui.react('./client/account/AccountSecurityPage'),
    layout: ACCOUNT_SHELL,
    title: text(m.account_security),
    visibility: AUTHENTICATED,
  }),
  // what has happened to it, apart from how it stands now
  Ui.page({
    id: 'auth/account-activity',
    path: '/account/activity',
    component: Ui.react('./client/account/AccountActivityPage'),
    layout: ACCOUNT_SHELL,
    title: text(m.activity_title),
    visibility: AUTHENTICATED,
  }),
  // where the links mail sends land: public, because the person following
  // one may be signed out, or on another device
  Ui.page({
    id: 'auth/reset-password',
    path: RESET_PASSWORD_PATH,
    component: Ui.react('./client/recovery/ResetPasswordPage'),
    layout: BLANK_SHELL,
    title: text(m.reset_title),
    visibility: PUBLIC,
  }),
  Ui.page({
    id: 'auth/email-confirmation',
    path: CONFIRM_EMAIL_PATH,
    component: Ui.react('./client/recovery/ConfirmEmailPage'),
    layout: BLANK_SHELL,
    title: text(m.confirm_title),
    visibility: PUBLIC,
  }),
  Ui.slot({
    key: accountHeader.key,
    id: 'auth/account-header',
    component: Ui.react('./client/account/AccountHeader'),
    visibility: AUTHENTICATED,
  }),
  Ui.slot({
    key: accountAside.key,
    id: 'auth/account-safety',
    component: Ui.react('./client/account/SafetyAside'),
    order: 10,
    visibility: AUTHENTICATED,
  }),
  Ui.surfaces({
    collections: [
      {
        collection: primaryNavigation,
        id: 'auth/account',
        value: {
          id: 'auth/account',
          label: text(m.navigation_account),
          target: { kind: 'page', pageId: 'auth/account' },
          icon: 'user-round',
          // after every application, whatever they are numbered
          order: 10_000,
        },
        visibility: AUTHENTICATED,
      },
      {
        collection: accountNavigation,
        id: 'auth/account/profile',
        value: {
          id: 'auth/account/profile',
          label: text(m.account_profile),
          target: { kind: 'page', pageId: 'auth/account-profile' },
          icon: 'id-card',
          order: 0,
        },
        visibility: AUTHENTICATED,
      },
      {
        collection: accountNavigation,
        id: 'auth/account/security',
        value: {
          id: 'auth/account/security',
          label: text(m.account_security),
          target: { kind: 'page', pageId: 'auth/account-security' },
          icon: 'shield-check',
          order: 20,
        },
        visibility: AUTHENTICATED,
      },
      {
        collection: accountNavigation,
        id: 'auth/account/activity',
        value: {
          id: 'auth/account/activity',
          label: text(m.activity_title),
          target: { kind: 'page', pageId: 'auth/account-activity' },
          icon: 'history',
          order: 30,
        },
        visibility: AUTHENTICATED,
      },
    ],
  }),
  Ui.page({
    id: 'auth/user-types',
    path: '/organization/user-types',
    component: Ui.react('./client/iam/UserTypesPage'),
    layout: APP_SHELL,
    visibility: permissionOf('auth.user-type.read'),
    slots: [userTypePart, actLog],
    object: { type: 'auth.user-type', param: 'type', in: 'query' },
    navigation: {
      label: text(m.navigation_userTypes),
      icon: 'id-card',
      order: 20,
      group: 'org/people',
    },
  }),
  Ui.page({
    id: 'auth/login-methods',
    path: LOGIN_METHODS_PATH,
    component: Ui.react('./client/iam/LoginMethodsPage'),
    layout: APP_SHELL,
    visibility: permissionOf('auth.provider.read'),
    slots: [actLog],
    object: { type: 'auth.provider', param: 'provider', in: 'query' },
    navigation: {
      label: text(m.navigation_loginMethods),
      icon: 'key-round',
      order: 40,
      group: 'org/people',
    },
  }),
  // how it stands with each of the three, on the application's first page in the hand;
  // which of them the reader may see is asked with the line itself
  Ui.slot({
    key: applicationFigure.key,
    id: 'auth/figures',
    component: Ui.react('./client/iam/FrontFigures'),
    visibility: AUTHENTICATED,
  }),
  // the account at the end of the top bar; it shows a sign-in link to
  // anonymous visitors, so it is public
  Ui.slot({
    key: sidebarUser.key,
    id: 'auth/user-menu',
    component: Ui.react('./client/UserMenu'),
    visibility: PUBLIC,
  }),
  // the same account, on the narrow shell's navigation drawer: who is in at
  // the head, preferences and the way out at the foot. Public for the same
  // reason the top bar's corner is - the head offers sign-in to anonymous
  // visitors, and the foot's controls are browser preferences.
  Ui.slot({
    key: drawerIdentity.key,
    id: 'auth/drawer-identity',
    component: Ui.react('./client/DrawerIdentity'),
    visibility: PUBLIC,
  }),
  Ui.slot({
    key: drawerAccount.key,
    id: 'auth/drawer-account',
    component: Ui.react('./client/DrawerAccount'),
    visibility: PUBLIC,
  }),
  Ui.slot({
    key: drawerSignOut.key,
    id: 'auth/drawer-sign-out',
    component: Ui.react('./client/DrawerSignOut'),
    visibility: PUBLIC,
  }),
  // Choosing people, and choosing units. Same permission as reading people
  // anywhere else: a screen that needs a picker does not get to see more than
  // its reader may.
  Ui.slot({
    key: peoplePicker.key,
    id: 'auth/people-picker',
    component: Ui.react('./client/iam/PeoplePicker'),
    visibility: permissionOf('auth.user.read'),
  }),
  // The same drawing with nobody in it, for a screen whose population is
  // narrower than the directory and differently authorized. It fetches
  // nothing and decides nothing about who may be seen, so it asks for no
  // permission of its own - the caller has already proved its own page.
  Ui.slot({
    key: peoplePickerView.key,
    id: 'auth/people-picker-view',
    component: Ui.react('./client/iam/PeoplePickerView'),
    visibility: AUTHENTICATED,
  }),
  Ui.slot({
    key: orgNodePicker.key,
    id: 'auth/org-node-picker',
    component: Ui.react('./client/iam/OrgNodePicker'),
    visibility: permissionOf('auth.user.read'),
  }),
  OrgUsage.reporter(peopleAtNode),
  OrgUsage.typeReporter(userTypesOfUnitType),
  OrgUsage.moveReporter(peopleInMove),
  Access.permissions('auth', permissions),
  Metering.meter({
    code: 'auth.people',
    of: 'tenant',
    name: text(m.meter_people),
    unit: 'count',
    bind: peopleMeter,
  }),
  // auth owns the sign-in registry: drivers declare, this interprets
  Login.provider,
  // and interprets what every plugin says of a change of people
  People.changeProvider,
  Api.group(identityApiGroup, identityApiHandlers),
  Api.group(sessionApiGroup, sessionApiHandlers),
  Api.group(selfApiGroup, selfApiHandlers),
  Api.group(loginIconApiGroup, loginIconApiHandlers),
  Plugin.layer(pluginLayer),
  ...helpTopics,
)

export default plugin

// the handler layers stay named exports beside the descriptor: tests build
// single groups from them, and a value export costs nothing
export const apiHandlers = Layer.mergeAll(identityApiHandlers, sessionApiHandlers, selfApiHandlers)
