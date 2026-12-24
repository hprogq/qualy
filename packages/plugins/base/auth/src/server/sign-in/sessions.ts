import { Effect } from 'effect'
import { sql } from 'kysely'
import type { SignInDevice } from '@qualy/auth-contract/device'
import type { SignedInUser } from '@qualy/auth-contract/login'
import { db } from '../db.ts'

// A session, and who it is signed in as.

/** whether this session, still alive, is the one the presented token opens */
export const sessionHeldBy = (tenantId: string, sessionId: string, tokenHash: string) =>
  db
    .query((k) =>
      k
        .selectFrom('Session')
        .select('id')
        .where('tenantId', '=', tenantId)
        .where('id', '=', sessionId)
        .where('tokenHash', '=', tokenHash)
        .where('expiresAt', '>', sql<Date>`now()`)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

export const insertGrant = (input: {
  tenantId: string
  sessionId: string
  providerId: string
  kind: string
  sealed: string
  expiresAt: Date | undefined
  replace?: boolean
}) =>
  db.query((k) => {
    const insert = k.insertInto('SessionAuthGrant').values({
      tenantId: input.tenantId,
      sessionId: input.sessionId,
      authProviderId: input.providerId,
      kind: input.kind,
      stateSealed: input.sealed,
      expiresAt: input.expiresAt ?? null,
    })
    return (
      input.replace
        ? insert.onConflict((conflict) =>
            conflict
              .columns(['tenantId', 'sessionId', 'authProviderId', 'kind'])
              .doUpdateSet({ stateSealed: input.sealed, expiresAt: input.expiresAt ?? null }),
          )
        : insert
    ).execute()
  })

/**
 * The person behind a session, with everything a shell renders.
 *
 * The liveness of the user, their type and their tenant is part of the
 * predicate: a row that survives disabling would let a session outlive the
 * account it belongs to.
 */
export const signedInUser = (tenantId: string, userId: string) =>
  db.query((k) =>
    k
      .selectFrom('User as u')
      .innerJoin('UserType as t', (join) =>
        join.onRef('t.tenantId', '=', 'u.tenantId').onRef('t.id', '=', 'u.userTypeId'),
      )
      .innerJoin('OrgNode as n', (join) =>
        join.onRef('n.tenantId', '=', 'u.tenantId').onRef('n.id', '=', 'u.primaryOrgNodeId'),
      )
      .innerJoin('OrgType as ot', (join) =>
        join.onRef('ot.tenantId', '=', 'n.tenantId').onRef('ot.id', '=', 'n.orgTypeId'),
      )
      .innerJoin('Tenant as e', 'e.id', 'u.tenantId')
      .where('u.tenantId', '=', tenantId)
      .where('u.id', '=', userId)
      .where('u.enabled', '=', true)
      .where('t.enabled', '=', true)
      .where('e.enabled', '=', true)
      .where((eb) =>
        eb.or([eb('e.expiresAt', 'is', null), eb('e.expiresAt', '>', sql<Date>`now()`)]),
      )
      .select([
        'u.id',
        'u.displayName',
        'u.businessNo',
        't.id as userTypeId',
        't.code as userTypeCode',
        't.name as userTypeName',
        'n.id as orgNodeId',
        'n.name as orgNodeName',
        sql<string>`n.path`.as('orgNodePath'),
        'ot.id as orgTypeId',
        'ot.name as orgTypeName',
        'e.id as tenantId',
        'e.slug as tenantSlug',
        'e.name as tenantName',
      ])
      .executeTakeFirst(),
  )

export const insertSession = (input: {
  tenantId: string
  userId: string
  authProviderId: string
  authBindingId: string | undefined
  tokenHash: string
  ttlSeconds: number
  device: SignInDevice
  loginIp?: string
  userAgent?: string
}) =>
  db.query((k) =>
    k
      .insertInto('Session')
      .values({
        tenantId: input.tenantId,
        userId: input.userId,
        authProviderId: input.authProviderId,
        authBindingId: input.authBindingId ?? null,
        tokenHash: input.tokenHash,
        expiresAt: sql<Date>`now() + make_interval(secs => ${input.ttlSeconds})`,
        device: input.device,
        loginIp: input.loginIp ?? null,
        userAgent: input.userAgent ?? null,
      })
      .returning('id')
      .executeTakeFirstOrThrow(),
  )

/**
 * Signing out, by the token the caller presented.
 *
 * The token is the scope: it identifies exactly one session, so there is
 * nothing wider to accidentally delete. Signing out is the one thing a caller
 * can do without a resolved principal, which is why it cannot go through the
 * principal to find its row.
 */
export const revokeSessionByToken = (tokenHash: string) =>
  db.query((k) => k.deleteFrom('Session').where('tokenHash', '=', tokenHash).execute())

/** the standing itself: every ancestor of the node, root first, node last */
export const lineageOf = (tenantId: string, path: string) =>
  db.query((k) =>
    k
      .selectFrom('OrgNode as n')
      .innerJoin('OrgType as t', (join) =>
        join.onRef('t.tenantId', '=', 'n.tenantId').onRef('t.id', '=', 'n.orgTypeId'),
      )
      .select(['n.id', 'n.name', 't.name as typeName'])
      .where('n.tenantId', '=', tenantId)
      .where(sql<boolean>`n.path @> ${path}::ltree`)
      .orderBy('n.depth')
      .execute(),
  )

type SignedInRow = NonNullable<Effect.Success<ReturnType<typeof signedInUser>>>

export const toSignedInUser = (
  row: SignedInRow,
  lineage: readonly { id: string; name: string; typeName: string }[],
): SignedInUser => ({
  id: row.id,
  displayName: row.displayName,
  businessNo: row.businessNo,
  userType: { id: row.userTypeId, code: row.userTypeCode, name: row.userTypeName },
  primaryOrgNode: {
    id: row.orgNodeId,
    name: row.orgNodeName,
    orgType: { id: row.orgTypeId, name: row.orgTypeName },
    lineage,
  },
  tenant: { id: row.tenantId, slug: row.tenantSlug, name: row.tenantName },
})
