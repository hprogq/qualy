import { Schema } from 'effect'
import { AuditAction } from '@qualy/audit-contract/action'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

// What the tenant switch records in the trail. Details name the generation
// and the confirmation an event produced or ended, never the notice or the
// contact details: those are the confirmation's to keep.

const switchDetails = Schema.Struct({
  generation: Schema.Number,
  confirmationId: Schema.NullOr(Schema.String),
  termsVersion: Schema.NullOr(Schema.String),
})

export const TenantEnabled = AuditAction.define({
  code: 'llm.tenant.enable',
  target: 'llm.tenant',
  version: 1,
  name: text(m.audit_tenantEnable),
  details: switchDetails,
})

export const TenantReconfirmed = AuditAction.define({
  code: 'llm.tenant.reconfirm',
  target: 'llm.tenant',
  version: 1,
  name: text(m.audit_tenantReconfirm),
  details: switchDetails,
})

export const TenantDetailsUpdated = AuditAction.define({
  code: 'llm.tenant.details-update',
  target: 'llm.tenant',
  version: 1,
  name: text(m.audit_tenantDetailsUpdate),
  details: switchDetails,
})

export const TenantDisabled = AuditAction.define({
  code: 'llm.tenant.disable',
  target: 'llm.tenant',
  version: 1,
  name: text(m.audit_tenantDisable),
  details: switchDetails,
})

export const FeatureChanged = AuditAction.define({
  code: 'llm.feature.change',
  target: 'llm.feature',
  version: 1,
  name: text(m.audit_feature),
  details: Schema.Struct({
    feature: Schema.String,
    action: Schema.Literals(['enable', 'disable', 'confirm', 'reconfirm']),
    before: Schema.String,
    after: Schema.String,
    added: Schema.Array(Schema.String),
    removed: Schema.Array(Schema.String),
  }),
})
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
export const llmActions = [
  AdministrationChanged,
  FeatureChanged,
  TenantEnabled,
  TenantReconfirmed,
  TenantDetailsUpdated,
  TenantDisabled,
] as const
