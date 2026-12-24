import { Schema } from 'effect'
import { boundedInt, expectedVersion } from '@qualy/api-kit/schema'
import { EMAIL_MAX_LENGTH, normalizeEmail } from '@qualy/auth-contract/email'

// Shapes more than one part of the contract speaks in.

export const resourceStatus = Schema.Literals(['active', 'disabled'])

/** every set replacement carries the version it expected, so a concurrent edit is refused */
export const versioned = { version: expectedVersion }
export const sortOrder = boundedInt(0, 32767)

/**
 * An email address as somebody typed it: trimmed here, lower-cased where it
 * is stored. Anything the directory could not store is refused at the door.
 */
export const emailInput = Schema.Trim.check(
  Schema.isMaxLength(EMAIL_MAX_LENGTH),
  Schema.makeFilter<string>(
    (value) => normalizeEmail(value) !== null || 'must be an email address',
  ),
)

export const user = Schema.Struct({
  id: Schema.String,
  businessNo: Schema.NullOr(Schema.String),
  /** the person's one address: notices go to it, the password door signs in by it */
  email: Schema.NullOr(Schema.String),
  /** when the person proved they read it; null for an address nobody proved */
  emailVerifiedAt: Schema.NullOr(Schema.String),
  displayName: Schema.String,
  // deleted people are not read at all: deletion is final
  status: resourceStatus,
  /** what every lifecycle write must be written against */
  version: Schema.Number,
  userType: Schema.Struct({ id: Schema.String, code: Schema.String, name: Schema.String }),
  primaryOrgNode: Schema.Struct({ id: Schema.String, name: Schema.String }),
  // whether this caller may change this particular user
  manageable: Schema.Boolean,
})

// One person's security record, the same whoever reads it: the person on
// their own account, or somebody administering theirs.

/** where an attempt or a session came in, as the door is named now; null for one since deleted */
const recordDoor = Schema.NullOr(Schema.Struct({ name: Schema.String, type: Schema.String }))

/** one attempt to sign in as the person */
export const signInAttempt = Schema.Struct({
  id: Schema.String,
  occurredAt: Schema.String,
  outcome: Schema.Literals(['success', 'failure']),
  entrance: recordDoor,
  /** the attempt that opened the session the reader is using */
  current: Schema.Boolean,
  clientIp: Schema.NullOr(Schema.String),
  userAgent: Schema.NullOr(Schema.String),
})

/** a stretch of time to read within: inclusive lower and exclusive upper instants */
export const recordPeriod = {
  from: Schema.optional(Schema.String.check(Schema.isMaxLength(40))),
  to: Schema.optional(Schema.String.check(Schema.isMaxLength(40))),
}

/** one of the person's open sessions */
export const signInSession = Schema.Struct({
  id: Schema.String,
  /** the one the reader's request came in on */
  current: Schema.Boolean,
  entrance: recordDoor,
  createdAt: Schema.String,
  lastUsedAt: Schema.NullOr(Schema.String),
  expiresAt: Schema.String,
  clientIp: Schema.NullOr(Schema.String),
  userAgent: Schema.NullOr(Schema.String),
})
