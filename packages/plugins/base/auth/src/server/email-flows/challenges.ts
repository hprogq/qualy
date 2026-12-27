import { createHash, randomBytes } from 'node:crypto'
import { Effect, Redacted } from 'effect'
import { sql } from 'kysely'
import { db } from '../db.ts'
import type { MailPurpose } from '../mail.ts'

// The links and codes mailed to somebody, each good once and for a while.

const TTL: Record<MailPurpose, string> = { verify: '24 hours', change: '24 hours', reset: '1 hour' }

export const digest = (token: string) => createHash('sha256').update(token).digest('hex')

/** spends every open link of this kind the person has; a newer one is the only one that works */
export const retireChallenges = (
  tenantId: string,
  userId: string,
  purposes: readonly MailPurpose[],
) => retireChallengesOf(tenantId, [userId], purposes)

export const retireChallengesOf = (
  tenantId: string,
  userIds: readonly string[],
  purposes: readonly MailPurpose[],
) =>
  db.query((k) =>
    k
      .updateTable('UserEmailChallenge')
      .set({ consumedAt: sql<Date>`now()` })
      .where('tenantId', '=', tenantId)
      .where('userId', '=', sql<string>`any(${[...userIds]}::uuid[])`)
      .where('purpose', 'in', [...purposes])
      .where('consumedAt', 'is', null)
      .execute(),
  )

export const insertChallenge = (
  tenantId: string,
  userId: string,
  purpose: MailPurpose,
  targetEmail: string | null,
) =>
  Effect.gen(function* () {
    // A newer confirmation link replaces the older one. A reset link does
    // not: anybody may ask for one on somebody's behalf, and if each request
    // spent the last, a stranger asking every few minutes would keep the
    // owner's inbox full of links that no longer work. Every open reset link
    // is spent together once one of them sets a password.
    if (purpose !== 'reset') yield* retireChallenges(tenantId, userId, [purpose])
    const token = randomBytes(32).toString('base64url')
    const row = yield* db.query((k) =>
      k
        .insertInto('UserEmailChallenge')
        .values({
          tenantId,
          userId,
          purpose,
          targetEmail,
          tokenHash: digest(token),
          expiresAt: sql<Date>`now() + ${TTL[purpose]}::interval`,
        } as never)
        .returning('id')
        .executeTakeFirstOrThrow(),
    )
    return { id: row.id, token: Redacted.make(token) }
  })

/** takes a link up, once: only an open, unexpired one of this kind, and it is spent doing so */
export const redeemChallenge = (token: string, purpose: MailPurpose) =>
  db.query((k) =>
    k
      .updateTable('UserEmailChallenge')
      .set({ consumedAt: sql<Date>`now()` })
      .where('tokenHash', '=', digest(token))
      .where('purpose', '=', purpose)
      .where('consumedAt', 'is', null)
      .where('expiresAt', '>', sql<Date>`now()`)
      .returning(['tenantId', 'userId', 'targetEmail'])
      .executeTakeFirst(),
  )

/** the same link redeemChallenge would take, left where it is */
export const openChallenge = (token: string, purpose: MailPurpose) =>
  db.query((k) =>
    k
      .selectFrom('UserEmailChallenge')
      .select(['tenantId', 'userId'])
      .where('tokenHash', '=', digest(token))
      .where('purpose', '=', purpose)
      .where('consumedAt', 'is', null)
      .where('expiresAt', '>', sql<Date>`now()`)
      .executeTakeFirst(),
  )

export const spend = (id: string) =>
  db.query((k) =>
    k
      .updateTable('UserEmailChallenge')
      .set({ consumedAt: sql<Date>`now()` })
      .where('id', '=', id)
      .where('consumedAt', 'is', null)
      .execute(),
  )
