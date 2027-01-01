import { Schema } from 'effect'
import { AuditAction, AuditArea } from '@qualy/audit-contract/action'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

const aiArea = AuditArea.define({ id: 'ai', name: text(m.audit_areaAi), order: 120 })

// What a change to the assistant's settings records in the trail. The details
// name the terms by their keys, never the notice or the contact details:
// those are kept with the change itself.

export const AdministrationChanged = AuditAction.define({
  code: 'llm.settings.change',
  target: 'llm.feature',
  version: 1,
  area: aiArea,
  name: text(m.audit_feature),
  details: Schema.Struct({
    action: Schema.String,
    feature: Schema.String,
    before: Schema.String,
    after: Schema.String,
    added: Schema.Array(Schema.String),
    removed: Schema.Array(Schema.String),
  }),
})
/** what one person used begins anew; what the institution used does not */
export const AllowanceReset = AuditAction.define({
  code: 'llm.allowance.reset',
  target: 'auth.user',
  version: 1,
  area: aiArea,
  name: text(m.audit_reset),
  details: Schema.Struct({
    /** how much of it was gone by then, of a hundred */
    used: Schema.Int,
  }),
})
/** somebody is held by a limit of their own again, or no longer */
export const AllowanceLimited = AuditAction.define({
  code: 'llm.allowance.limit',
  target: 'auth.user',
  version: 1,
  area: aiArea,
  name: text(m.audit_limit),
  details: Schema.Struct({ limited: Schema.Boolean }),
})
export const llmActions = [AdministrationChanged, AllowanceReset, AllowanceLimited] as const
