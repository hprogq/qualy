import {
  RoleAppointmentInvalid,
  AccessTargetRequired,
  GrantEscalationRefused,
  GrantExists,
  GrantNodeNotFound,
  GrantNotEligible,
  GrantNotFound,
  GrantResourceBound,
  GrantRuleRefused,
  GrantsRefused,
  GrantStranded,
  GrantTermInvalid,
  GrantUserNotFound,
  PermissionNotFound,
  RoleConflict,
  RoleEscalationRefused,
  RoleHasGrantHistory,
  RoleIncomplete,
  RoleIsSystem,
  RoleAnchorMismatch,
  RoleNeedsEligibility,
  RoleNotDraft,
  RoleNotFound,
  RoleOrgTypeNotFound,
  RoleTargetMismatch,
  RoleUserTypeNotFound,
  RoleVersionConflict,
  TenantAdminRequired,
} from './server/errors.ts'
import { Schema } from 'effect'
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api'
import {
  BadRequest,
  boundedText,
  changed,
  expectedVersion,
  kebabCode,
  pageQuery,
  trimmedName,
  uuidInput,
} from '@qualy/api-kit/schema'
import { AccessDenied, LastAdministrator } from '@qualy/rbac-contract/effect'
import { Authenticated } from '@qualy/auth-contract/session'

// The access api, as definitions only. Paths are frozen.
//
// A grant is created and removed rather than edited: it names a role, a
// person and where it applies, and changing any of those is a different grant.

const roleKind = Schema.Literals(['tenant', 'org'])
const permissionTarget = Schema.Literals(['tenant', 'org-node'])
const coverage = Schema.Literals(['self', 'subtree'])

/** what a role is and what it currently carries, as a role screen needs it */
/**
 * Who may hold a role, and where an org role's duty applies.
 *
 * The mode is stated rather than inferred from an empty list, exactly as user
 * type placement states it: reading "no rows" as "anyone, anywhere" makes
 * unchecking the last box widen the rule instead of narrowing it, and skips
 * the check that would have refused to strand the grants already made. The
 * anchor policy is null on a tenant role - it anchors to nothing, and a mode
 * with an empty list would be a rule about a dimension the role does not have.
 */
const holderPolicyView = Schema.Union([
  Schema.Struct({ mode: Schema.Literal('unrestricted') }),
  Schema.Struct({
    mode: Schema.Literal('allow-list'),
    userTypeIds: Schema.Array(Schema.String),
  }),
])

const anchorPolicyView = Schema.Union([
  Schema.Struct({ mode: Schema.Literal('unrestricted') }),
  Schema.Struct({ mode: Schema.Literal('allow-list'), orgTypeIds: Schema.Array(Schema.String) }),
])

/** the same two, as a writer must state them: an allow-list has to list something */
const holderPolicyWrite = Schema.Union([
  Schema.Struct({ mode: Schema.Literal('unrestricted') }),
  Schema.Struct({
    mode: Schema.Literal('allow-list'),
    userTypeIds: Schema.Array(uuidInput).check(Schema.isMaxLength(50)),
  }),
])

const anchorPolicyWrite = Schema.Union([
  Schema.Struct({ mode: Schema.Literal('unrestricted') }),
  Schema.Struct({
    mode: Schema.Literal('allow-list'),
    orgTypeIds: Schema.Array(uuidInput).check(Schema.isMaxLength(50)),
  }),
])

const roleShape = Schema.Struct({
  id: Schema.String,
  code: Schema.String,
  name: Schema.String,
  description: Schema.NullOr(Schema.String),
  kind: roleKind,
  status: Schema.Literals(['draft', 'active', 'disabled']),
  // an all-active role carries whatever the assembly serves, so listing its
  // codes would describe this deployment rather than the role
  holdsEveryPermission: Schema.Boolean,
  systemKey: Schema.NullOr(Schema.String),
  assignable: Schema.Boolean,
  version: Schema.Number,
  grantCount: Schema.Number,
  // whether anybody was ever granted the role, withdrawn or not: such a
  // role can only be disabled, never deleted
  everGranted: Schema.Boolean,
  permissions: Schema.Array(Schema.String),
  unavailablePermissions: Schema.Array(Schema.String),
  holderPolicy: holderPolicyView,
  anchorPolicy: Schema.NullOr(anchorPolicyView),
})

/** how many people hold a role, of one kind of person or at one kind of unit */
const peopleOfKind = Schema.Array(Schema.Struct({ id: Schema.String, people: Schema.Number }))

const roleWithPeople = Schema.Struct({
  ...roleShape.fields,
  /** the roles its holders may appoint people to */
  appoints: Schema.Array(Schema.String),
  people: Schema.Number,
  /** whether the caller may give it to somebody somewhere */
  grantable: Schema.Boolean,
  byUserType: peopleOfKind,
  byOrgType: peopleOfKind,
})

const rulePairs = <Pair extends Schema.Struct.Fields>(pair: Pair) => {
  const pairs = Schema.Array(Schema.Struct({ roleId: uuidInput, ...pair })).check(
    Schema.isMaxLength(1000),
  )
  return { allow: pairs, forbid: pairs }
}
const switchedRoles = Schema.Array(Schema.Struct({ roleId: uuidInput, on: Schema.Boolean })).check(
  Schema.isMaxLength(200),
)

/** where authority applies, resolved for display */
const grantTargetShape = Schema.Union([
  Schema.Struct({ kind: Schema.Literal('tenant') }),
  Schema.Struct({
    kind: Schema.Literal('org-node'),
    orgNodeId: Schema.String,
    orgNodeName: Schema.String,
    coverage,
  }),
])

const grantShape = Schema.Struct({
  id: Schema.String,
  userId: Schema.String,
  userDisplayName: Schema.String,
  userBusinessNo: Schema.NullOr(Schema.String),
  grantedAt: Schema.String,
  roleId: Schema.String,
  roleCode: Schema.String,
  roleName: Schema.String,
  roleKind,
  /** a grant of a role that is not active confers nothing until it is again */
  roleStatus: Schema.Literals(['draft', 'active', 'disabled']),
  target: grantTargetShape,
  // whether this caller may revoke this particular grant
  manageable: Schema.Boolean,
  /**
   * Whether this authority is confined to one object.
   *
   * A confined grant confers nothing outside the thing it names, and every
   * general authorization question filters it out. Said on the wire because
   * a screen that lists it beside organizational authority, with the same
   * revoke press, is showing authority that is not what it looks like.
   */
  scoped: Schema.Boolean,
  /**
   * The object a confined grant is confined to, as authorization knows it.
   *
   * A kind and an id, never a name: what an `assessment/batch` is called and
   * where it is administered is the assessment plugin's to say, and the
   * screen that lists grants asks it through a presenter it registers.
   */
  resource: Schema.NullOr(
    Schema.Struct({ namespace: Schema.String, type: Schema.String, id: Schema.String }),
  ),
  /** the window the grant holds in; null at either end means unbounded there */
  validFrom: Schema.NullOr(Schema.String),
  validUntil: Schema.NullOr(Schema.String),
})

/** why someone holds a capability */
const permissionSourceShape = Schema.Struct({
  roleId: Schema.String,
  roleCode: Schema.String,
  grantId: Schema.String,
  target: grantTargetShape,
})

const typeOptionShape = Schema.Struct({
  id: Schema.String,
  code: Schema.String,
  name: Schema.String,
})

/** tenant-wide authority has nowhere to anchor; org authority needs one */
const grantTarget = Schema.Union([
  Schema.Struct({ kind: Schema.Literal('tenant') }),
  Schema.Struct({
    kind: Schema.Literal('org-node'),
    orgNodeId: uuidInput,
    coverage: Schema.Literals(['self', 'subtree']),
  }),
])

/** until when a role is held: the instant it ends, or null for no end */
const until = Schema.NullOr(
  Schema.String.check(
    Schema.makeFilter<string>((value) => !Number.isNaN(Date.parse(value)) || 'must be an instant'),
  ),
)
const grantIdsInput = Schema.Array(uuidInput).check(Schema.isMinLength(1), Schema.isMaxLength(500))

export const accessApiGroup = HttpApiGroup.make('access')
  .add(
    // the ACTIVE catalog, not the table: a row left behind by a plugin that is
    // no longer loaded must never be offered as something to grant
    HttpApiEndpoint.get('listPermissions', '/iam/permissions', {
      query: Schema.Struct({
        target: Schema.optional(permissionTarget),
        plugin: Schema.optional(Schema.String.check(Schema.isMaxLength(127))),
        search: Schema.optional(Schema.String.check(Schema.isMaxLength(100))),
      }),
      success: Schema.Struct({
        permissions: Schema.Array(
          Schema.Struct({
            code: Schema.String,
            plugin: Schema.String,
            name: Schema.String,
            description: Schema.NullOr(Schema.String),
            groupKey: Schema.NullOr(Schema.String),
            group: Schema.NullOr(Schema.String),
            target: permissionTarget,
          }),
        ),
      }),
      error: [AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.get('getRoleOptions', '/iam/role-options', {
      success: Schema.Struct({
        userTypes: Schema.Array(typeOptionShape),
        // an org type has no code: it is named, and the name is the identity
        orgTypes: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
      }),
      error: [AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.get('listRoles', '/iam/roles', {
      query: Schema.Struct({
        kind: Schema.optional(roleKind),
        status: Schema.optional(Schema.Literals(['draft', 'active', 'disabled'])),
      }),
      success: Schema.Struct({
        roles: Schema.Array(roleShape),
        // read and manage are separate grants, so a read-only administrator
        // gets a screen without buttons instead of buttons that answer 403
        capabilities: Schema.Struct({
          canManage: Schema.Boolean,
          canEscalate: Schema.Boolean,
        }),
      }),
      error: [AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    // Every role with its rules at once: what it carries, who may hold it and
    // where, whom it may appoint, beside the people each rule speaks to.
    HttpApiEndpoint.get('getRoleRules', '/iam/role-rules', {
      success: Schema.Struct({
        roles: Schema.Array(roleWithPeople),
        userTypes: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
        orgTypes: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
        capabilities: Schema.Struct({
          canManage: Schema.Boolean,
          /** which role may appoint to which is apart from what a role is */
          canAppoint: Schema.Boolean,
        }),
      }),
      error: [AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    // Several of those rules changed in one saving, or none of them: each a
    // pair that from now on holds, or no longer does.
    HttpApiEndpoint.patch('changeRoleRules', '/iam/role-rules', {
      payload: Schema.Struct({
        permissions: Schema.Struct(
          rulePairs({ code: Schema.String.check(Schema.isMaxLength(127)) }),
        ),
        userTypes: Schema.Struct({
          ...rulePairs({ userTypeId: uuidInput }),
          /** roles any kind of person may hold, or no longer any */
          everybody: switchedRoles,
        }),
        orgTypes: Schema.Struct({
          ...rulePairs({ orgTypeId: uuidInput }),
          /** roles that may be held at any kind of unit, or no longer at any */
          everywhere: switchedRoles,
        }),
        appointments: Schema.Struct(rulePairs({ targetRoleId: uuidInput })),
      }),
      success: Schema.Struct({ ok: Schema.Literal(true) }),
      error: [
        RoleNotFound,
        RoleVersionConflict,
        RoleIsSystem,
        PermissionNotFound,
        RoleTargetMismatch,
        RoleEscalationRefused,
        RoleIncomplete,
        RoleAppointmentInvalid,
        RoleNeedsEligibility,
        RoleAnchorMismatch,
        RoleUserTypeNotFound,
        RoleOrgTypeNotFound,
        GrantStranded,
        LastAdministrator,
        RoleConflict,
        AccessDenied,
      ],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.get('getRole', '/iam/roles/:roleId', {
      params: Schema.Struct({ roleId: uuidInput }),
      success: Schema.Struct({ role: roleShape }),
      error: [RoleNotFound, AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    // the management api creates drafts only; a role becomes usable through
    // activation, which is where completeness is checked
    HttpApiEndpoint.post('createRole', '/iam/roles', {
      payload: Schema.Struct({
        // optional for the same reason a user type's is: a machine key is
        // not a question to put to whoever is naming a role
        code: Schema.optional(kebabCode),
        name: trimmedName(100),
        description: Schema.optional(boundedText(500)),
        kind: roleKind,
        /**
         * A role to begin from, whose kind the new one is of then: with what
         * it carries, or with everything it is but the people who hold it.
         */
        like: Schema.optional(Schema.Struct({ roleId: uuidInput, whole: Schema.Boolean })),
      }),
      success: Schema.Struct({
        id: Schema.String,
        status: Schema.Literals(['draft', 'active', 'disabled']),
        version: Schema.Number,
      }),
      error: [RoleConflict, RoleNotFound, RoleIsSystem, RoleEscalationRefused, AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.patch('updateRole', '/iam/roles/:roleId', {
      params: Schema.Struct({ roleId: uuidInput }),
      payload: changed(
        {
          version: expectedVersion,
          name: Schema.optional(trimmedName(100)),
          description: Schema.optional(Schema.NullOr(boundedText(500))),
          assignable: Schema.optional(Schema.Boolean),
        },
        ['name', 'description', 'assignable'],
      ),
      success: Schema.Struct({ version: Schema.Number }),
      error: [RoleNotFound, RoleVersionConflict, RoleIsSystem, RoleConflict, AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.put('setRoleStatus', '/iam/roles/:roleId/status', {
      params: Schema.Struct({ roleId: uuidInput }),
      payload: Schema.Struct({
        version: expectedVersion,
        status: Schema.Literals(['active', 'disabled']),
      }),
      success: Schema.Struct({ version: Schema.Number }),
      error: [
        RoleNotFound,
        RoleVersionConflict,
        RoleIsSystem,
        RoleNotDraft,
        RoleIncomplete,
        RoleEscalationRefused,
        LastAdministrator,
        RoleConflict,
        AccessDenied,
      ],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.get('getRolePermissions', '/iam/roles/:roleId/permissions', {
      params: Schema.Struct({ roleId: uuidInput }),
      // the codes the role carries AND can still use. A code whose plugin is
      // unloaded grants nothing, and the contract answers only the usable set
      success: Schema.Struct({ codes: Schema.Array(Schema.String), version: Schema.Number }),
      error: [RoleNotFound, AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.put('setRolePermissions', '/iam/roles/:roleId/permissions', {
      params: Schema.Struct({ roleId: uuidInput }),
      payload: Schema.Struct({
        version: expectedVersion,
        codes: Schema.Array(Schema.String),
      }),
      success: Schema.Struct({ version: Schema.Number }),
      error: [
        RoleNotFound,
        RoleVersionConflict,
        RoleIsSystem,
        PermissionNotFound,
        RoleTargetMismatch,
        RoleEscalationRefused,
        RoleIncomplete,
        // taking away the capability that holds this role's appointment edges
        // up is refused here, where the edges are visible, rather than leaving
        // them standing on nothing
        RoleAppointmentInvalid,
        LastAdministrator,
        RoleConflict,
        AccessDenied,
      ],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.get('getRoleEligibility', '/iam/roles/:roleId/eligibility', {
      params: Schema.Struct({ roleId: uuidInput }),
      success: Schema.Struct({
        holderPolicy: holderPolicyView,
        anchorPolicy: Schema.NullOr(anchorPolicyView),
        version: Schema.Number,
      }),
      error: [RoleNotFound, AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    // which user types may hold the role, and at which org node types it may
    // be anchored. "allowed" said neither
    HttpApiEndpoint.put('setRoleEligibility', '/iam/roles/:roleId/eligibility', {
      params: Schema.Struct({ roleId: uuidInput }),
      payload: Schema.Struct({
        version: expectedVersion,
        // a full replacement names both policies: omitting one and having it
        // silently survive is how a replace quietly becomes a merge. The
        // anchor policy is null for a tenant role and required for an org one
        holderPolicy: holderPolicyWrite,
        anchorPolicy: Schema.NullOr(anchorPolicyWrite),
      }),
      success: Schema.Struct({ version: Schema.Number }),
      error: [
        RoleNotFound,
        RoleVersionConflict,
        RoleIsSystem,
        RoleNeedsEligibility,
        RoleAnchorMismatch,
        RoleUserTypeNotFound,
        RoleOrgTypeNotFound,
        GrantStranded,
        RoleConflict,
        AccessDenied,
      ],
    }).middleware(Authenticated),
  )
  .add(
    // Which roles this one may appoint people to: the WHAT of appointment,
    // beside iam.grant.manage's WHERE. An empty list appoints nothing.
    HttpApiEndpoint.get('getRoleGrantableRoles', '/iam/roles/:roleId/grantable-roles', {
      params: Schema.Struct({ roleId: uuidInput }),
      success: Schema.Struct({
        roleIds: Schema.Array(Schema.String),
        /** the offices that appoint this one: what a duty edit will echo through */
        appointedBy: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
        version: Schema.Number,
      }),
      error: [RoleNotFound, AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.put('setRoleGrantableRoles', '/iam/roles/:roleId/grantable-roles', {
      params: Schema.Struct({ roleId: uuidInput }),
      payload: Schema.Struct({
        version: expectedVersion,
        roleIds: Schema.Array(uuidInput),
      }),
      success: Schema.Struct({ version: Schema.Number }),
      error: [
        RoleNotFound,
        RoleVersionConflict,
        RoleIsSystem,
        RoleConflict,
        RoleAppointmentInvalid,
        RoleEscalationRefused,
        AccessDenied,
      ],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.delete('deleteRole', '/iam/roles/:roleId', {
      params: Schema.Struct({ roleId: uuidInput }),
      query: Schema.Struct({ version: Schema.String }),
      success: Schema.Struct({ ok: Schema.Literal(true) }),
      error: [
        RoleNotFound,
        RoleVersionConflict,
        RoleIsSystem,
        RoleHasGrantHistory,
        RoleConflict,
        AccessDenied,
      ],
    }).middleware(Authenticated),
  )
  .add(
    // Which roles this caller may actually grant to this person at this place.
    // Every rule is re-checked on write; this exists so a screen does not have
    // to reimplement eligibility and then disagree with the server about it.
    HttpApiEndpoint.get('getRoleGrantOptions', '/iam/role-grant-options', {
      // the target is said, never inferred: an absent node used to mean
      // "tenant" and an absent coverage quietly became "self", so a caller
      // that forgot a parameter got an answer to a different question
      query: Schema.Struct({
        userId: uuidInput,
        target: Schema.Literals(['tenant', 'org-node']),
        orgNodeId: Schema.optional(uuidInput),
        coverage: Schema.optional(coverage),
      }),
      success: Schema.Struct({
        /**
         * Whether the caller may give authority of this reach here at all,
         * which is one answer for every office: `unit-only` may give it over
         * the unit alone, `outside` not here. Anything but `within` comes
         * with no offices, since none of them is what stands in the way.
         */
        reach: Schema.Literals(['within', 'unit-only', 'outside']),
        /** who would receive it, named for the question asked again before the administrator role */
        holder: Schema.NullOr(Schema.Struct({ displayName: Schema.String })),
        /** what may be given this person here, now */
        roles: Schema.Array(
          Schema.Struct({
            id: Schema.String,
            code: Schema.String,
            name: Schema.String,
            kind: roleKind,
            /**
             * The tenant's administrator role, which carries everything: a
             * form does not choose it on the reader's behalf, and asks again
             * before giving it.
             */
            administrator: Schema.Boolean,
          }),
        ),
        /**
         * Offices the caller could fill that do not fit this person or this
         * place, each with why, and offices the caller holds but may not
         * fill (`authority`) or nobody may be newly given (`closed`). An
         * office neither held nor the caller's to fill is not among them: it
         * is no part of the caller's question.
         */
        refused: Schema.Array(
          Schema.Struct({
            id: Schema.String,
            code: Schema.String,
            name: Schema.String,
            kind: roleKind,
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
      }),
      error: [GrantUserNotFound, GrantNodeNotFound, BadRequest, AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.get('listRoleGrants', '/iam/role-grants', {
      query: Schema.Struct({
        orgNodeId: Schema.optional(uuidInput),
        /** everybody holding one role, for that role's own page */
        roleId: Schema.optional(uuidInput),
        /** part of a holder's name or number, or of the unit's name; of a counted list alone */
        search: Schema.optional(boundedText(100)),
        ...pageQuery,
        // read forwards by cursor, or walked by page number: naming a page
        // switches the answer to a counted one
        page: Schema.optional(Schema.String),
      }),
      success: Schema.Struct({
        items: Schema.Array(grantShape),
        nextCursor: Schema.NullOr(Schema.String),
        /** present only when a page was asked for by number */
        total: Schema.NullOr(Schema.Number),
        page: Schema.NullOr(Schema.Number),
        pageSize: Schema.NullOr(Schema.Number),
      }),
      error: [BadRequest, AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    // The duties that reach one unit, for the page of the unit: held right
    // there, or above it over everything below. A few holders of each are
    // named, as far as the reader may read grants, with how many there are.
    HttpApiEndpoint.get('getUnitDuties', '/iam/units/:orgNodeId/duties', {
      params: Schema.Struct({ orgNodeId: uuidInput }),
      success: Schema.Struct({
        duties: Schema.Array(
          Schema.Struct({
            role: Schema.Struct({ id: Schema.String, name: Schema.String }),
            /** the unit it is held at: the one asked about, or one above it */
            unit: Schema.Struct({ id: Schema.String, name: Schema.String }),
            holders: Schema.Array(
              Schema.Struct({ userId: Schema.String, displayName: Schema.String }),
            ),
            total: Schema.Number,
          }),
        ),
      }),
      error: [AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.get('getUserRoleGrants', '/iam/users/:userId/role-grants', {
      params: Schema.Struct({ userId: uuidInput }),
      success: Schema.Struct({
        grants: Schema.Array(grantShape),
        /** whether the reader may give any role across the tenant, and anywhere in the tree */
        grantable: Schema.Struct({ tenant: Schema.Boolean, organization: Schema.Boolean }),
      }),
      error: [AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.post('createRoleGrant', '/iam/role-grants', {
      payload: Schema.Struct({
        userId: uuidInput,
        roleId: uuidInput,
        target: grantTarget,
        validUntil: Schema.optional(until),
      }),
      success: Schema.Struct({ id: Schema.String }),
      error: [
        GrantTermInvalid,
        RoleNotFound,
        GrantExists,
        GrantUserNotFound,
        GrantNodeNotFound,
        GrantNotEligible,
        GrantEscalationRefused,
        GrantRuleRefused,
        TenantAdminRequired,
        AccessDenied,
      ],
    }).middleware(Authenticated),
  )
  .add(
    // the units the caller may give roles at, as they are read down a page,
    // and at which of them this one can be held
    HttpApiEndpoint.get('getRolePlaces', '/iam/roles/:roleId/places', {
      params: Schema.Struct({ roleId: uuidInput }),
      success: Schema.Struct({
        units: Schema.Array(
          Schema.Struct({
            id: Schema.String,
            name: Schema.String,
            /** null where the part the caller may give at begins */
            parentId: Schema.NullOr(Schema.String),
            orgTypeId: Schema.String,
            fits: Schema.Boolean,
          }),
        ),
      }),
      error: [RoleNotFound, AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    // One role given to several people at once: at the places that are named, or
    // to each where they stand. All of them or nobody, saying who cannot hold
    // it and why.
    HttpApiEndpoint.post('giveRole', '/iam/role-grant-batches', {
      payload: Schema.Struct({
        roleId: uuidInput,
        userIds: Schema.Array(uuidInput).check(Schema.isMinLength(1), Schema.isMaxLength(500)),
        at: Schema.Union([
          Schema.Struct({ kind: Schema.Literal('tenant') }),
          Schema.Struct({
            kind: Schema.Literal('org-nodes'),
            orgNodeIds: Schema.Array(uuidInput).check(
              Schema.isMinLength(1),
              Schema.isMaxLength(50),
            ),
            coverage,
          }),
          Schema.Struct({ kind: Schema.Literal('own-unit'), coverage }),
        ]),
        validUntil: until,
      }),
      /** how many people were given it, and how many held it there already */
      success: Schema.Struct({ given: Schema.Number, already: Schema.Number }),
      error: [
        GrantsRefused,
        GrantTermInvalid,
        RoleNotFound,
        GrantExists,
        GrantUserNotFound,
        GrantNodeNotFound,
        GrantNotEligible,
        GrantEscalationRefused,
        GrantRuleRefused,
        TenantAdminRequired,
        AccessDenied,
      ],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.post('takeRolesBack', '/iam/role-grant-revocations', {
      payload: Schema.Struct({ grantIds: grantIdsInput }),
      success: Schema.Struct({ ok: Schema.Literal(true) }),
      error: [
        GrantResourceBound,
        RoleNotFound,
        TenantAdminRequired,
        GrantRuleRefused,
        LastAdministrator,
        AccessDenied,
      ],
    }).middleware(Authenticated),
  )
  .add(
    // until when roles are held: an instant, or null for no end
    HttpApiEndpoint.put('setRoleGrantTerms', '/iam/role-grant-terms', {
      payload: Schema.Struct({ grantIds: grantIdsInput, validUntil: until }),
      success: Schema.Struct({ ok: Schema.Literal(true) }),
      error: [
        GrantNotFound,
        GrantResourceBound,
        GrantTermInvalid,
        RoleNotFound,
        TenantAdminRequired,
        GrantRuleRefused,
        AccessDenied,
      ],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.delete('deleteRoleGrant', '/iam/role-grants/:grantId', {
      params: Schema.Struct({ grantId: uuidInput }),
      success: Schema.Struct({ ok: Schema.Literal(true) }),
      error: [
        GrantNotFound,
        GrantResourceBound,
        RoleNotFound,
        TenantAdminRequired,
        // somebody else's grant is taken back only by whoever could appoint it
        GrantRuleRefused,
        LastAdministrator,
        AccessDenied,
      ],
    }).middleware(Authenticated),
  )
  .add(
    // The reader's own roles, read-only and in the reader's terms: each role,
    // where it holds, for how long, and what it lets them do by name. No
    // permission beyond the session - there is no user id to name anybody
    // else by - and nothing of the machinery: no codes to act on, no rules.
    HttpApiEndpoint.get('listSelfRoles', '/iam/self/roles', {
      success: Schema.Struct({
        roles: Schema.Array(
          Schema.Struct({
            grantId: Schema.String,
            roleName: Schema.String,
            target: grantTargetShape,
            /** confined to one object, as the owner of that object names it */
            resource: Schema.NullOr(
              Schema.Struct({ namespace: Schema.String, type: Schema.String, id: Schema.String }),
            ),
            validFrom: Schema.NullOr(Schema.String),
            validUntil: Schema.NullOr(Schema.String),
            /** carries everything this assembly can grant, which a list would only bury */
            allPermissions: Schema.Boolean,
            permissions: Schema.Array(Schema.Struct({ code: Schema.String, name: Schema.String })),
          }),
        ),
      }),
    }).middleware(Authenticated),
  )
  .add(
    // why someone holds what they hold. Answering "allowed?" is easy; the
    // reason is what makes a wrong answer fixable, and what an audit needs
    HttpApiEndpoint.get('getUserEffectivePermissions', '/iam/users/:userId/effective-permissions', {
      params: Schema.Struct({ userId: uuidInput }),
      query: Schema.Struct({ orgNodeId: Schema.optional(uuidInput) }),
      success: Schema.Struct({
        permissions: Schema.Array(
          Schema.Struct({
            code: Schema.String,
            name: Schema.String,
            target: permissionTarget,
            sources: Schema.Array(permissionSourceShape),
          }),
        ),
      }),
      error: [GrantUserNotFound, GrantNodeNotFound, AccessDenied],
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.post('evaluateAccess', '/iam/access-evaluations', {
      payload: Schema.Struct({
        userId: uuidInput,
        permissionCode: Schema.String.check(Schema.isMaxLength(127)),
        orgNodeId: Schema.optional(uuidInput),
      }),
      success: Schema.Struct({
        allowed: Schema.Boolean,
        target: permissionTarget,
        sources: Schema.Array(permissionSourceShape),
      }),
      error: [
        GrantUserNotFound,
        GrantNodeNotFound,
        PermissionNotFound,
        AccessTargetRequired,
        AccessDenied,
      ],
    }).middleware(Authenticated),
  )
