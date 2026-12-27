import { Schema } from 'effect'
import { AuditAction, AuditArea, auditChanges } from '@qualy/audit-contract/action'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

const rolesArea = AuditArea.define({ id: 'roles', name: text(m.audit_areaRoles), order: 50 })

// The access domain's audit actions. Codes live under iam like its urls and
// permissions: rbac is how authorization is implemented, and a reader of the
// trail should meet the product domain, not the mechanism. Permission CODES
// appear in details - they are the catalog's public names - but never any
// secret or credential-shaped value.

const id = Schema.String

export const RoleCreated = AuditAction.define({
  code: 'iam.role.create',
  target: 'iam.role',
  version: 1,
  area: rolesArea,
  name: text(m.audit_roleCreate),
  details: Schema.Struct({ kind: Schema.Literals(['tenant', 'org']) }),
})

export const RoleUpdated = AuditAction.define({
  code: 'iam.role.update',
  target: 'iam.role',
  version: 2,
  area: rolesArea,
  name: text(m.audit_roleUpdate),
  fields: {
    name: text(m.audit_fieldName),
    description: text(m.audit_fieldDescription),
    opened: text(m.audit_opened),
    closed: text(m.audit_closed),
  },
  details: Schema.Struct({ changes: auditChanges }),
})

export const RoleEnabled = AuditAction.define({
  code: 'iam.role.enable',
  target: 'iam.role',
  version: 1,
  area: rolesArea,
  name: text(m.audit_roleEnable),
  details: Schema.Struct({}),
})

export const RoleDisabled = AuditAction.define({
  code: 'iam.role.disable',
  target: 'iam.role',
  version: 1,
  area: rolesArea,
  name: text(m.audit_roleDisable),
  details: Schema.Struct({}),
})

// changing an active role's permissions is changing the office itself: it
// takes effect for every holder at once, which is exactly why the diff is
// worth keeping
export const RolePermissionsUpdated = AuditAction.define({
  code: 'iam.role.permissions.update',
  target: 'iam.role',
  version: 2,
  area: rolesArea,
  name: text(m.audit_rolePermissions),
  fields: { added: text(m.audit_added), removed: text(m.audit_removed) },
  // the codes for whoever works with them, the names for whoever reads
  details: Schema.Struct({
    added: Schema.Array(Schema.String),
    removed: Schema.Array(Schema.String),
    changes: auditChanges,
  }),
})

export const RoleEligibilityUpdated = AuditAction.define({
  code: 'iam.role.eligibility.update',
  target: 'iam.role',
  version: 2,
  area: rolesArea,
  name: text(m.audit_roleEligibility),
  fields: {
    everybody: text(m.audit_everybody),
    everywhere: text(m.audit_everywhere),
    userTypeAdded: text(m.audit_userTypeAdded),
    userTypeRemoved: text(m.audit_userTypeRemoved),
    orgTypeAdded: text(m.audit_orgTypeAdded),
    orgTypeRemoved: text(m.audit_orgTypeRemoved),
  },
  details: Schema.Struct({
    holderMode: Schema.Literals(['unrestricted', 'allow-list']),
    anchorMode: Schema.NullOr(Schema.Literals(['unrestricted', 'allow-list'])),
    changes: auditChanges,
  }),
})

export const RoleAppointmentUpdated = AuditAction.define({
  code: 'iam.role.appointment.update',
  target: 'iam.role',
  version: 2,
  area: rolesArea,
  name: text(m.audit_roleAppointment),
  fields: { added: text(m.audit_added), removed: text(m.audit_removed) },
  details: Schema.Struct({ targetRoleIds: Schema.Array(id), changes: auditChanges }),
})

export const RoleDeleted = AuditAction.define({
  code: 'iam.role.delete',
  target: 'iam.role',
  version: 1,
  area: rolesArea,
  name: text(m.audit_roleDelete),
  details: Schema.Struct({}),
})

export const GrantCreated = AuditAction.define({
  code: 'iam.role-grant.create',
  target: 'iam.role-grant',
  version: 2,
  area: rolesArea,
  name: text(m.audit_grantCreate),
  fields: { at: text(m.audit_at), until: text(m.audit_until) },
  details: Schema.Struct({
    // where it is held and until when, for whoever reads the trail
    changes: auditChanges,
    userId: id,
    roleId: id,
    scope: Schema.Literals(['tenant', 'org-node']),
    orgNodeId: Schema.NullOr(id),
    coverage: Schema.NullOr(Schema.Literals(['self', 'subtree'])),
    resource: Schema.NullOr(
      Schema.Struct({ namespace: Schema.String, type: Schema.String, id: Schema.String }),
    ),
  }),
})

export const GrantTermChanged = AuditAction.define({
  code: 'iam.role-grant.term',
  target: 'iam.role-grant',
  version: 1,
  area: rolesArea,
  name: text(m.audit_grantTerm),
  fields: { until: text(m.audit_until), unlimited: text(m.audit_unlimited) },
  details: Schema.Struct({ userId: id, roleId: id, changes: auditChanges }),
})

export const GrantRevoked = AuditAction.define({
  code: 'iam.role-grant.revoke',
  target: 'iam.role-grant',
  version: 1,
  area: rolesArea,
  name: text(m.audit_grantRevoke),
  details: Schema.Struct({ userId: id, roleId: id }),
})

export const accessActions = [
  RoleCreated,
  RoleUpdated,
  RoleEnabled,
  RoleDisabled,
  RolePermissionsUpdated,
  RoleEligibilityUpdated,
  RoleAppointmentUpdated,
  RoleDeleted,
  GrantCreated,
  GrantTermChanged,
  GrantRevoked,
] as const
