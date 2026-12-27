import { Schema } from 'effect'
import { AuditAction, AuditArea } from '@qualy/audit-contract/action'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

const trailArea = AuditArea.define({ id: 'trail', name: text(m.audit_areaTrail), order: 200 })

/** the trail was taken out as a file: how much of it, and of which days */
export const TrailExported = AuditAction.define({
  code: 'audit.trail.export',
  version: 1,
  area: trailArea,
  name: text(m.audit_trailExport),
  details: Schema.Struct({
    ledger: Schema.Literals(['acts', 'sign-ins']),
    rows: Schema.Number,
    from: Schema.String,
    until: Schema.String,
  }),
})

export const auditActions = [TrailExported] as const
