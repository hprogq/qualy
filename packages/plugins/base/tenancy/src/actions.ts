import { Schema } from 'effect'
import { AuditAction, AuditArea, auditChanges, PERSON_TARGET } from '@qualy/audit-contract/action'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

const m = messageRefs<typeof M>(import.meta.url)

const area = AuditArea.define({ id: 'institution', name: text(m.audit_area), order: 5 })

// What was done to an institution from outside it, as its own administrators
// read it. A limit is said to have been raised or lowered and no more: what
// an institution is given is between it and whoever runs the deployment, and
// the trail is read by many.

const fields = {
  name: text(m.field_name),
  slug: text(m.field_slug),
  expires: text(m.field_expires),
  listed: text(m.field_listed),
  limit: text(m.field_limit),
  use: text(m.field_use),
  email: text(m.field_email),
}

const plain = (code: string, name: ReturnType<typeof text>) =>
  AuditAction.define({ code, version: 1, area, name, details: Schema.Struct({}) })

const changed = (code: string, name: ReturnType<typeof text>, target?: string) =>
  AuditAction.define({
    code,
    version: 1,
    area,
    name,
    fields,
    ...(target === undefined ? {} : { target }),
    details: Schema.Struct({ changes: auditChanges }),
  })

export const InstitutionCreated = plain('tenancy.create', text(m.audit_create))
export const InstitutionEnabled = plain('tenancy.enable', text(m.audit_enable))
export const InstitutionDisabled = plain('tenancy.disable', text(m.audit_disable))
export const InstitutionChanged = changed('tenancy.change', text(m.audit_change))
export const UsageCountedAnew = changed('tenancy.reset', text(m.audit_reset))
export const AdministratorMoved = changed(
  'tenancy.administrator.move',
  text(m.audit_move),
  PERSON_TARGET,
)
export const PasswordLinkIssued = AuditAction.define({
  code: 'tenancy.administrator.link',
  target: PERSON_TARGET,
  version: 1,
  area,
  name: text(m.audit_link),
  details: Schema.Struct({}),
})

export const tenancyActions = [
  InstitutionCreated,
  InstitutionEnabled,
  InstitutionDisabled,
  InstitutionChanged,
  UsageCountedAnew,
  AdministratorMoved,
  PasswordLinkIssued,
]
