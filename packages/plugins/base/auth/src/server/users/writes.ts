import { Effect } from 'effect'
import { sql } from 'kysely'
import { normalizeEmail } from '@qualy/auth-contract/email'
import { db } from '../db.ts'

// What changes about a person, one statement each.

/**
 * The stored spelling of an address the api already checked.
 *
 * The contract refuses anything `normalizeEmail` cannot read, so an address
 * that fails here reached the service some other way; that is a defect in
 * the caller, not an answer for the person typing.
 */
export const storedEmail = (raw: string | null): Effect.Effect<string | null> => {
  if (raw === null) return Effect.succeed(null)
  const email = normalizeEmail(raw)
  return email === null
    ? Effect.die(new Error('an email address reached the directory without passing the contract'))
    : Effect.succeed(email)
}

export const insertUser = (input: {
  tenantId: string
  displayName: string
  userTypeId: string
  primaryOrgNodeId: string
  businessNo: string | null
  email?: string | null
}) => db.query((k) => k.insertInto('User').values(input).returning('id').executeTakeFirstOrThrow())

// every lifecycle write bumps the version, so a stale-read edit is refused
const bump = { version: sql<number>`version + 1`, updatedAt: sql<Date>`now()` }

export const updateUser = (
  tenantId: string,
  userId: string,
  fields: {
    displayName?: string
    userTypeId?: string
    businessNo?: string | null
    email?: string | null
  },
) =>
  db.query((k) =>
    k
      .updateTable('User')
      .set({
        ...(fields.displayName === undefined ? {} : { displayName: fields.displayName }),
        ...(fields.userTypeId === undefined ? {} : { userTypeId: fields.userTypeId }),
        ...(fields.businessNo === undefined ? {} : { businessNo: fields.businessNo }),
        // a new address is an unproved one, whoever typed it
        ...(fields.email === undefined ? {} : { email: fields.email, emailVerifiedAt: null }),
        ...bump,
      })
      .where('tenantId', '=', tenantId)
      .where('id', '=', userId)
      .execute(),
  )

export const setUserPlacement = (tenantId: string, userId: string, primaryOrgNodeId: string) =>
  db.query((k) =>
    k
      .updateTable('User')
      .set({ primaryOrgNodeId, ...bump })
      .where('tenantId', '=', tenantId)
      .where('id', '=', userId)
      .execute(),
  )

export const setUserEnabled = (tenantId: string, userId: string, enabled: boolean) =>
  db.query((k) =>
    k
      .updateTable('User')
      .set({ enabled, ...bump })
      .where('tenantId', '=', tenantId)
      .where('id', '=', userId)
      .execute(),
  )

/** the person leaves for good; the row stays, because history names it */
export const markUserDeleted = (tenantId: string, userId: string) =>
  db.query((k) =>
    k
      .updateTable('User')
      .set({ deletedAt: sql<Date>`now()`, enabled: false, ...bump })
      .where('tenantId', '=', tenantId)
      .where('id', '=', userId)
      .execute(),
  )
