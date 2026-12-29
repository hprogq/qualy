import { Plugin } from '@qualy/plugin-kit'
import { Ui } from '@qualy/plugin-ui-registry/plugin'
import { siteRegistrationContext } from './server/site-registration.ts'
import {
  ACCOUNT_SHELL,
  accountHeader,
  accountNavigationFigure,
  APP_SHELL,
  BLANK_SHELL,
  drawerAccount,
  drawerIdentity,
  drawerSignOut,
  appDock,
  appNavigationBadge,
  headerActions,
  overPage,
  sidebarUser,
  WORKSPACE_SHELL,
  workspaceContext,
  workspaceNavigationBadge,
} from '@qualy/ui-contract'

// A layout plugin ships one thing: implementations behind layout contracts.
// It depends on no business plugin, no business plugin depends on it, and
// the description is the whole entry. The four application shells come
// from one module (see client/shells.ts), so they load as one, and each
// names the slots it renders so the runtime fetches them beside it: the top
// bar's two, what stands beside and over the page, what stands at the head of
// the rail and beside its entries, and for a round the drawer's three, mounted
// ahead of being opened.

const EVERY = [headerActions, sidebarUser, appDock, overPage]

const plugin = Plugin.define(
  '@qualy/plugin-layout-default',
  { dependsOn: ['@qualy/plugin-ui-registry'] },
  Ui.documentContext(siteRegistrationContext),
  Ui.layout({
    contract: APP_SHELL,
    component: Ui.react('./client/shells', 'AppShell'),
    slots: [...EVERY, appNavigationBadge],
  }),
  Ui.layout({
    contract: WORKSPACE_SHELL,
    component: Ui.react('./client/shells', 'WorkspaceShell'),
    slots: [
      ...EVERY,
      drawerIdentity,
      drawerAccount,
      drawerSignOut,
      workspaceContext,
      workspaceNavigationBadge,
    ],
  }),
  Ui.layout({
    contract: ACCOUNT_SHELL,
    component: Ui.react('./client/shells', 'AccountShell'),
    slots: [...EVERY, accountHeader, accountNavigationFigure],
  }),
  Ui.layout({
    contract: BLANK_SHELL,
    component: Ui.react('./client/BlankShell'),
  }),
)

export default plugin
