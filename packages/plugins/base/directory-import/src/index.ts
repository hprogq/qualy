import { Plugin } from '@qualy/plugin-kit'
import { Api } from '@qualy/api-kit/plugin'
import { Db } from '@qualy/plugin-database/plugin'
import { Ui } from '@qualy/plugin-ui-registry/plugin'
import { Audit } from '@qualy/audit-contract/plugin'
import {
  peopleView,
  peopleViewFigure,
  peopleViews,
  permissionOf,
  usersPageActions,
} from '@qualy/ui-contract'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { directoryImportActions } from './actions.ts'
import { directoryApiGroup } from './api.ts'
import { entities } from './db/entities.ts'
import { directoryApiHandlers, serviceLayer } from './server/index.ts'
import { RECORDS_VIEW } from './views.ts'
import { helpTopics, partHelp } from './help.ts'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

// People in bulk, as one description: the history tables, the two screens,
// the button on the users screen that leads to them, the audit actions and
// the api. No permission of its own: creating people is `auth.user.manage`
// where they will stand, taking them away again is `auth.user.delete`, and
// making units is `org.tree.manage` - the same words the single acts use.
//
// A thin plugin over auth, org and storage on purpose: it orchestrates,
// and asks each owner through the port that owner publishes.

const plugin = Plugin.define(
  '@qualy/plugin-directory-import',
  {
    dependsOn: [
      '@qualy/plugin-audit',
      '@qualy/plugin-auth',
      '@qualy/plugin-database',
      '@qualy/plugin-org',
      '@qualy/plugin-rbac',
      '@qualy/plugin-settings',
      '@qualy/plugin-storage',
      '@qualy/plugin-ui-registry',
    ],
  },
  // history points at the tenant; people and units it names are read from
  // their owners' tables, never pinned
  Db.entities(entities, {
    dependsOn: ['@qualy/plugin-org', '@qualy/plugin-auth', '@qualy/plugin-rbac'],
  }),
  Audit.actions('directory', directoryImportActions),
  // no page of its own: a key over the list the people are added to, and what
  // was brought in before as another list of the same page
  Ui.surfaces({
    collections: [
      {
        collection: peopleViews,
        id: RECORDS_VIEW,
        value: { id: RECORDS_VIEW, label: text(m.records_title), order: 10 },
        visibility: permissionOf('auth.user.manage'),
      },
    ],
    slots: [
      {
        key: usersPageActions.key,
        id: 'directory-import/key',
        component: Ui.react('./client/ImportKey'),
        visibility: permissionOf('auth.user.manage'),
        help: partHelp.importKey,
        order: 10,
      },
      {
        key: peopleViewFigure.key,
        id: RECORDS_VIEW,
        component: Ui.react('./client/records/RecordsFigure'),
        visibility: permissionOf('auth.user.manage'),
      },
      {
        key: peopleView.key,
        id: RECORDS_VIEW,
        component: Ui.react('./client/records/RecordsView'),
        visibility: permissionOf('auth.user.manage'),
        help: partHelp.records,
      },
    ],
  }),
  Api.group(directoryApiGroup, directoryApiHandlers),
  Plugin.layer(serviceLayer),
  ...helpTopics,
)

export default plugin

export { directoryApiHandlers as apiHandlers } from './server/index.ts'
