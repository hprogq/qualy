import { Schema } from 'effect'

// Every failure this plugin's endpoints declare, with nothing behind them.
//
// Its own module because api.ts names these classes and api.ts is what the
// browser imports: leaving them beside the services that raise them dragged
// the database driver into the bundle. A failure is a declaration; raising one
// needs a connection, and only one of those belongs in a browser.

export class RoleNotFound extends Schema.TaggedError<RoleNotFound>()(
  'ROLE_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'RoleNotFound' },
) {}

export class GrantNotFound extends Schema.TaggedError<GrantNotFound>()(
  'GRANT_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'GrantNotFound' },
) {}

export class GrantUserNotFound extends Schema.TaggedError<GrantUserNotFound>()(
  'GRANT_USER_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'GrantUserNotFound' },
) {}

export class GrantNodeNotFound extends Schema.TaggedError<GrantNodeNotFound>()(
  'GRANT_NODE_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'GrantNodeNotFound' },
) {}

/**
 * The same person already holds this role here.
 *
 * Reached through the unique indexes rather than a pre-read: nothing in the
 * write checks for it, and a pre-read would race the insert anyway.
 */
export class GrantExists extends Schema.TaggedError<GrantExists>()(
  'GRANT_EXISTS',
  {},
  { httpApiStatus: 409, identifier: 'GrantExists' },
) {}

/**
 * Some of the people a role was to be given to cannot hold it there, each with
 * why. Nobody was given it: whoever asked decides whether to leave them out.
 */
export class GrantsRefused extends Schema.TaggedError<GrantsRefused>()(
  'GRANTS_REFUSED',
  {
    refusals: Schema.Array(
      Schema.Struct({
        userId: Schema.String,
        displayName: Schema.String,
        refusal: Schema.Literals([
          'user-type',
          'org-type',
          'person-disabled',
          'self-escalation',
          'authority',
          'closed',
          'unavailable',
        ]),
      }),
    ),
  },
  { httpApiStatus: 409, identifier: 'GrantsRefused' },
) {}

/**
 * A term a grant cannot be given. `past`: it would be over already. `own`:
 * nobody gives themselves a longer one, whatever they may give to others.
 */
export class GrantTermInvalid extends Schema.TaggedError<GrantTermInvalid>()(
  'GRANT_TERM_INVALID',
  { reason: Schema.Literals(['past', 'own']) },
  { httpApiStatus: 422, identifier: 'GrantTermInvalid' },
) {}

/**
 * A grant confined to one object is not withdrawn here.
 *
 * It was made through the act of whoever owns that object - staffing a
 * round, say - and that owner keeps its own record pointing at the grant and
 * its own way of taking it back. Revoking the row underneath would leave the
 * owner's record describing an authority that no longer exists, so the
 * general endpoint refuses and names the kind of object to go to.
 */
export class GrantResourceBound extends Schema.TaggedError<GrantResourceBound>()(
  'GRANT_RESOURCE_BOUND',
  { namespace: Schema.String, type: Schema.String },
  { httpApiStatus: 409, identifier: 'GrantResourceBound' },
) {}

/**
 * Granting or revoking the administrator role is reserved for its holders.
 *
 * Its own code rather than a plain denial: the client has a sentence for this
 * case, and collapsing it into ACCESS_DENIED made that sentence unreachable.
 */
export class TenantAdminRequired extends Schema.TaggedError<TenantAdminRequired>()(
  'TENANT_ADMIN_REQUIRED',
  {},
  { httpApiStatus: 403, identifier: 'TenantAdminRequired' },
) {}

/** the reason is a closed set, so a client can explain the refusal precisely */
export class GrantNotEligible extends Schema.TaggedError<GrantNotEligible>()(
  'GRANT_NOT_ELIGIBLE',
  {
    reason: Schema.Literals([
      'role-unassignable',
      'user-disabled',
      'user-type',
      'org-type',
      'tenant-role-anchored',
      'org-role-unanchored',
    ]),
  },
  { httpApiStatus: 409, identifier: 'GrantNotEligible' },
) {}

export class RoleIsSystem extends Schema.TaggedError<RoleIsSystem>()(
  'ROLE_IS_SYSTEM',
  {},
  { httpApiStatus: 409, identifier: 'RoleIsSystem' },
) {}

/**
 * The role has been granted to somebody at some point, withdrawn or not.
 *
 * Such a role is only ever disabled: its grants are history, and a history
 * that can lose the name of the office it records is not one (ruled
 * 2026-09-25). Only a role nobody was ever granted may be deleted.
 */
export class RoleHasGrantHistory extends Schema.TaggedError<RoleHasGrantHistory>()(
  'ROLE_HAS_GRANT_HISTORY',
  {},
  { httpApiStatus: 409, identifier: 'RoleHasGrantHistory' },
) {}

export class RoleVersionConflict extends Schema.TaggedError<RoleVersionConflict>()(
  'ROLE_VERSION_CONFLICT',
  { currentVersion: Schema.Number },
  { httpApiStatus: 409, identifier: 'RoleVersionConflict' },
) {}

export class RoleNotDraft extends Schema.TaggedError<RoleNotDraft>()(
  'ROLE_NOT_DRAFT',
  {},
  { httpApiStatus: 409, identifier: 'RoleNotDraft' },
) {}

export class RoleConflict extends Schema.TaggedError<RoleConflict>()(
  'ROLE_CONFLICT',
  {},
  { httpApiStatus: 409, identifier: 'RoleConflict' },
) {}

export class PermissionNotFound extends Schema.TaggedError<PermissionNotFound>()(
  'PERMISSION_NOT_FOUND',
  { permissions: Schema.Array(Schema.String) },
  { httpApiStatus: 404, identifier: 'PermissionNotFound' },
) {}

/**
 * A capability whose calling convention does not match the role's kind.
 *
 * An org capability inside a tenant role would apply at every node without any
 * grant having said so, and reaching every node belongs to the canonical
 * administrator alone.
 */
export class RoleTargetMismatch extends Schema.TaggedError<RoleTargetMismatch>()(
  'ROLE_TARGET_MISMATCH',
  { permissions: Schema.Array(Schema.String) },
  { httpApiStatus: 422, identifier: 'RoleTargetMismatch' },
) {}

export class RoleNeedsEligibility extends Schema.TaggedError<RoleNeedsEligibility>()(
  'ROLE_NEEDS_ELIGIBILITY',
  {},
  { httpApiStatus: 422, identifier: 'RoleNeedsEligibility' },
) {}

/**
 * The anchor policy and the role's kind disagree: a tenant role was sent
 * one, or an org role was sent none. The policy exists exactly when the
 * kind gives it something to say, and repairing the payload silently would
 * turn a full replacement into a partial one.
 */
export class RoleAnchorMismatch extends Schema.TaggedError<RoleAnchorMismatch>()(
  'ROLE_ANCHOR_MISMATCH',
  { roleKind: Schema.Literals(['tenant', 'org']) },
  { httpApiStatus: 422, identifier: 'RoleAnchorMismatch' },
) {}

export class RoleUserTypeNotFound extends Schema.TaggedError<RoleUserTypeNotFound>()(
  'ROLE_USER_TYPE_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'RoleUserTypeNotFound' },
) {}

export class RoleOrgTypeNotFound extends Schema.TaggedError<RoleOrgTypeNotFound>()(
  'ROLE_ORG_TYPE_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'RoleOrgTypeNotFound' },
) {}

/** grants the eligibility sets, as requested, would leave nobody qualified for */
export class GrantStranded extends Schema.TaggedError<GrantStranded>()(
  'GRANT_STRANDED',
  { grantCount: Schema.Number },
  { httpApiStatus: 409, identifier: 'GrantStranded' },
) {}

/**
 * The actor holds no role whose appointment rules name this one.
 *
 * Deliberately not the escalation refusal: that one measures how much
 * authority the role carries against the actor's own, and this one asks
 * whether the office is theirs to appoint at all. Holding every permission a
 * college administrator has does not make somebody the person who appoints
 * college administrators.
 */
export class GrantRuleRefused extends Schema.TaggedError<GrantRuleRefused>()(
  'GRANT_RULE_REFUSED',
  {},
  { httpApiStatus: 403, identifier: 'GrantRuleRefused' },
) {}

export class RoleEscalationRefused extends Schema.TaggedError<RoleEscalationRefused>()(
  'ROLE_ESCALATION_REFUSED',
  { permissions: Schema.Array(Schema.String) },
  { httpApiStatus: 403, identifier: 'RoleEscalationRefused' },
) {}

/**
 * A self-grant that would grow its own holder (§CLAUDE 访问模型, re-ruled
 * 2026-08-20): giving yourself a role is allowed exactly while it adds no
 * authority you do not already hold. Third-party grants never raise this -
 * the appointment graph is their whole answer.
 */
export class GrantEscalationRefused extends Schema.TaggedError<GrantEscalationRefused>()(
  'GRANT_ESCALATION_REFUSED',
  { permissions: Schema.Array(Schema.String) },
  { httpApiStatus: 403, identifier: 'GrantEscalationRefused' },
) {}

/**
 * An appointment edge that cannot hold. `self` and `cycle` keep the graph a
 * DAG; `kind` keeps offices appointing offices of their own kind - an org
 * office held somewhere can never execute a tenant-wide appointment;
 * `granter-capability` refuses the latent edge: an office that cannot
 * administer grants anywhere must not claim to appoint anybody, waiting for
 * some other role of the holder's to make it true.
 */
export class RoleAppointmentInvalid extends Schema.TaggedError<RoleAppointmentInvalid>()(
  'ROLE_APPOINTMENT_INVALID',
  { reason: Schema.Literals(['self', 'cycle', 'kind', 'granter-capability']) },
  { httpApiStatus: 422, identifier: 'RoleAppointmentInvalid' },
) {}

/** an org capability asked about without saying where */
export class AccessTargetRequired extends Schema.TaggedError<AccessTargetRequired>()(
  'ACCESS_TARGET_REQUIRED',
  {},
  { httpApiStatus: 400, identifier: 'AccessTargetRequired' },
) {}

/** what a role still needs before it can be activated */
export class RoleIncomplete extends Schema.TaggedError<RoleIncomplete>()(
  'ROLE_INCOMPLETE',
  { missing: Schema.Array(Schema.Literals(['permissions', 'user-types', 'org-types'])) },
  { httpApiStatus: 422, identifier: 'RoleIncomplete' },
) {}
