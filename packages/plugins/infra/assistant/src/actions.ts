import { Schema } from 'effect'
import { AuditAction } from '@qualy/audit-contract/action'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
const m = messageRefs<typeof M>(import.meta.url)

/**
 * What somebody decided about a change the assistant submitted, and what came
 * of it.
 */
export const Decided = AuditAction.define({
  code: 'assistant.operation',
  target: 'assistant.conversation',
  version: 1,
  name: text(m.audit),
  details: Schema.Struct({
    ability: Schema.String,
    /** as in the terms; none when it is the use of the ability that was decided on */
    operation: Schema.NullOr(Schema.String),
    /** its number in the conversation */
    change: Schema.NullOr(Schema.Int),
    object: Schema.NullOr(Schema.Struct({ type: Schema.String, id: Schema.NullOr(Schema.String) })),
    version: Schema.NullOr(Schema.String),
    /** on its card, by what a card before let go on, or on a page */
    by: Schema.Literals(['card', 'grant', 'page']),
    /** what may go on without asking, for a grant given or taken back */
    scope: Schema.NullOr(Schema.Literals(['object', 'operation'])),
    result: Schema.Literals([
      'done',
      'failed',
      'moved',
      'declined',
      'granted',
      'revoked',
      'allowed',
    ]),
  }),
})
