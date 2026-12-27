import { Schema } from 'effect'
import { AuditAction, AuditArea } from '@qualy/audit-contract/action'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

const publicationsArea = AuditArea.define({
  id: 'publications',
  name: text(m.audit_areaPublications),
  order: 90,
})

// Everything decided about a publication is kept with it. What leaves no
// other trace is a draft being thrown away, since its record goes with it,
// and a copy of the results leaving the system.

export const PublicationDeleted = AuditAction.define({
  code: 'assessment.publication.delete',
  target: 'assessment.publication',
  version: 1,
  area: publicationsArea,
  name: text(m.audit_delete),
  details: Schema.Struct({ batchId: Schema.String, name: Schema.String, asOf: Schema.String }),
})

export const PublicationExported = AuditAction.define({
  code: 'assessment.publication.export',
  target: 'assessment.publication',
  version: 1,
  area: publicationsArea,
  name: text(m.audit_export),
  details: Schema.Struct({
    batchId: Schema.String,
    /** how many people are in it, and what is said of each beside their total */
    people: Schema.Number,
    items: Schema.Boolean,
    claims: Schema.Boolean,
    seen: Schema.Boolean,
  }),
})

export const publicationActions = [PublicationDeleted, PublicationExported] as const
