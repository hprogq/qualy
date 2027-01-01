import { Api } from '@qualy/api-kit/plugin'
import { Plugin } from '@qualy/plugin-kit'
import { help, Ui } from '@qualy/plugin-ui-registry/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import { ACCOUNT_SHELL, accountNavigation, AUTHENTICATED } from '@qualy/ui-contract'
import type * as M from '#messages'
import { personalSpaceApiGroup } from './api.ts'
import { personalSpaceApiHandlers } from './server/http.ts'

// Where somebody finds the files that are their own again: how much room they
// take, which there are, and taking them away. What puts files there and what
// uses them is the business of whoever does; storage keeps them.

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

const PAGE = 'personal-space/own'

const plugin = Plugin.define(
  '@qualy/plugin-personal-space',
  { dependsOn: ['@qualy/plugin-auth', '@qualy/plugin-storage', '@qualy/plugin-ui-registry'] },
  Api.group(personalSpaceApiGroup, personalSpaceApiHandlers),
  Ui.page({
    id: PAGE,
    path: '/account/space',
    component: Ui.react('./client/SpacePage'),
    layout: ACCOUNT_SHELL,
    title: text(m.title),
    visibility: AUTHENTICATED,
  }),
  Ui.collection(accountNavigation, {
    id: PAGE,
    value: {
      id: PAGE,
      label: text(m.title),
      target: { kind: 'page', pageId: PAGE },
      icon: 'hard-drive',
      order: 40,
    },
    visibility: AUTHENTICATED,
  }),
  Ui.help({
    id: 'personal-space/files',
    title: text(m.help_files),
    pages: [PAGE],
    ask: text(m.help_filesAsk),
    body: help`${text(m.title)} (page:personal-space/own) has the files a person uploaded for themselves, such as those sent to the assistant, and shows how much of their room is taken. Files handed in to the institution, such as proof of a claim, are not among them and take no room there.
- A file is opened by its name. The list can be searched by name and put in order by time or by size.
- ${text(m.remove)} frees the room at once and cannot be undone: the file can no longer be opened anywhere, in conversations either. Several can be ticked and deleted together. Deleting a conversation deletes its files as well.
- There is also a limit to how much can be uploaded within a number of days, files that were deleted again included; the page says how much that is.`,
  }),
)

export default plugin
