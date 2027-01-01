import { Api } from '@qualy/api-kit/plugin'
import { Db } from '@qualy/plugin-database/plugin'
import { Plugin } from '@qualy/plugin-kit'
import { Ui } from '@qualy/plugin-ui-registry/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import {
  ACCOUNT_SHELL,
  accountNavigation,
  AUTHENTICATED,
  BLANK_SHELL,
  overPage,
} from '@qualy/ui-contract'
import type * as M from '#messages'
import { agreementsApiGroup } from './api.ts'
import { entities } from './db/entities.ts'
import { ASK_PAGE } from './pages.ts'
import { AgreementPoint } from './plugin.ts'
import { agreementsApiHandlers } from './server/http.ts'
import { keepingLayer } from './server/keeping.ts'
import { ownAgreements } from './server/own.ts'
import { helpTopics } from './help.ts'

// What people say yes or no to for themselves: asked once, on the way in, and
// kept where they find it again. What there is to say something to is declared
// by whoever needs the answer (./plugin.ts).

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

const plugin = Plugin.define(
  '@qualy/plugin-agreements',
  {
    dependsOn: ['@qualy/plugin-auth', '@qualy/plugin-database', '@qualy/plugin-ui-registry'],
  },
  Db.entities([...entities]),
  // and at the door: before anything else, whichever way somebody signed in
  Plugin.provideExtension(AgreementPoint, { compile: ownAgreements }),
  Plugin.layer(keepingLayer),
  Api.group(agreementsApiGroup, agreementsApiHandlers),
  Ui.page({
    id: ASK_PAGE,
    path: '/agreements',
    component: Ui.react('./client/AskPage'),
    layout: BLANK_SHELL,
    title: text(m.title),
    visibility: AUTHENTICATED,
  }),
  // over a page that is open only once what somebody had agreed to has ended;
  // the page is left as it is, and nothing on it is lost
  Ui.slot({
    key: overPage.key,
    id: ASK_PAGE,
    component: Ui.react('./client/AskOver'),
    visibility: AUTHENTICATED,
  }),
  Ui.page({
    id: 'agreements/own',
    path: '/account/agreements',
    component: Ui.react('./client/OwnPage'),
    layout: ACCOUNT_SHELL,
    title: text(m.title),
    visibility: AUTHENTICATED,
  }),
  Ui.collection(accountNavigation, {
    id: 'agreements/own',
    value: {
      id: 'agreements/own',
      label: text(m.title),
      target: { kind: 'page', pageId: 'agreements/own' },
      icon: 'file-check',
      order: 50,
    },
    visibility: AUTHENTICATED,
  }),
  ...helpTopics,
)

export default plugin
