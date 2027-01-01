import { Layer } from 'effect'
import { Plugin } from '@qualy/plugin-kit'
import { Api } from '@qualy/api-kit/plugin'
import { Audit } from '@qualy/audit-contract/plugin'
import { Db } from '@qualy/plugin-database/plugin'
import {
  endingAdviceSlot,
  roundNoticeSlot,
  stageFollowerSlot,
} from '@qualy/plugin-assessment/surfaces'
import { Kept } from '@qualy/plugin-assessment/plugin'
import { Ui } from '@qualy/plugin-ui-registry/plugin'
import { Access } from '@qualy/rbac-contract/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import {
  AUTHENTICATED,
  permissionOf,
  WORKSPACE_SHELL,
  workspaceNavigation,
} from '@qualy/ui-contract'
import type * as M from '#messages'
import { publicationActions } from './actions.ts'
import { publicationApiGroup } from './api.ts'
import { compositeForeignKeys, entities } from './db/entities.ts'
import { MANAGE, permissions } from './permissions.ts'
import { publicationApiHandlers } from './server/http.ts'
import { keptPublications } from './server/keeping.ts'
import { publicationsLayer } from './server/publications.ts'
import { toldLayer } from './server/told.ts'
import { helpTopics, partHelp } from './help.ts'

// Publishing what a round came to: a complete copy of it as of one moment,
// taken once, shown to the people in it for as long and as widely as an
// administrator decides. The arithmetic and the record of the round are the
// assessment core's; what this plugin owns is the copy and who sees it.

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

/** both pages are pages of the round their address names */
const ROUND = { type: 'assessment-batch', param: 'batchId' }

const plugin = Plugin.define(
  '@qualy/plugin-assessment-publication',
  {
    dependsOn: [
      '@qualy/plugin-assessment',
      '@qualy/plugin-audit',
      '@qualy/plugin-auth',
      '@qualy/plugin-database',
      '@qualy/plugin-org',
      '@qualy/plugin-rbac',
      '@qualy/plugin-settings',
      '@qualy/plugin-ui-registry',
    ],
  },
  Db.entities(entities, {
    compositeForeignKeys,
    // the round hangs on the core's tables, and the names of whoever decided
    // something are read from auth's
    dependsOn: ['@qualy/plugin-org', '@qualy/plugin-auth', '@qualy/plugin-assessment'],
    baselineDir: 'db/baseline',
  }),
  Access.permissions('assessment-publication', permissions),
  Audit.actions('assessment-publication', publicationActions),
  Plugin.layer(toldLayer.pipe(Layer.provideMerge(publicationsLayer))),
  // a round's statistics can be read of what was published of it
  Kept.rounds(keptPublications),
  Api.group(publicationApiGroup, publicationApiHandlers),
  // what was published, for the people it is about
  Ui.page({
    id: 'assessment-publication/round',
    path: '/assessment/batches/:batchId/published',
    component: Ui.react('./client/PublicationPage'),
    layout: WORKSPACE_SHELL,
    within: ROUND,
    title: text(m.navigation_mine),
    visibility: AUTHENTICATED,
  }),
  Ui.page({
    id: 'assessment-publication/manage',
    path: '/assessment/batches/:batchId/publications',
    component: Ui.react('./client/PublicationsPage'),
    layout: WORKSPACE_SHELL,
    within: ROUND,
    title: text(m.navigation_manage),
    visibility: AUTHENTICATED,
    views: {
      param: 'tab',
      names: {
        results: text(m.tab_results),
        checks: text(m.tab_checks),
        settings: text(m.tab_settings),
        events: text(m.tab_events),
      },
    },
  }),
  Ui.surfaces({
    collections: [
      {
        collection: workspaceNavigation,
        id: 'assessment-publication/round/rail',
        value: {
          id: 'assessment-publication/round/rail',
          label: text(m.navigation_mine),
          target: { kind: 'page', pageId: 'assessment-publication/round' },
          icon: 'megaphone',
          capability: 'assessment/personal',
          order: 6,
          group: 'assessment/batch-personal',
        },
        visibility: AUTHENTICATED,
      },
      {
        collection: workspaceNavigation,
        id: 'assessment-publication/manage/rail',
        value: {
          id: 'assessment-publication/manage/rail',
          label: text(m.navigation_manage),
          target: { kind: 'page', pageId: 'assessment-publication/manage' },
          icon: 'megaphone',
          capability: 'assessment/manage',
          order: 25,
          group: 'assessment/batch-admin',
        },
        visibility: permissionOf(MANAGE),
      },
    ],
    slots: [
      {
        key: roundNoticeSlot.key,
        id: 'assessment-publication/waiting',
        component: Ui.react('./client/WaitingNotice'),
        visibility: permissionOf(MANAGE),
        help: partHelp.waiting,
        order: 10,
      },
      {
        key: roundNoticeSlot.key,
        id: 'assessment-publication/on-show',
        component: Ui.react('./client/RoundNotice'),
        visibility: AUTHENTICATED,
        help: partHelp.onShow,
        order: 20,
      },
      {
        key: endingAdviceSlot.key,
        id: 'assessment-publication/shown',
        component: Ui.react('./client/EndingAdvice'),
        visibility: permissionOf(MANAGE),
        help: partHelp.ending,
      },
      {
        key: stageFollowerSlot.key,
        id: 'assessment-publication/following',
        component: Ui.react('./client/StageFollower'),
        visibility: permissionOf(MANAGE),
        help: partHelp.following,
      },
    ],
  }),
  ...helpTopics,
)

export default plugin
