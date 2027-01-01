import { Plugin } from '@qualy/plugin-kit'
import { Api } from '@qualy/api-kit/plugin'
import { Db } from '@qualy/plugin-database/plugin'
import { Ui } from '@qualy/plugin-ui-registry/plugin'
import { Access } from '@qualy/rbac-contract/plugin'
import { Audit } from '@qualy/audit-contract/plugin'
import {
  actLog,
  actLogFigure,
  APP_SHELL,
  permissionOf,
  personAside,
  personSection,
  personSections,
} from '@qualy/ui-contract'
import { auditActions } from './actions.ts'
import { ACTS_SIDE } from './sides.ts'
import { auditApiGroup } from './api.ts'
import { entities } from './db/entities.ts'
import { permissions } from './permissions.ts'
import { auditApiHandlers, serviceLayer } from './server/index.ts'
import { helpTopics, partHelp } from './help.ts'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

// The trail as one description: the table events land in, the writer every
// recording plugin reaches through the contract, the one read permission,
// the screen that reads it, and the action catalog this plugin owns.
//
// Owning `Audit.provider` is what makes audit a mandatory base capability:
// a plugin that declares actions in an assembly without this plugin has an
// unprovided extension point, which is a hard failure at boot - never a
// silently unrecorded operation.

const plugin = Plugin.define(
  '@qualy/plugin-audit',
  { dependsOn: ['@qualy/plugin-database', '@qualy/plugin-ui-registry'] },
  // org for the tenant edge; auth read-only, so the trail can show an
  // actor's current name when the event kept no snapshot
  Db.entities(entities, { dependsOn: ['@qualy/plugin-org', '@qualy/plugin-auth'] }),
  Ui.page({
    id: 'audit/events',
    path: '/organization/audit',
    component: Ui.react('./client/AuditEventsPage'),
    layout: APP_SHELL,
    visibility: permissionOf('audit.event.read'),
    navigation: {
      label: text(m.navigation_events),
      icon: 'clipboard-list',
      order: 20,
      group: 'org/system',
    },
  }),
  // What was done to the things some other page is about, for that page to
  // show: the trail itself decides who may see it, as it does here
  Ui.slot({
    key: actLog.key,
    id: 'audit/act-log',
    component: Ui.react('./client/ActLogSlot'),
    visibility: permissionOf('audit.event.read'),
    help: partHelp.actLog,
  }),
  Ui.slot({
    key: actLogFigure.key,
    id: 'audit/act-log-figure',
    component: Ui.react('./client/ActLogFigure'),
    visibility: permissionOf('audit.event.read'),
  }),
  // somebody's part of the trail, among the sides of them
  Ui.surfaces({
    collections: [
      {
        collection: personSections,
        id: ACTS_SIDE,
        value: { id: ACTS_SIDE, label: text(m.userEvents_title), order: 50 },
        visibility: permissionOf('audit.event.read'),
      },
    ],
    slots: [
      {
        key: personSection.key,
        id: ACTS_SIDE,
        component: Ui.react('./client/PersonActs'),
        visibility: permissionOf('audit.event.read'),
        help: partHelp.personActs,
      },
      {
        key: personAside.key,
        id: ACTS_SIDE,
        component: Ui.react('./client/PersonActsAside'),
        order: 30,
        visibility: permissionOf('audit.event.read'),
      },
    ],
  }),
  Access.permissions('audit', permissions),
  Audit.provider,
  Audit.actions('audit', auditActions),
  Api.group(auditApiGroup, auditApiHandlers),
  Plugin.layer(serviceLayer),
  ...helpTopics,
)

export default plugin

// the handler layer stays a named export beside the descriptor: tests build
// single groups from it, and a value export costs nothing
export { auditApiHandlers as apiHandlers } from './server/index.ts'
