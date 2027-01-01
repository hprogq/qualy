import { Plugin } from '@qualy/plugin-kit'
import { People } from '@qualy/auth-contract/plugin'
import { OrgUsage } from '@qualy/org-contract/plugin'
import { grantsAtNode, grantsInMove, rolesOfUnitType } from './server/node-usage.ts'
import { rolesInChange } from './server/people-usage.ts'
import { Api } from '@qualy/api-kit/plugin'
import { Db } from '@qualy/plugin-database/plugin'
import { Ui } from '@qualy/plugin-ui-registry/plugin'
import { Access } from '@qualy/rbac-contract/plugin'
import { Audit } from '@qualy/audit-contract/plugin'
import { accessActions } from './actions.ts'
import {
  ACCOUNT_SHELL,
  APP_SHELL,
  AUTHENTICATED,
  accountAside,
  accountNavigation,
  accountNavigationFigure,
  applicationFigure,
  permissionOf,
  unitAside,
  userTypePart,
  peopleActs,
  personPlaces,
  personSection,
  personSections,
  actLog,
} from '@qualy/ui-contract'
import { ACCOUNT_ROLES } from './account.ts'
import { accessApiGroup } from './api.ts'
import { compositeForeignKeys, entities } from './db/entities.ts'
import { permissions } from './permissions.ts'
import { accessApiHandlers } from './server/http/access.ts'
import { serviceLayer } from './server/index.ts'
import { roleName } from './server/objects.ts'
import { helpTopics, partHelp } from './help.ts'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

/** the side of a person this plugin keeps: what they may do */
const PERMISSIONS_SIDE = 'rbac/permissions'

// The plugin, as one description: authorization itself, its tables, its own
// codes - declared like any contributor's, into the registry its service
// provides - the one screen that administers it, and its api group.

const plugin = Plugin.define(
  '@qualy/plugin-rbac',
  { dependsOn: ['@qualy/plugin-audit', '@qualy/plugin-database', '@qualy/plugin-ui-registry'] },
  Db.entities(entities, {
    compositeForeignKeys,
    dependsOn: ['@qualy/plugin-org', '@qualy/plugin-auth'],
  }),
  Ui.object({
    type: 'iam.role',
    label: text(m.object_role),
    icon: 'shield-check',
    bind: roleName,
  }),
  Ui.page({
    id: 'rbac/roles',
    path: '/organization/roles',
    component: Ui.react('./client/RolesPage'),
    layout: APP_SHELL,
    visibility: permissionOf('iam.role.read'),
    slots: [actLog],
    object: { type: 'iam.role', param: 'role', in: 'query' },
    navigation: {
      label: text(m.navigation_roles),
      icon: 'shield-check',
      order: 30,
      group: 'org/people',
    },
  }),
  Ui.slot({
    key: applicationFigure.key,
    id: 'rbac/figures',
    component: Ui.react('./client/roles/RolesCount'),
    visibility: permissionOf('iam.role.read'),
  }),
  // The roles somebody holds, on the units they stand under; a key that gives
  // one to several people at once; and what all of it lets a person do.
  Ui.slot({
    key: personPlaces.key,
    id: 'rbac/person-roles',
    component: Ui.react('./client/person/PersonRoles'),
    visibility: permissionOf('iam.grant.read'),
    help: partHelp.personRoles,
  }),
  Ui.slot({
    key: peopleActs.key,
    id: 'rbac/give-role',
    component: Ui.react('./client/person/PeopleKey'),
    visibility: permissionOf('iam.grant.manage'),
    help: partHelp.giveRole,
  }),
  Ui.surfaces({
    collections: [
      {
        collection: personSections,
        id: PERMISSIONS_SIDE,
        value: { id: PERMISSIONS_SIDE, label: text(m.person_permissions), order: 30 },
        visibility: permissionOf('iam.authorization.inspect'),
      },
    ],
    slots: [
      {
        key: personSection.key,
        id: PERMISSIONS_SIDE,
        component: Ui.react('./client/person/PermissionsSide'),
        visibility: permissionOf('iam.authorization.inspect'),
        help: partHelp.personPermissions,
      },
    ],
  }),
  // the reader's own roles, under their own account: read-only, and asked of
  // nobody but the one signed in, so being signed in is the whole authority
  Ui.page({
    id: 'rbac/account-roles',
    path: '/account/roles',
    component: Ui.react('./client/AccountRolesPage'),
    layout: ACCOUNT_SHELL,
    title: text(m.account_title),
    visibility: AUTHENTICATED,
  }),
  Ui.collection(accountNavigation, {
    id: ACCOUNT_ROLES,
    value: {
      id: ACCOUNT_ROLES,
      label: text(m.account_title),
      target: { kind: 'page', pageId: 'rbac/account-roles' },
      icon: 'key-round',
      order: 40,
    },
    visibility: AUTHENTICATED,
  }),
  Ui.slot({
    key: accountNavigationFigure.key,
    id: 'rbac/account-roles',
    component: Ui.react('./client/account/RolesFigure'),
    visibility: AUTHENTICATED,
  }),
  Ui.slot({
    key: accountAside.key,
    id: 'rbac/account-roles',
    component: Ui.react('./client/account/RolesAside'),
    order: 20,
    visibility: AUTHENTICATED,
  }),
  // who holds a duty over a unit, beside the unit on the organization's page
  Ui.slot({
    key: unitAside.key,
    id: 'rbac/unit-duties',
    component: Ui.react('./client/UnitDuties'),
    visibility: permissionOf('iam.grant.read'),
    help: partHelp.unitDuties,
  }),
  // which roles a kind of person may hold, on that kind's own page
  Ui.slot({
    key: userTypePart.key,
    id: 'rbac/type-roles',
    component: Ui.react('./client/TypeRoles'),
    visibility: permissionOf('iam.role.read'),
    help: partHelp.typeRoles,
  }),
  OrgUsage.reporter(grantsAtNode),
  OrgUsage.typeReporter(rolesOfUnitType),
  OrgUsage.moveReporter(grantsInMove),
  People.changeReporter(rolesInChange),
  Access.permissions('rbac', permissions),
  Audit.actions('rbac', accessActions),
  // rbac owns the catalog: contributors declare, this compiles the value
  Access.provider,
  // and owns the assembly capability that validates the same declarations at
  // `qualy resolve`; imported by the CLI, never by a booting server
  Plugin.capability('permissions', () => import('./assembly/index.ts')),
  Api.group(accessApiGroup, accessApiHandlers),
  Plugin.layer(serviceLayer),
  ...helpTopics,
)

export default plugin

// the handler layers stay named exports beside the descriptor: tests build
// single groups from them, and a value export costs nothing
export { accessApiHandlers as apiHandlers } from './server/http/access.ts'
