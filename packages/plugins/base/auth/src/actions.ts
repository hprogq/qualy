import { Schema } from 'effect'
import { AuditAction, AuditArea, auditChanges } from '@qualy/audit-contract/action'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

const usersArea = AuditArea.define({ id: 'users', name: text(m.audit_areaUsers), order: 30 })
const userTypesArea = AuditArea.define({
  id: 'user-types',
  name: text(m.audit_areaUserTypes),
  order: 40,
})
const loginsArea = AuditArea.define({ id: 'logins', name: text(m.audit_areaLogins), order: 60 })

// The identity domain's audit actions: pure constants, like ./permissions.
// Of a person the details name ids and fields, never values: what somebody's
// number or mailbox was is not kept beyond the row it was on. Of a kind of
// people and of a door they say what a rule was and is, by name, since nothing
// else remembers a rule once it has changed.

const id = Schema.String

export const UserCreated = AuditAction.define({
  code: 'auth.user.create',
  target: 'auth.user',
  version: 1,
  area: usersArea,
  name: text(m.audit_userCreate),
  details: Schema.Struct({ userTypeId: id, orgNodeId: id }),
})

export const UserUpdated = AuditAction.define({
  code: 'auth.user.update',
  target: 'auth.user',
  version: 2,
  area: usersArea,
  name: text(m.audit_userUpdate),
  subject: text(m.auditSubject_userUpdate),
  fields: {
    displayName: text(m.audit_fieldPersonName),
    userTypeId: text(m.audit_fieldUserType),
    businessNo: text(m.audit_fieldNumber),
    email: text(m.audit_fieldEmail),
  },
  // a number and a mailbox are named and not told
  details: Schema.Struct({ changes: auditChanges }),
})

export const UserMoved = AuditAction.define({
  code: 'auth.user.move',
  target: 'auth.user',
  version: 2,
  area: usersArea,
  name: text(m.audit_userMove),
  subject: text(m.auditSubject_userMove),
  fields: { unit: text(m.audit_fieldUnit) },
  details: Schema.Struct({ fromOrgNodeId: id, toOrgNodeId: id, changes: auditChanges }),
})

/** people were taken out as a file: how many of them */
export const UsersExported = AuditAction.define({
  code: 'auth.user.export',
  version: 1,
  area: usersArea,
  name: text(m.audit_userExport),
  details: Schema.Struct({ rows: Schema.Number }),
})

export const UserEnabled = AuditAction.define({
  code: 'auth.user.enable',
  target: 'auth.user',
  version: 1,
  area: usersArea,
  name: text(m.audit_userEnable),
  subject: text(m.auditSubject_userEnable),
  details: Schema.Struct({}),
})

export const UserDisabled = AuditAction.define({
  code: 'auth.user.disable',
  target: 'auth.user',
  version: 1,
  area: usersArea,
  name: text(m.audit_userDisable),
  subject: text(m.auditSubject_userDisable),
  details: Schema.Struct({}),
})

export const UserDeleted = AuditAction.define({
  code: 'auth.user.delete',
  target: 'auth.user',
  version: 1,
  area: usersArea,
  name: text(m.audit_userDelete),
  // the counts say what fell with the person; the ids say where they stood,
  // which the row itself stops saying if the unit or type is later removed
  details: Schema.Struct({
    userTypeId: Schema.NullOr(id),
    orgNodeId: Schema.NullOr(id),
    revokedGrants: Schema.Number,
    revokedBindings: Schema.Number,
    endedSessions: Schema.Number,
  }),
})

const placementMode = Schema.Literals(['unrestricted', 'allow-list'])

export const UserTypeCreated = AuditAction.define({
  code: 'auth.user-type.create',
  target: 'auth.user-type',
  version: 1,
  area: userTypesArea,
  name: text(m.audit_userTypeCreate),
  details: Schema.Struct({ placementMode }),
})

export const UserTypeUpdated = AuditAction.define({
  code: 'auth.user-type.update',
  target: 'auth.user-type',
  version: 2,
  area: userTypesArea,
  name: text(m.audit_userTypeUpdate),
  fields: {
    name: text(m.audit_fieldName),
    description: text(m.audit_fieldDescription),
  },
  details: Schema.Struct({ changes: auditChanges }),
})

export const UserTypeEnabled = AuditAction.define({
  code: 'auth.user-type.enable',
  target: 'auth.user-type',
  version: 1,
  area: userTypesArea,
  name: text(m.audit_userTypeEnable),
  details: Schema.Struct({}),
})

export const UserTypeDisabled = AuditAction.define({
  code: 'auth.user-type.disable',
  target: 'auth.user-type',
  version: 1,
  area: userTypesArea,
  name: text(m.audit_userTypeDisable),
  details: Schema.Struct({}),
})

export const UserTypePlacementUpdated = AuditAction.define({
  code: 'auth.user-type.placement.update',
  target: 'auth.user-type',
  version: 2,
  area: userTypesArea,
  name: text(m.audit_userTypePlacement),
  fields: {
    everywhere: text(m.audit_everywhere),
    added: text(m.audit_added),
    removed: text(m.audit_removed),
  },
  details: Schema.Struct({ mode: placementMode, changes: auditChanges }),
})

export const UserTypeDeleted = AuditAction.define({
  code: 'auth.user-type.delete',
  target: 'auth.user-type',
  version: 1,
  area: userTypesArea,
  name: text(m.audit_userTypeDelete),
  details: Schema.Struct({}),
})

export const ProviderAudienceUpdated = AuditAction.define({
  code: 'auth.provider.audience.update',
  target: 'auth.provider',
  version: 2,
  area: loginsArea,
  name: text(m.audit_providerAudience),
  fields: {
    everybody: text(m.audit_everybody),
    added: text(m.audit_added),
    removed: text(m.audit_removed),
  },
  // `endedSessions`: the sessions of people it no longer admits, signed out
  // with the change
  details: Schema.Struct({
    mode: placementMode,
    changes: auditChanges,
    endedSessions: Schema.Number,
  }),
})

export const ProviderCreated = AuditAction.define({
  code: 'auth.provider.create',
  target: 'auth.provider',
  version: 1,
  area: loginsArea,
  name: text(m.audit_providerCreate),
  details: Schema.Struct({ type: Schema.String, code: Schema.String }),
})

export const ProviderUpdated = AuditAction.define({
  code: 'auth.provider.update',
  target: 'auth.provider',
  version: 2,
  area: loginsArea,
  name: text(m.audit_providerUpdate),
  fields: { name: text(m.audit_fieldName), settings: text(m.audit_fieldSettings) },
  // its name, or its settings; and of those which ones, by the keys their
  // driver calls them, a cleared secret included, never what they moved to
  details: Schema.Struct({
    fields: Schema.Array(Schema.Literals(['name', 'settings'])),
    keys: Schema.Array(Schema.String),
  }),
})

// The entrance leaves for good: what it ended goes with it, because the
// bindings and sessions it took down leave no trace of their own.
export const ProviderDeleted = AuditAction.define({
  code: 'auth.provider.delete',
  target: 'auth.provider',
  version: 1,
  area: loginsArea,
  name: text(m.audit_providerDelete),
  details: Schema.Struct({
    type: Schema.String,
    code: Schema.String,
    revokedBindings: Schema.Number,
    endedSessions: Schema.Number,
  }),
})

export const ProviderStatusChanged = AuditAction.define({
  code: 'auth.provider.status',
  target: 'auth.provider',
  version: 2,
  area: loginsArea,
  name: text(m.audit_providerStatus),
  fields: { enabled: text(m.audit_enabled), disabled: text(m.audit_disabled) },
  // `endedSessions`: signed out because the entrance went out of service
  details: Schema.Struct({
    status: Schema.Literals(['active', 'disabled']),
    endedSessions: Schema.Number,
    changes: auditChanges,
  }),
})

export const ProvidersReordered = AuditAction.define({
  code: 'auth.provider.reorder',
  target: 'auth.provider',
  version: 2,
  area: loginsArea,
  name: text(m.audit_providerReorder),
  fields: { primary: text(m.audit_primary), secondary: text(m.audit_secondary) },
  // `primary`: the doors listed in full, first in `order`
  details: Schema.Struct({
    order: Schema.Array(id),
    primary: Schema.Array(id),
    changes: auditChanges,
  }),
})

export const ProviderRecommended = AuditAction.define({
  code: 'auth.provider.recommend',
  target: 'auth.provider',
  version: 2,
  area: loginsArea,
  name: text(m.audit_providerRecommend),
  fields: { none: text(m.audit_noRecommendation) },
  details: Schema.Struct({ providerId: Schema.NullOr(id), changes: auditChanges }),
})

// how a door is drawn: one of the page's own icons, an uploaded image, or its
// kind's own; which image is recorded by its attachment, never its bytes
export const ProviderIconChanged = AuditAction.define({
  code: 'auth.provider.icon',
  target: 'auth.provider',
  version: 1,
  area: loginsArea,
  name: text(m.audit_providerIcon),
  details: Schema.Struct({
    icon: Schema.Literals(['builtin', 'upload', 'svg', 'clear', 'default']),
    key: Schema.optional(Schema.String),
    surface: Schema.optional(Schema.Literals(['light', 'dark'])),
    attachmentId: Schema.optional(id),
    /** an SVG's digest, never the drawing */
    version: Schema.optional(Schema.String),
  }),
})

// A way in, written for a person or withdrawn from them. The door and the
// binding are in the details and nothing the person proves themselves with
// is: who could come in as whom is what an investigation asks.
export const BindingWritten = AuditAction.define({
  code: 'auth.binding.write',
  target: 'auth.user',
  version: 1,
  area: usersArea,
  name: text(m.audit_bindingWrite),
  subject: text(m.auditSubject_bindingWrite),
  details: Schema.Struct({
    providerId: id,
    bindingId: id,
    /** a first binding, or the replacement of the one that stood */
    replaced: Schema.Boolean,
    /** set for one sign-in, at which the person puts their own in its place */
    temporary: Schema.optional(Schema.Boolean),
    endedSessions: Schema.Number,
  }),
})

export const BindingRevoked = AuditAction.define({
  code: 'auth.binding.revoke',
  target: 'auth.user',
  version: 1,
  area: usersArea,
  name: text(m.audit_bindingRevoke),
  subject: text(m.auditSubject_bindingRevoke),
  details: Schema.Struct({ providerId: id, bindingId: id, endedSessions: Schema.Number }),
})

// Sessions the person ended themselves, on devices other than the one they
// were using: one, or all of them at once. Signing out of the session in
// hand is not recorded - it is the everyday way out, not a security act.
export const SessionsEnded = AuditAction.define({
  code: 'auth.session.revoke',
  target: 'auth.user',
  version: 1,
  area: usersArea,
  name: text(m.audit_sessionRevoke),
  subject: text(m.auditSubject_sessionRevoke),
  details: Schema.Struct({ scope: Schema.Literals(['one', 'others']), ended: Schema.Number }),
})

// Somebody else's sessions, ended by whoever administers their account: one,
// or every one of them. What they ended is said to the person in their own
// account changes; the administrator's own session is never among them.
export const UserSessionsEnded = AuditAction.define({
  code: 'auth.user.session.revoke',
  target: 'auth.user',
  version: 1,
  area: usersArea,
  name: text(m.audit_userSessionRevoke),
  subject: text(m.auditSubject_userSessionRevoke),
  details: Schema.Struct({ scope: Schema.Literals(['one', 'all']), ended: Schema.Number }),
})

export const userActions = [
  SessionsEnded,
  UserSessionsEnded,
  BindingWritten,
  BindingRevoked,
  UserCreated,
  UserUpdated,
  UserMoved,
  UserEnabled,
  UserDisabled,
  UserDeleted,
  UsersExported,
  UserTypeCreated,
  UserTypeUpdated,
  UserTypeEnabled,
  UserTypeDisabled,
  UserTypePlacementUpdated,
  UserTypeDeleted,
  ProviderAudienceUpdated,
  ProviderCreated,
  ProviderUpdated,
  ProviderDeleted,
  ProviderStatusChanged,
  ProvidersReordered,
  ProviderRecommended,
  ProviderIconChanged,
] as const
