import { Schema } from 'effect'
import { AuditAction } from '@qualy/audit-contract/action'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

// What a change to the assistant's settings records in the trail. The details
// name the terms by their keys, never the notice or the contact details:
// those are kept with the change itself.

export const AdministrationChanged = AuditAction.define({
  code: 'llm.settings.change',
  target: 'llm.feature',
  version: 1,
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
export const llmActions = [AdministrationChanged] as const
