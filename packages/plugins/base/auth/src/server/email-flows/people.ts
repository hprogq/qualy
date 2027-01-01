import { Effect } from 'effect'
import { sql } from 'kysely'
import { db } from '../db.ts'

// Whoever a message is about: their address, their password, their sessions.

/** the person as these flows need them; live, and neither they nor their type disabled */
export const personOf = (tenantId: string, userId: string) =>
  db.query((k) =>
    k
      .selectFrom('User as u')
      .innerJoin('UserType as t', (join) =>
        join.onRef('t.tenantId', '=', 'u.tenantId').onRef('t.id', '=', 'u.userTypeId'),
      )
      .select([
        'u.id',
        'u.displayName',
        'u.email',
        'u.emailVerifiedAt',
        'u.userTypeId',
        'u.primaryOrgNodeId',
        't.isSystem',
      ])
      .where('u.tenantId', '=', tenantId)
      .where('u.id', '=', userId)
      .where('u.deletedAt', 'is', null)
      .where('u.enabled', '=', true)
      .where('t.enabled', '=', true)
      .executeTakeFirst(),
  )

export type Person = NonNullable<Effect.Success<ReturnType<typeof personOf>>>

/** whoever a forgotten-password request is about: only an address proven theirs */
export const personByVerifiedEmail = (tenantId: string, email: string) =>
  db.query((k) =>
    k
      .selectFrom('User as u')
      .innerJoin('UserType as t', (join) =>
        join.onRef('t.tenantId', '=', 'u.tenantId').onRef('t.id', '=', 'u.userTypeId'),
      )
      .select(['u.id'])
      .where('u.tenantId', '=', tenantId)
      .where('u.email', '=', email)
      .where('u.emailVerifiedAt', 'is not', null)
      .where('u.deletedAt', 'is', null)
      .where('u.enabled', '=', true)
      .where('t.enabled', '=', true)
      .executeTakeFirst(),
  )

/** the address on file is theirs: they followed what was sent to it */
export const markProven = (tenantId: string, userId: string, email: string) =>
  db.query((k) =>
    k
      .updateTable('User')
      .set({ emailVerifiedAt: sql<Date>`now()` })
      .where('tenantId', '=', tenantId)
      .where('id', '=', userId)
      .where('email', '=', email)
      .where('deletedAt', 'is', null)
      .returning('id')
      .execute(),
  )

export const emailTaken = (tenantId: string, email: string, exceptUserId: string) =>
  db.query((k) =>
    k
      .selectFrom('User')
      .select('id')
      .where('tenantId', '=', tenantId)
      .where('email', '=', email)
      .where('deletedAt', 'is', null)
      .where('id', '!=', exceptUserId)
      .executeTakeFirst(),
  )

export const tenantSlug = (tenantId: string) =>
  db.query((k) =>
    k.selectFrom('Tenant').select('slug').where('id', '=', tenantId).executeTakeFirstOrThrow(),
  )

export const credentialOf = (tenantId: string, userId: string, providerId: string) =>
  db.query((k) =>
    k
      .selectFrom('UserAuthBinding')
      .select(['id', 'credentialHash'])
      .where('tenantId', '=', tenantId)
      .where('userId', '=', userId)
      .where('authProviderId', '=', providerId)
      .where('revokedAt', 'is', null)
      .executeTakeFirst(),
  )

export const endSessions = (tenantId: string, userId: string, keep: string | undefined) =>
  db
    .query((k) => {
      let query = k
        .deleteFrom('Session')
        .where('tenantId', '=', tenantId)
        .where('userId', '=', userId)
      if (keep !== undefined) query = query.where('id', '!=', keep)
      return query.returning('id').execute()
    })
    .pipe(Effect.map((ended) => ended.length))
