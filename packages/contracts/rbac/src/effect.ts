import { Context, Effect, Schema } from 'effect'
import type {
  AccessProfile,
  ActivePermission,
  AuthorizationScope,
  PermissionTarget,
  Principal,
} from './index.ts'

// The Effect side of this contract, deliberately behind its own subpath.
//
// A service tag is a value, not an ambient type, so whoever calls rbac has to
// import one. Importing it from @qualy/plugin-rbac would be a real cycle:
// rbac value-imports org's and auth's schema for foreign keys, and they would
// then value-import rbac. Declaring the tag here, in a package with no plugin
// dependencies, keeps the implementation below its consumers.
//
// It is not on the package root because the root reaches the browser, and
// `effect` has no business in that bundle.

/**
 * Every permission this assembly serves, complete before any layer builds.
 *
 * A prepare-phase value: the assembler compiles every plugin's declaration
 * before it builds a single service, so rbac - and everything above it - is
 * handed a finished catalog and is downstream of nobody. This replaced a
 * boot-time registry which replaced an earlier value; what settled it is the
 * descriptor model making the declarations collectable without running
 * anything, which the registry existed to work around.
 */
export class PermissionCatalog extends Context.Service<
  PermissionCatalog,
  readonly ActivePermission[]
>()('@qualy/rbac-contract/PermissionCatalog') {}

/** the principal is not allowed to do this, wherever the check was made */
export class AccessDenied extends Schema.TaggedError<AccessDenied>()(
  // the wire code is upper snake like every other domain error; the readable
  // name is the schema identifier, which is what the document shows
  'ACCESS_DENIED',
  { reason: Schema.String },
  { httpApiStatus: 403, identifier: 'AccessDenied' },
) {}

/**
 * The invariant that spans identity and access.
 *
 * Declared here because either side can violate it: disabling a user is an
 * auth operation, revoking their administrator role is an rbac one, and both
 * can leave a tenant unable to administer itself. A tenant must never learn
 * about that difference, so there is one code and one translation.
 */
export class LastAdministrator extends Schema.TaggedError<LastAdministrator>()(
  'LAST_ADMINISTRATOR',
  {},
  { httpApiStatus: 409, identifier: 'LastAdministrator' },
) {}

/**
 * What an authorization call can fail with, from a caller's point of view.
 *
 * Deliberately narrow. A database that is unreachable is a defect rather than
 * something a handler chooses between, so it is not here: a caller decides
 * what to do about being denied, not about the pool being down.
 */
export type RbacFailure = AccessDenied

/**
 * What rbac answers, as the rest of the assembly sees it.
 *
 * No handle parameter anywhere. Under cordis each of these took the caller's
 * transaction so the check would land on the locked connection; the connection
 * now travels in the fiber, so a call made inside a transaction joins it by
 * construction rather than by remembering to pass an argument. Verified in
 * packages/plugins/base/auth/tests/effect-placement.test.ts, where a peer's
 * refusal rolls back the caller's uncommitted write.
 *
 * No definePermissions either: the catalog is resolved from the manifest and
 * handed to rbac rather than pushed into it by whoever happens to load.
 *
 * And no grant or revoke. A port carries what peers need, not everything the
 * plugin does: neither auth nor org administers grants, so those stay rbac's
 * own API and never become a surface anyone else can reach through a tag.
 */
export interface RbacShape {
  /** the active catalog: a code outside this set authorizes nothing */
  readonly listPermissions: (filter?: {
    target?: PermissionTarget
    plugin?: string
  }) => Effect.Effect<readonly ActivePermission[]>
  readonly getPermission: (code: string) => Effect.Effect<ActivePermission | undefined>

  readonly hasPermission: (principal: Principal, code: string) => Effect.Effect<boolean>
  readonly require: (principal: Principal, code: string) => Effect.Effect<void, AccessDenied>
  readonly canAt: (
    principal: Principal,
    code: string,
    targetOrgNodeId: string,
  ) => Effect.Effect<boolean>
  readonly requireAt: (
    principal: Principal,
    code: string,
    targetOrgNodeId: string,
  ) => Effect.Effect<void, AccessDenied>
  readonly getProfile: (principal: Principal) => Effect.Effect<AccessProfile>

  /** how far one org-target permission reaches; consumers project it themselves */
  readonly listAuthorizedScope: (
    principal: Principal,
    code: string,
  ) => Effect.Effect<AuthorizationScope>

  /**
   * Who holds these capabilities anywhere inside these organizational nodes,
   * and by which grant.
   *
   * For consumers that need to know not only whether somebody may act, but
   * who may act and where the authority comes from - so that they can watch
   * that source rather than re-deciding for themselves. The grant id is the
   * handle: while it exists and its role is active, the authority stands;
   * revoke it and everything derived from it falls with it.
   */
  readonly listApplicableAssignments: (input: {
    tenantId: string
    codes: readonly string[]
    nodeIds: readonly string[]
    /** also include authority confined to exactly this object */
    resource?: ResourceRef
    /** only what this one person holds, where nobody else is asked about */
    userId?: string
  }) => Effect.Effect<readonly ApplicableAssignment[]>

  /**
   * What one person has been given, said the way a reader asks it: which
   * duties, and where.
   *
   * A plain reading with no judgement in it - the caller has already decided
   * whether this person is theirs to look at. Withdrawn and expired grants
   * are left out, because a list of what somebody may do must not include
   * what they no longer may.
   */
  readonly listUserRoles: (
    tenantId: string,
    userId: string,
    /**
     * The reader's own reach over the organization.
     *
     * Each holding carries the name of the unit it is anchored at, and
     * being allowed to read a person is not being allowed to read the
     * organization - the same rule their org path is trimmed by. A
     * tenant-wide holding names no unit and is always included.
     */
    read: AuthorizationScope,
  ) => Effect.Effect<readonly UserRoleHolding[]>

  /**
   * Which roles anybody holds in the organization now, one line to a person
   * and a role however many units it is held at. Trimmed like one person's:
   * a role held at a unit the reader does not reach is not told. What is
   * confined to one object is no office in the organization and is left out.
   */
  readonly listHeldRoles: (
    tenantId: string,
    read: AuthorizationScope,
  ) => Effect.Effect<readonly HeldRole[]>

  /**
   * How many people each of these permissions lets in now, and through which
   * roles. Somebody who has it from two roles is one person, and counts for
   * both. Counts and no names: who they are is told where the roles are.
   *
   * What is confined to one object lets nobody in by itself and is left out,
   * and a code this assembly does not serve has nobody.
   */
  readonly countPeopleWith: (
    tenantId: string,
    codes: readonly string[],
  ) => Effect.Effect<ReadonlyMap<string, PeopleWith>>

  /**
   * The roles that can be held at any of these units, whoever is to hold
   * them: what each carries, at what kinds of unit it may be held, and
   * whether this caller may give it at one of them.
   */
  readonly listRolesToGive: (input: {
    tenantId: string
    actor: Principal
    orgNodeIds: readonly string[]
  }) => Effect.Effect<readonly RoleToGive[]>

  /**
   * Whether each of these people can be given one role at each a unit, asked
   * at once: null where nothing speaks against it, in the order they came.
   *
   * Every pair goes through the checks the write performs, so a consumer
   * cannot promise what the grant then refuses; the write still decides.
   */
  readonly judgeAssignments: (input: {
    tenantId: string
    actor: Principal
    roleId: string
    pairs: readonly { readonly userId: string; readonly orgNodeId: string }[]
  }) => Effect.Effect<readonly (GrantRefusal | null)[]>

  /** what a role carries right now, which is what an acceptance is measured against */
  readonly getRolePermissions: (
    tenantId: string,
    roleId: string,
  ) => Effect.Effect<readonly string[]>

  /**
   * Authority over one object, for somebody who has none in general.
   *
   * The plugin that owns the object names it; this one stores three opaque
   * strings and confines the grant to them. Scope is immutable by
   * construction: changing who, what or where means revoking and granting
   * again, so nothing widens under a consumer that has already accepted it.
   */
  readonly createScopedAssignments: (input: {
    tenantId: string
    resource: ResourceRef
    /** all of them or none; what is refused for one of them is refused */
    assignments: readonly {
      readonly subjectId: string
      readonly roleId: string
      readonly orgNodeId: string
      readonly includeDescendants: boolean
      readonly validUntil?: number | null
    }[]
    /**
     * Who is handing them out. The full grant path runs against them - may
     * they administer grants there, is the office theirs to appoint, does
     * the role's authority exceed their own, is the subject themselves - so
     * a resource cannot be a doorway around the rules the org side keeps.
     */
    actor: Principal
    /** the ids of the assignments, in the order they were asked for */
  }) => Effect.Effect<readonly string[], AccessDenied>

  /**
   * Takes back authority confined to one object, through that object's owner.
   *
   * The owner names the object again, and a grant confined to anything else
   * - or to nothing - is refused: general authority goes back through the
   * grants API, which also keeps the last administrator. All of them or
   * none. Answers which of them fell; one already withdrawn is left as it is.
   */
  readonly revokeAssignments: (input: {
    tenantId: string
    assignmentIds: readonly string[]
    resource: ResourceRef
    /** who takes it back; the withdrawal and its trail name them */
    actor: Principal
    /**
     * What the actor takes it back on.
     *
     * `appointment`: somebody else's grant goes only with the authority it
     * would take to give it now - the same questions a grant asks of its
     * giver (grant administration of that reach there, the administrator
     * role's reservation, the office being theirs to appoint) - and one's
     * own with grant administration alone. A grant already past its term
     * takes nothing away, so nothing is asked of it; one whose term has not
     * begun yet is asked like one in force.
     *
     * `record-closing`: the owner is closing its own record of the
     * appointment - the object is going, or what it accepted from the grant
     * has emptied - and a grant bound to a record that is gone could never
     * be revoked by anybody again. Nothing is asked of the actor here: the
     * owner has already authorized closing the record, and refusing would
     * leave the grant in force for good.
     */
    authority: 'appointment' | 'record-closing'
  }) => Effect.Effect<readonly string[], AccessDenied>

  /**
   * Which of these assignments `revokeAssignments` would take back from this
   * actor on `appointment` authority, rather than refuse.
   *
   * The revocation's own question, asked of each, so an owner's screen
   * offers a removal exactly where the write would accept it. One already
   * withdrawn is in the answer: there is nothing left to refuse. A reading,
   * not a promise - the revocation asks again under the tenant's lock.
   */
  readonly mayRevokeAssignments: (input: {
    tenantId: string
    actor: Principal
    resource: ResourceRef
    assignmentIds: readonly string[]
  }) => Effect.Effect<ReadonlySet<string>>

  /**
   * Withdraws every live grant one person holds, attributed to the actor.
   *
   * The user-deletion case: auth owns the person but must not write these
   * rows, and a deleted user's authority has to fall with them rather than
   * lie dormant until a restore. Answers how many grants fell. No
   * last-administrator check on purpose - the person is already disabled
   * when this runs, so they were no survivor to begin with.
   */
  readonly revokeAllGrantsOfUser: (
    tenantId: string,
    userId: string,
    actorId: string | null,
  ) => Effect.Effect<number>

  /**
   * Whether the actor could give this person, now, every authority they
   * hold: each live grant asked the way granting it would be asked - reach
   * over grants there, the administrator role's reservation, the office
   * being theirs to appoint. A grant of a role disabled for now counts: it
   * is all back the day the role is. One revoked or past its term does not.
   * Somebody holding nothing is within anybody's.
   *
   * What administering a person's account is measured by: their ways in,
   * the names a door finds them by, whether they are in service, where they
   * stand, their deletion. Managing a unit must not be a route to taking
   * over, or taking away, authority the manager could never have granted.
   * Answered on the caller's transaction, so ask it under the lock.
   */
  readonly mayConferHoldings: (input: {
    tenantId: string
    actor: Principal
    userId: string
  }) => Effect.Effect<boolean>

  /** of these people, everybody of whom that is so: the same question for many at once */
  readonly mayConferHoldingsOf: (input: {
    tenantId: string
    actor: Principal
    userIds: readonly string[]
  }) => Effect.Effect<ReadonlySet<string>>

  /**
   * The roles these people hold that a change of theirs is about: every one,
   * the ones held at the unit each of them belongs to, or the ones another
   * user type could not hold. What is confined to one object is that object's
   * owner's to change, and is not among them.
   */
  readonly holdingsOf: (input: {
    tenantId: string
    userIds: readonly string[]
    which: HoldingsAsked
  }) => Effect.Effect<readonly PersonHolding[]>

  /**
   * Takes back the same ones, attributed to the actor, and answers how many
   * they were. Asked under the caller's lock, once `mayConferHoldingsOf` has
   * said that everything these people hold is the actor's to give.
   */
  readonly takeBackHoldings: (input: {
    tenantId: string
    actor: Principal
    userIds: readonly string[]
    which: HoldingsAsked
  }) => Effect.Effect<number>

  /**
   * After the caller's own writes, the tenant must still have an administrator
   * in good standing: an enabled holder of the administrator role, of an
   * enabled user type.
   *
   * Whether that holder can also sign in is not asked: it depends on each
   * door's driver, which auth alone knows, and auth guarantees the tenant's
   * way back in separately (its recovery account's password door).
   *
   * Reads the final state rather than a prediction, so it belongs inside the
   * caller's transaction.
   */
  readonly assertTenantKeepsAdministrator: (
    tenantId: string,
  ) => Effect.Effect<void, LastAdministrator>

  /** role codes of org-kind grants at the node whose role forbids the given org type */
  readonly grantsBlockingOrgType: (
    tenantId: string,
    orgNodeId: string,
    orgTypeId: string,
  ) => Effect.Effect<readonly string[]>

  /**
   * How many roles would be left assignable to nobody if this user type went.
   *
   * Eligibility rows cascade with the type, which would silently empty a
   * role's allowed set. Asked of every kind of role, because a tenant role
   * declares who may hold it too: looking only at org roles once left a live
   * tenant role behind with nobody eligible for it.
   *
   * Here rather than in auth because it is a question about roles. auth used
   * to read these tables directly, which is a thing its entity closure now
   * refuses to express.
   */
  readonly rolesStrandedByUserType: (tenantId: string, userTypeId: string) => Effect.Effect<number>

  /**
   * How many of a person's grants the new user type would not be eligible for.
   *
   * The canonical administrator is exempt, since its authority does not come
   * from eligibility.
   */
  readonly grantsBlockingUserType: (
    tenantId: string,
    userId: string,
    userTypeId: string,
  ) => Effect.Effect<number>
}

/** an object some authority is confined to, as three opaque strings */
export interface ResourceRef {
  readonly namespace: string
  readonly type: string
  readonly id: string
}

/** one assignment's authority over one part of the tree */
/**
 * A role considered for one person at one place, and why it cannot be given
 * if it cannot.
 *
 * Refused candidates come back rather than vanishing: a screen that says
 * "this role needs a different kind of user" tells somebody what to change,
 * where a shorter list only says no with no subject.
 */
/** what speaks against giving somebody a role somewhere */
export type GrantRefusal =
  | 'user-type'
  | 'org-type'
  | 'person-disabled'
  | 'authority'
  | 'self-escalation'
  | 'unavailable'

export interface RoleToGive {
  readonly id: string
  readonly name: string
  /** what it carries; none where it carries everything there is */
  readonly codes: readonly string[]
  readonly allActive: boolean
  /** the kinds of unit it may be held at */
  readonly orgTypeIds: readonly string[]
  readonly refusal: GrantRefusal | null
}

/** somebody holds a role in the organization, whatever the units they hold it at */
export interface HeldRole {
  readonly userId: string
  readonly roleId: string
  readonly roleName: string
}

/** the people a permission lets in, and the roles it comes to them from, most people first */
export interface PeopleWith {
  readonly people: number
  readonly roles: readonly { readonly id: string; readonly name: string; readonly people: number }[]
}

/** which of the roles somebody holds are asked about */
export type HoldingsAsked =
  | { readonly kind: 'all' }
  /** at the unit they belong to */
  | { readonly kind: 'own-unit' }
  /** the ones people of another type could not hold */
  | { readonly kind: 'unfit'; readonly userTypeId: string }

export interface PersonHolding {
  readonly grantId: string
  readonly userId: string
  readonly roleName: string
}

/** one duty somebody holds, and the place it applies */
export interface UserRoleHolding {
  readonly grantId: string
  readonly roleId: string
  readonly roleCode: string
  readonly roleName: string
  readonly kind: 'tenant' | 'org'
  /** null for a tenant-wide grant, which reaches the whole tree */
  readonly orgNodeId: string | null
  readonly orgNodeName: string | null
  readonly coverage: 'self' | 'subtree' | null
  /** confined to one object rather than held in general */
  readonly scoped: boolean
}

export interface ApplicableAssignment {
  /** revoking this revokes everything derived from it */
  readonly assignmentId: string
  readonly userId: string
  readonly roleId: string
  readonly roleCode: string
  readonly roleName: string
  /** null for a tenant-wide assignment, which reaches the whole tree */
  readonly orgNodeId: string | null
  readonly coverage: 'self' | 'subtree' | null
  /** set when the assignment is confined to the object that was asked about */
  readonly resourceId: string | null
  /** which of the requested codes it carries */
  readonly codes: readonly string[]
}

export class Rbac extends Context.Service<Rbac, RbacShape>()('@qualy/rbac-contract/Rbac') {}
