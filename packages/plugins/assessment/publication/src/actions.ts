import { Schema } from 'effect'
import { AuditAction } from '@qualy/audit-contract/action'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

// Everything decided about a publication is kept with it. What leaves no
// other trace is a draft being thrown away, since its record goes with it.

export const PublicationDeleted = AuditAction.define({
  code: 'assessment.publication.delete',
  target: 'assessment.publication',
  version: 1,
  name: text(m.audit_delete),
  details: Schema.Struct({ batchId: Schema.String, name: Schema.String, asOf: Schema.String }),
})

export const publicationActions = [PublicationDeleted] as const
