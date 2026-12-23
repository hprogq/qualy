import { Schema } from 'effect'
import { AuditAction } from '@qualy/audit-contract/action'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

// Somebody took a question the old generation pipeline had proposed. Nothing
// records it any more; it is declared so that what was recorded still reads
// with a name.

export const CandidateAdopted = AuditAction.define({
  code: 'assist.item-candidate.adopt',
  target: 'assist.item-candidate',
  version: 1,
  name: text(m.audit_candidateAdopt),
  details: Schema.Struct({
    itemId: Schema.String,
    itemRevisionId: Schema.optional(Schema.NullOr(Schema.String)),
    revision: Schema.Number,
    baseRevision: Schema.optional(Schema.NullOr(Schema.Number)),
    runId: Schema.String,
  }),
})

export const assistActions = [CandidateAdopted] as const
