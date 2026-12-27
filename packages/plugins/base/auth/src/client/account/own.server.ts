import type { answersOf } from '@qualy/web-rsc/queries'
import { readApiExit } from '@qualy/web-rsc/request'
import { queryKeyOf } from '@qualy/web-runtime/query-key'
import { authApi } from '../api.ts'

// Who the reader is and how they come in, read ahead for whatever of their
// account says something of either (docs/adr/0012-rsc-data-mode.md): the head
// of the sections and the page beside it, each once for a whole document.

type Read = Parameters<typeof answersOf>[0][number]

export const selfRead = (): Read => {
  const key = queryKeyOf('self', 'getSelf', undefined)
  return { key, exit: readApiExit(authApi, (client) => client.self.getSelf(), { key }) }
}

export const waysRead = (): Read => {
  const key = queryKeyOf('self', 'listSelfEntrances', undefined)
  return { key, exit: readApiExit(authApi, (client) => client.self.listSelfEntrances(), { key }) }
}
