import { Schema } from 'effect'
import { AuditAction } from '@qualy/audit-contract/action'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
const m = messageRefs<typeof M>(import.meta.url)
export const Operation = AuditAction.define({
  code: 'assistant.operation',
  target: 'assistant.conversation',
  version: 1,
  name: text(m.audit),
  details: Schema.Struct({
    tool: Schema.String,
    objectId: Schema.NullOr(Schema.String),
    version: Schema.NullOr(Schema.String),
    result: Schema.String,
  }),
})
