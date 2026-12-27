import { Plugin } from '@qualy/plugin-kit'
import { OrgUsage } from '@qualy/org-contract/plugin'
import { grantsAtNode, grantsInMove, rolesOfUnitType } from './server/node-usage.ts'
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
  USER_DETAIL_SHELL,
  accountNavigation,
  permissionOf,
  unitAside,
  userTypePart,
  userDetailNavigation,
} from '@qualy/ui-contract'
import { accessApiGroup } from './api.ts'
import { compositeForeignKeys, entities } from './db/entities.ts'
import { permissions } from './permissions.ts'
import { accessApiHandlers } from './server/http/access.ts'
import { serviceLayer } from './server/index.ts'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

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
  Ui.page({
    id: 'rbac/roles',
    path: '/organization/roles',
    component: Ui.react('./client/RolesPage'),
    layout: APP_SHELL,
    visibility: permissionOf('iam.role.read'),
    navigation: {
      label: text(m.navigation_roles),
      icon: 'shield-check',
      order: 30,
      group: 'org/people',
    },
  }),
  // One role's own page, reached from its row: configuring a role is three
  // tabs and two switches, which is a page's worth and was a cramped half of
  // one while it shared the screen with the list.
  Ui.page({
    id: 'rbac/role',
    path: '/organization/roles/:roleId',
    component: Ui.react('./client/RolePage'),
    layout: APP_SHELL,
    title: text(m.roles_edit),
    visibility: permissionOf('iam.role.read'),
    object: { type: 'iam.role', param: 'roleId' },
  }),
  // What one person has been granted, as a section of their record. The
  // page is this plugin's because the grants are: the user screen used to
  // read this api directly, which was the one edge between the two plugins
  // that neither contract admitted.
  Ui.page({
    id: 'rbac/user-role-grants',
    path: '/organization/users/:userId/role-grants',
    component: Ui.react('./client/UserRoleGrantsPage'),
    layout: USER_DETAIL_SHELL,
    title: text(m.userDetail_roleGrants),
    visibility: permissionOf('iam.grant.read'),
  }),
  Ui.collection(userDetailNavigation, {
    id: 'rbac/user-detail/role-grants',
    value: {
      id: 'rbac/user-detail/role-grants',
      label: text(m.userDetail_roleGrants),
      target: { kind: 'page', pageId: 'rbac/user-role-grants' },
      icon: 'shield-check',
      order: 30,
    },
    visibility: permissionOf('iam.grant.read'),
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
    id: 'rbac/account/roles',
    value: {
      id: 'rbac/account/roles',
      label: text(m.account_title),
      target: { kind: 'page', pageId: 'rbac/account-roles' },
      icon: 'id-card',
      order: 2,
    },
    visibility: AUTHENTICATED,
  }),
  // who holds a duty over a unit, beside the unit on the organization's page
  Ui.slot({
    key: unitAside.key,
    id: 'rbac/unit-duties',
    component: Ui.react('./client/UnitDuties'),
    visibility: permissionOf('iam.grant.read'),
  }),
  // which roles a kind of person may hold, on that kind's own page
  Ui.slot({
    key: userTypePart.key,
    id: 'rbac/type-roles',
    component: Ui.react('./client/TypeRoles'),
    visibility: permissionOf('iam.role.read'),
  }),
  OrgUsage.reporter(grantsAtNode),
  OrgUsage.typeReporter(rolesOfUnitType),
  OrgUsage.moveReporter(grantsInMove),
  Access.permissions('rbac', permissions),
  Audit.actions('rbac', accessActions),
  // rbac owns the catalog: contributors declare, this compiles the value
  Access.provider,
  // and owns the assembly capability that validates the same declarations at
  // `qualy resolve`; imported by the CLI, never by a booting server
  Plugin.capability('permissions', () => import('./assembly/index.ts')),
  Api.group(accessApiGroup, accessApiHandlers),
  Plugin.layer(serviceLayer),
)

export default plugin

// the handler layers stay named exports beside the descriptor: tests build
// single groups from them, and a value export costs nothing
export { accessApiHandlers as apiHandlers } from './server/http/access.ts'
