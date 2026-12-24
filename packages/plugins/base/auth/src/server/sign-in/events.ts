import { Effect } from 'effect'
import { sql } from 'kysely'
import type { SignInFailureReason } from '@qualy/auth-contract/login'
import { boundedCounter } from '@qualy/telemetry/metrics'
import { db } from '../db.ts'

// What is kept of every attempt, and what counts against an entrance.

/** the failures that are a credential being wrong, rather than an account or a server saying no */
export const CREDENTIAL_FAILURES: ReadonlySet<SignInFailureReason> = new Set([
  'invalid-credentials',
  'user-not-found',
  'binding-not-found',
])

/**
 * Password attempts whose address could not be read. A deployment where this
 * is ever more than a trickle has a proxy or forwarding chain to look at.
 */
export const unknownAddressCount = boundedCounter('qualy.auth.sign_in.unknown_address', {})

export const signInCount = boundedCounter('qualy.auth.sign_in', {
  outcome: ['success', 'failure'],
  provider_type: ['local', 'oauth', 'cas'],
})

/**
 * Why a proven user still may not come in, spelled out for the record.
 *
 * The sign-in predicate deliberately answers one merged "no"; this reads the
 * pieces back apart, on the rare refused path only, because the event's whole
 * value is precision the wire answer must not have.
 */
export const classifyUnusable = (tenantId: string, userId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('User as u')
        .leftJoin('UserType as t', (join) =>
          join.onRef('t.tenantId', '=', 'u.tenantId').onRef('t.id', '=', 'u.userTypeId'),
        )
        .innerJoin('Tenant as e', 'e.id', 'u.tenantId')
        .select((eb) => [
          'u.enabled as userEnabled',
          'u.deletedAt',
          't.enabled as typeEnabled',
          sql<boolean>`
            ${eb.ref('e.enabled')}
            and (${eb.ref('e.expiresAt')} is null or ${eb.ref('e.expiresAt')} > now())
          `.as('tenantUsable'),
        ])
        .where('u.tenantId', '=', tenantId)
        .where('u.id', '=', userId)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row): SignInFailureReason => {
        if (!row) return 'user-not-found'
        if (row.deletedAt !== null) return 'user-deleted'
        if (!row.userEnabled) return 'user-disabled'
        if (row.typeEnabled === false) return 'user-type-disabled'
        if (!row.tenantUsable) return 'tenant-disabled'
        // every piece looks fine in isolation; the merged predicate saw
        // something this one did not, and an inexact record beats a defect
        return 'user-not-found'
      }),
    )

export const insertSignInEvent = (input: {
  tenantId: string
  providerId: string
  providerType: string
  providerCode: string
  userId?: string
  bindingId?: string
  outcome: 'success' | 'failure'
  reasonCode?: string
  sessionId?: string
  requestId?: string
  traceId?: string
  clientIp?: string
  userAgent?: string
}) =>
  db.query((k) =>
    k
      .insertInto('SignInEvent')
      .values({
        tenantId: input.tenantId,
        providerId: input.providerId,
        providerType: input.providerType,
        providerCode: input.providerCode,
        userId: input.userId ?? null,
        bindingId: input.bindingId ?? null,
        outcome: input.outcome,
        reasonCode: input.reasonCode ?? null,
        sessionId: input.sessionId ?? null,
        requestId: input.requestId ?? null,
        traceId: input.traceId ?? null,
        clientIp: input.clientIp ?? null,
        userAgent: input.userAgent ?? null,
      })
      .execute(),
  )
