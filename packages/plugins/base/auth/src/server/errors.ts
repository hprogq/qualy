import { Schema } from 'effect'

// The identity failures.
//
// These classes are the only declaration of them: the code, the status and the
// fields all live here, and the client's translation table is typed from this
// module, so a code it cannot raise cannot be translated. There used to be a
// second table saying the same things in another schema language, for the contract layer this
// replaced, and it had drifted by the time it was deleted.

export class UserTypeNotFound extends Schema.TaggedError<UserTypeNotFound>()(
  'USER_TYPE_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'UserTypeNotFound' },
) {}

export class UserTypeIsSystem extends Schema.TaggedError<UserTypeIsSystem>()(
  'USER_TYPE_IS_SYSTEM',
  {},
  { httpApiStatus: 409, identifier: 'UserTypeIsSystem' },
) {}

/** the count says how many people must be moved before the type can go */
export class UserTypeInUse extends Schema.TaggedError<UserTypeInUse>()(
  'USER_TYPE_IN_USE',
  { userCount: Schema.Number },
  { httpApiStatus: 409, identifier: 'UserTypeInUse' },
) {}

/** records kept from before still name this type: it can be disabled, not deleted */
export class UserTypeReferenced extends Schema.TaggedError<UserTypeReferenced>()(
  'USER_TYPE_REFERENCED',
  {},
  { httpApiStatus: 409, identifier: 'UserTypeReferenced' },
) {}

/**
 * The type changed since the caller read it.
 *
 * Carrying the current version lets a client re-read and retry rather than
 * guess, which is why every set replacement takes an expected version.
 */
export class UserTypeVersionConflict extends Schema.TaggedError<UserTypeVersionConflict>()(
  'USER_TYPE_VERSION_CONFLICT',
  { currentVersion: Schema.Number },
  { httpApiStatus: 409, identifier: 'UserTypeVersionConflict' },
) {}

/**
 * The tenant's recovery account keeps its own way in.
 *
 * The system account always signs in through the platform's password door,
 * with its email and a password; a change to that door (taking it out of
 * service, narrowing who it admits) that would leave the account unable to
 * come in is refused. rbac's "an administrator remains" cannot stand in for
 * this: it counts holders, not whether any door lets them through.
 */
export class RecoveryChannelRequired extends Schema.TaggedError<RecoveryChannelRequired>()(
  'RECOVERY_CHANNEL_REQUIRED',
  {},
  { httpApiStatus: 409, identifier: 'RecoveryChannelRequired' },
) {}

export class ProviderNotFound extends Schema.TaggedError<ProviderNotFound>()(
  'AUTH_PROVIDER_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'AuthProviderNotFound' },
) {}

/**
 * How the sign-in page was asked to present its doors does not hold.
 *
 * `primary-full`: more doors listed in full than the page has room for.
 * `not-primary`: only a door listed in full can be the recommended one.
 */
export class ProviderArrangementInvalid extends Schema.TaggedError<ProviderArrangementInvalid>()(
  'AUTH_PROVIDER_ARRANGEMENT_INVALID',
  { reason: Schema.Literals(['primary-full', 'not-primary']) },
  { httpApiStatus: 422, identifier: 'AuthProviderArrangementInvalid' },
) {}

/**
 * An image offered as a door's icon that cannot be one.
 *
 * `type`: not a png, jpeg or webp - the kinds a browser draws without
 * running anything. `size`: larger than an icon needs to be. `upload`: the
 * upload it names never finished, or belongs to somebody else. `svg`: an SVG
 * that is more than a drawing, or not one. `light-first`: an image for a dark
 * surface on a door with none for a light one.
 */
export class ProviderIconInvalid extends Schema.TaggedError<ProviderIconInvalid>()(
  'AUTH_PROVIDER_ICON_INVALID',
  { reason: Schema.Literals(['type', 'size', 'upload', 'svg', 'light-first']) },
  { httpApiStatus: 422, identifier: 'AuthProviderIconInvalid' },
) {}

/** no uploaded icon for that door here */
export class LoginMethodIconUnavailable extends Schema.TaggedError<LoginMethodIconUnavailable>()(
  'AUTH_LOGIN_METHOD_ICON_UNAVAILABLE',
  {},
  { httpApiStatus: 404, identifier: 'AuthLoginMethodIconUnavailable' },
) {}

export class ProviderVersionConflict extends Schema.TaggedError<ProviderVersionConflict>()(
  'AUTH_PROVIDER_VERSION_CONFLICT',
  { currentVersion: Schema.Number },
  { httpApiStatus: 409, identifier: 'AuthProviderVersionConflict' },
) {}

export class UserTypeConflict extends Schema.TaggedError<UserTypeConflict>()(
  'USER_TYPE_CONFLICT',
  {},
  { httpApiStatus: 409, identifier: 'UserTypeConflict' },
) {}

/** what a user-type write can be refused by once the statement reaches the database */
export const userTypeConstraints: Record<string, () => UserTypeConflict> = {
  uq_user_types_tenant_code: () => new UserTypeConflict(),
  uq_user_types_tenant_name: () => new UserTypeConflict(),
}

/** deleting this type would leave these roles admitting nobody */
export class UserTypeLastForRole extends Schema.TaggedError<UserTypeLastForRole>()(
  'USER_TYPE_LAST_FOR_ROLE',
  { roleCount: Schema.Number },
  { httpApiStatus: 409, identifier: 'UserTypeLastForRole' },
) {}

export class UserTypeOrgTypeNotFound extends Schema.TaggedError<UserTypeOrgTypeNotFound>()(
  'USER_TYPE_ORG_TYPE_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'UserTypeOrgTypeNotFound' },
) {}

/** a kind of person that may stand nowhere can be given to nobody */
export class UserTypeNeedsOrgType extends Schema.TaggedError<UserTypeNeedsOrgType>()(
  'USER_TYPE_NEEDS_ORG_TYPE',
  {},
  { httpApiStatus: 422, identifier: 'UserTypeNeedsOrgType' },
) {}

/** the policy as written would leave these people standing illegally */
export class UserTypePlacementInUse extends Schema.TaggedError<UserTypePlacementInUse>()(
  'USER_TYPE_PLACEMENT_IN_USE',
  { userCount: Schema.Number },
  { httpApiStatus: 409, identifier: 'UserTypePlacementInUse' },
) {}

export class UserNotFound extends Schema.TaggedError<UserNotFound>()(
  'USER_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'UserNotFound' },
) {}

export class UserTypeDisabled extends Schema.TaggedError<UserTypeDisabled>()(
  'USER_TYPE_DISABLED',
  {},
  { httpApiStatus: 409, identifier: 'UserTypeDisabled' },
) {}

export class UserPlacementNotFound extends Schema.TaggedError<UserPlacementNotFound>()(
  'USER_PLACEMENT_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'UserPlacementNotFound' },
) {}

export class PlacementNotAllowed extends Schema.TaggedError<PlacementNotAllowed>()(
  'USER_TYPE_PLACEMENT_NOT_ALLOWED',
  {},
  { httpApiStatus: 409, identifier: 'UserTypePlacementNotAllowed' },
) {}

/**
 * The recovery account is frozen against the ordinary identity api.
 *
 * Protecting only the type it holds stopped an ordinary person being promoted
 * into it, but not the reverse: retyping the recovery account out of its own
 * type would have been allowed.
 */
export class SystemAccountProtected extends Schema.TaggedError<SystemAccountProtected>()(
  'SYSTEM_ACCOUNT_PROTECTED',
  {},
  { httpApiStatus: 409, identifier: 'SystemAccountProtected' },
) {}

/** the row moved since it was read; the caller re-reads and decides again */
export class UserVersionConflict extends Schema.TaggedError<UserVersionConflict>()(
  'USER_VERSION_CONFLICT',
  {},
  { httpApiStatus: 409, identifier: 'UserVersionConflict' },
) {}

/** grants the person holds that their new type would not be eligible for */
export class GrantIncompatible extends Schema.TaggedError<GrantIncompatible>()(
  'GRANT_INCOMPATIBLE',
  { grantCount: Schema.Number },
  { httpApiStatus: 409, identifier: 'GrantIncompatible' },
) {}

/**
 * A business number already used in this tenant.
 *
 * Reached through the unique index: no service guard checks it and the insert
 * has no ON CONFLICT, so without the translation a duplicate answered 500.
 * `fk_users_user_type` is deliberately absent - requireType pre-checks inside
 * the transaction, so it cannot be reached.
 */
export class UserConflict extends Schema.TaggedError<UserConflict>()(
  'USER_CONFLICT',
  {},
  { httpApiStatus: 409, identifier: 'UserConflict' },
) {}

const personRefusal = Schema.Literals(['gone', 'system', 'authority', 'placement', 'roles'])
export type PersonRefusal = Schema.Schema.Type<typeof personRefusal>
/** somebody who cannot be changed so, and why */
export const refusedPerson = Schema.Struct({
  userId: Schema.String,
  /** empty for somebody who is not there, or out of the caller's reach */
  displayName: Schema.String,
  refusal: personRefusal,
})

/**
 * Some of the people cannot be changed so, each with why. Nobody was: whoever
 * asked decides whether to leave them out.
 */
export class PeopleRefused extends Schema.TaggedError<PeopleRefused>()(
  'PEOPLE_REFUSED',
  { refusals: Schema.Array(refusedPerson) },
  { httpApiStatus: 409, identifier: 'PeopleRefused' },
) {}

export const userConstraints: Record<string, () => UserPlacementNotFound> = {
  fk_users_primary_org_node: () => new UserPlacementNotFound(),
}

/**
 * The extra index only the two statements that write a business number can hit.
 *
 * Kept apart from the shared wrapper's map so a placement or status change does
 * not have to declare a conflict it cannot produce.
 */
export const businessNoConstraints: Record<string, () => UserConflict> = {
  uq_users_tenant_business_no: () => new UserConflict(),
}

/**
 * An email address another living person in this tenant already has.
 *
 * Its own code rather than `USER_CONFLICT`, because the screen has to say
 * which field to change; whose address it is stays unsaid.
 */
export class UserEmailConflict extends Schema.TaggedError<UserEmailConflict>()(
  'USER_EMAIL_CONFLICT',
  {},
  { httpApiStatus: 409, identifier: 'UserEmailConflict' },
) {}

/** the index only the statements that write an email can reach */
export const emailConstraints: Record<string, () => UserEmailConflict> = {
  uq_users_tenant_email_live: () => new UserEmailConflict(),
}

/**
 * This kind of door takes nothing written on a person's behalf.
 *
 * Either only the person can bind it (through the door's own flow), or it
 * goes by a fact the person already has and keeps nothing. The screen offers
 * the control only where the server said it may, so this is what a stale
 * screen hears.
 */
export class AuthBindingUnsupported extends Schema.TaggedError<AuthBindingUnsupported>()(
  'AUTH_BINDING_UNSUPPORTED',
  {},
  { httpApiStatus: 409, identifier: 'AuthBindingUnsupported' },
) {}

/** the door does not admit this person's user type, so a binding could never be used */
export class AuthBindingAudienceExcluded extends Schema.TaggedError<AuthBindingAudienceExcluded>()(
  'AUTH_BINDING_AUDIENCE_EXCLUDED',
  {},
  { httpApiStatus: 409, identifier: 'AuthBindingAudienceExcluded' },
) {}

/** which of a secret's checks held, as a form lists them; true where it held */
export const SecretChecks = Schema.Struct({
  length: Schema.Boolean,
  impersonal: Schema.Boolean,
  unguessable: Schema.Boolean,
})

/** what was typed cannot be a credential of this kind, and which checks it failed */
export class AuthBindingCredentialInvalid extends Schema.TaggedError<AuthBindingCredentialInvalid>()(
  'AUTH_BINDING_CREDENTIAL_INVALID',
  { checks: SecretChecks },
  { httpApiStatus: 422, identifier: 'AuthBindingCredentialInvalid' },
) {}

/** the credential put in place of one set for a single sign-in is that same one */
export class CredentialUnchanged extends Schema.TaggedError<CredentialUnchanged>()(
  'AUTH_CREDENTIAL_UNCHANGED',
  {},
  { httpApiStatus: 422, identifier: 'CredentialUnchanged' },
) {}

/**
 * The door finds people by a field this person has not got yet.
 *
 * A password door signs in by the person's email: a password set for
 * somebody without one could never be used, so it is refused and the screen
 * says which field to fill first.
 */
export class AuthBindingUserFieldMissing extends Schema.TaggedError<AuthBindingUserFieldMissing>()(
  'AUTH_BINDING_USER_FIELD_MISSING',
  { field: Schema.Literals(['email', 'businessNo']) },
  { httpApiStatus: 409, identifier: 'AuthBindingUserFieldMissing' },
) {}

/** there is no live binding of this person to that door to withdraw */
export class AuthBindingNotFound extends Schema.TaggedError<AuthBindingNotFound>()(
  'AUTH_BINDING_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'AuthBindingNotFound' },
) {}

/**
 * Letting go of this binding would leave the person no way to sign in.
 *
 * Asked of the state the removal would leave, among the entrances in service
 * that admit them: a password they hold, an identifier a door finds them by,
 * another account they bound. Somebody who wants to switch binds the new way
 * first.
 */
export class AuthLastWayIn extends Schema.TaggedError<AuthLastWayIn>()(
  'AUTH_LAST_WAY_IN',
  {},
  { httpApiStatus: 409, identifier: 'AuthLastWayIn' },
) {}

/** the link was never issued, has been followed already, or has run out */
export class ChallengeInvalid extends Schema.TaggedError<ChallengeInvalid>()(
  'AUTH_CHALLENGE_INVALID',
  {},
  { httpApiStatus: 400, identifier: 'ChallengeInvalid' },
) {}

/** the password given as the current one is not it */
export class PasswordIncorrect extends Schema.TaggedError<PasswordIncorrect>()(
  'AUTH_PASSWORD_INCORRECT',
  {},
  { httpApiStatus: 403, identifier: 'PasswordIncorrect' },
) {}

/**
 * A password can only be set without the old one by somebody whose email is
 * proven theirs: the email is what a forgotten password is recovered by.
 */
export class EmailUnverified extends Schema.TaggedError<EmailUnverified>()(
  'AUTH_EMAIL_UNVERIFIED',
  {},
  { httpApiStatus: 409, identifier: 'EmailUnverified' },
) {}

/** the code typed is not the one sent to this session, or it has run out */
export class ReauthenticationCodeInvalid extends Schema.TaggedError<ReauthenticationCodeInvalid>()(
  'AUTH_REAUTHENTICATION_CODE_INVALID',
  {},
  { httpApiStatus: 400, identifier: 'ReauthenticationCodeInvalid' },
) {}

/**
 * That way of showing it is them is not this account's: somebody with a
 * password shows it with the password, and only somebody without one is
 * sent a code, to an address they proved.
 */
export class ReauthenticationMethodUnavailable extends Schema.TaggedError<ReauthenticationMethodUnavailable>()(
  'AUTH_REAUTHENTICATION_METHOD_UNAVAILABLE',
  {},
  { httpApiStatus: 409, identifier: 'ReauthenticationMethodUnavailable' },
) {}

/** there is no email on file to verify */
export class EmailMissing extends Schema.TaggedError<EmailMissing>()(
  'AUTH_EMAIL_MISSING',
  {},
  { httpApiStatus: 409, identifier: 'EmailMissing' },
) {}

/** no password way in is open to this person, so there is no password to set */
export class PasswordUnavailable extends Schema.TaggedError<PasswordUnavailable>()(
  'AUTH_PASSWORD_UNAVAILABLE',
  {},
  { httpApiStatus: 409, identifier: 'PasswordUnavailable' },
) {}

/** the message could not be sent; nothing was changed */
export class MailNotSent extends Schema.TaggedError<MailNotSent>()(
  'AUTH_MAIL_NOT_SENT',
  {},
  { httpApiStatus: 503, identifier: 'MailNotSent' },
) {}

/** an address another entrance of this tenant already answers at */
export class ProviderConflict extends Schema.TaggedError<ProviderConflict>()(
  'AUTH_PROVIDER_CONFLICT',
  {},
  { httpApiStatus: 409, identifier: 'AuthProviderConflict' },
) {}

/** no installed driver makes entrances of this kind, or it does not let them be added */
export class ProviderKindUnavailable extends Schema.TaggedError<ProviderKindUnavailable>()(
  'AUTH_PROVIDER_KIND_UNAVAILABLE',
  {},
  { httpApiStatus: 422, identifier: 'AuthProviderKindUnavailable' },
) {}

/** what was typed for this kind of entrance cannot be one; `field` says which box */
export class ProviderConfigInvalid extends Schema.TaggedError<ProviderConfigInvalid>()(
  'AUTH_PROVIDER_CONFIG_INVALID',
  { field: Schema.String },
  { httpApiStatus: 422, identifier: 'AuthProviderConfigInvalid' },
) {}

/** what an entrance still lacks before it can be put in service */
export const readinessGapSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal('driver') }),
  Schema.Struct({ kind: Schema.Literal('field'), key: Schema.String }),
  Schema.Struct({ kind: Schema.Literal('public-origin') }),
  // stored, and does not open under this deployment's key: typed again, it stands
  Schema.Struct({ kind: Schema.Literal('secret-unreadable'), key: Schema.String }),
])

/**
 * The entrance cannot be in service as it would stand.
 *
 * Raised by putting an unfinished entrance in service, and by a save or a
 * cleared secret that would leave one in service unfinished. `missing` names
 * what is lacking so the screen can point at the boxes.
 */
export class ProviderConfigIncomplete extends Schema.TaggedError<ProviderConfigIncomplete>()(
  'AUTH_PROVIDER_CONFIG_INCOMPLETE',
  { missing: Schema.Array(readinessGapSchema) },
  { httpApiStatus: 409, identifier: 'AuthProviderConfigIncomplete' },
) {}

/** no trial by that id of this entrance, tried in the session that asks and lately enough */
export class ProviderTrialNotFound extends Schema.TaggedError<ProviderTrialNotFound>()(
  'AUTH_PROVIDER_TRIAL_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'AuthProviderTrialNotFound' },
) {}

/** the platform's own entrance is administered, never deleted */
export class ProviderIsSystem extends Schema.TaggedError<ProviderIsSystem>()(
  'AUTH_PROVIDER_IS_SYSTEM',
  {},
  { httpApiStatus: 409, identifier: 'AuthProviderIsSystem' },
) {}

/**
 * The setting that says whose accounts the entrance speaks for, once it has
 * spoken for somebody: an account bound through it, or anybody let in.
 *
 * Changing it would leave every stored subject naming an account at another
 * provider, or let another server answer for the people a door that finds
 * them by their own number already let in. A binding since withdrawn counts:
 * its subject is still in the history, and a sign-in record points at it.
 * Another server is another entrance.
 */
export class ProviderIdentityNamespaceInUse extends Schema.TaggedError<ProviderIdentityNamespaceInUse>()(
  'AUTH_PROVIDER_IDENTITY_NAMESPACE_IN_USE',
  { field: Schema.String },
  { httpApiStatus: 409, identifier: 'AuthProviderIdentityNamespaceInUse' },
) {}

export const providerConstraints: Record<string, () => ProviderConflict> = {
  uq_auth_providers_tenant_code: () => new ProviderConflict(),
}

/**
 * No session of the reader's own by that id: ended already, run out, or the
 * one in hand, which is ended by signing out rather than from the list
 */
export class SessionNotFound extends Schema.TaggedError<SessionNotFound>()(
  'AUTH_SESSION_NOT_FOUND',
  {},
  { httpApiStatus: 404, identifier: 'SessionNotFound' },
) {}

/** a shared demonstration account, whose credentials nobody may change */
export class DemoAccountLocked extends Schema.TaggedError<DemoAccountLocked>()(
  'AUTH_DEMO_ACCOUNT_LOCKED',
  {},
  { httpApiStatus: 403, identifier: 'DemoAccountLocked' },
) {}
