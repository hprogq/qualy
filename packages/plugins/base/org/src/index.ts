import { Plugin } from '@qualy/plugin-kit'
import { OrgUsage } from '@qualy/org-contract/plugin'
import { Api } from '@qualy/api-kit/plugin'
import { Db } from '@qualy/plugin-database/plugin'
import { Ui } from '@qualy/plugin-ui-registry/plugin'
import { Access } from '@qualy/rbac-contract/plugin'
import { Audit } from '@qualy/audit-contract/plugin'
import { orgActions } from './actions.ts'
import {
  APP_SHELL,
  AUTHENTICATED,
  PUBLIC,
  applicationFigure,
  navigationGroups,
  permissionOf,
  unitAside,
  actLog,
} from '@qualy/ui-contract'
import { orgApiGroup } from './api.ts'
import { compositeForeignKeys, entities } from './db/entities.ts'
import { permissions } from './permissions.ts'
import { orgApiHandlers } from './server/http.ts'
import { serviceLayer } from './server/index.ts'
import { unitName, unitTypeName } from './server/objects.ts'
import { helpTopics } from './help.ts'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

// The plugin, as one description: its tables, one screen, its permission
// codes, its api group, and the service the rest of the assembly calls.

const plugin = Plugin.define(
  '@qualy/plugin-org',
  {
    dependsOn: [
      '@qualy/plugin-audit',
      '@qualy/plugin-auth',
      '@qualy/plugin-database',
      '@qualy/plugin-rbac',
      '@qualy/plugin-ui-registry',
    ],
  },
  Db.entities(entities, { compositeForeignKeys, baselineDir: 'db/baseline' }),
  Ui.object({
    type: 'org.node',
    label: text(m.object_node),
    icon: 'building-2',
    bind: unitName,
  }),
  Ui.object({
    type: 'org.type',
    label: text(m.object_type),
    icon: 'network',
    bind: unitTypeName,
  }),
  Ui.page({
    id: 'org/page',
    path: '/organization/tree',
    component: Ui.react('./client/OrgPage'),
    layout: APP_SHELL,
    visibility: permissionOf('org.tree.read'),
    slots: [unitAside, actLog],
    object: { type: 'org.node', param: 'node', in: 'query' },
    navigation: {
      label: text(m.navigation_organization),
      icon: 'building-2',
      order: 10,
      group: 'org/structure',
    },
  }),
  // The rules the structure is built by: the kinds of units there are, and
  // which may stand under which. Changed a few times in the life of an
  // organization, where the units themselves are changed every term.
  Ui.page({
    id: 'org/types',
    path: '/organization/types',
    component: Ui.react('./client/TypesPage'),
    layout: APP_SHELL,
    visibility: permissionOf('org.tree.read'),
    slots: [actLog],
    object: { type: 'org.type', param: 'type', in: 'query' },
    navigation: {
      label: text(m.navigation_types),
      icon: 'network',
      order: 20,
      group: 'org/structure',
    },
  }),
  // The first page of the application on a phone, which has no room for the list of
  // its pages beside one of them. Asked of a session alone: it is offered to whoever
  // may see something it lists, and lists only that.
  Ui.page({
    id: 'org/front',
    path: '/organization',
    component: Ui.react('./client/OrganizationFront'),
    layout: APP_SHELL,
    title: text(m.navGroup_organization),
    visibility: AUTHENTICATED,
  }),
  Ui.slot({
    key: applicationFigure.key,
    id: 'org/figures',
    component: Ui.react('./client/FrontFigures'),
    visibility: permissionOf('org.tree.read'),
  }),
  // The application this domain anchors, which auth and rbac also file their
  // pages under: the tree, the people in it, and what they are allowed to do
  // are one subject, and calling it "administration" said only who was
  // allowed in rather than what it was about.
  Ui.surfaces({
    collections: [
      {
        collection: navigationGroups,
        id: 'org/organization',
        value: {
          id: 'org/organization',
          label: text(m.navGroup_organization),
          order: 40,
          icon: 'users',
          home: 'org/front',
        },
        visibility: PUBLIC,
      },
      // its three parts, which the plugins of each file their pages under
      ...(
        [
          ['org/structure', text(m.navGroup_structure), 10],
          ['org/people', text(m.navGroup_people), 20],
          ['org/system', text(m.navGroup_system), 30],
        ] as const
      ).map(([id, label, order]) => ({
        collection: navigationGroups,
        id,
        value: { id, label, order, parent: 'org/organization' as const },
        visibility: PUBLIC,
      })),
    ],
  }),
  OrgUsage.provider,
  OrgUsage.typeProvider,
  OrgUsage.moveProvider,
  Access.permissions('org', permissions),
  Audit.actions('org', orgActions),
  Api.group(orgApiGroup, orgApiHandlers),
  Plugin.layer(serviceLayer),
  ...helpTopics,
)

export default plugin

// the handler layers stay named exports beside the descriptor: tests build
// single groups from them, and a value export costs nothing
export { orgApiHandlers as apiHandlers } from './server/http.ts'
