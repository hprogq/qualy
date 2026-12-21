import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
const m = messageRefs<typeof M>(import.meta.url)
export const USE = 'assistant.use'
export const permissions = [
  { code: USE, name: text(m.use), groupKey: 'assistant', group: text(m.name), target: 'tenant' },
] as const
