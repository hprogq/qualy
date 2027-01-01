import { createHash, randomBytes } from 'node:crypto'
import { Effect, Redacted } from 'effect'
import { sql } from 'kysely'
import { db } from '../db.ts'
import type { MailPurpose } from '../mail.ts'

// The links and codes mailed to somebody, each good once and for a while.

/**
 * How long the link for a first password works: it is handed over by somebody,
 * to somebody who may only look at it on the next working day.
 */
export const ACTIVATION_HOURS = 72

const TTL: Record<MailPurpose, string> = {
  verify: '24 hours',
  change: '24 hours',
  reset: '1 hour',
  activate: `${ACTIVATION_HOURS} hours`,
}

/** the links a password is set through: a forgotten one's, and the first one's */
export const PASSWORD_LINKS = ['reset', 'activate'] as const satisfies readonly MailPurpose[]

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
    // is spent together once one of them sets a password. A first password's
    // link may be handed over and mailed, and either is good.
    if (purpose !== 'reset' && purpose !== 'activate')
      yield* retireChallenges(tenantId, userId, [purpose])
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

const either = (purpose: MailPurpose | readonly MailPurpose[]) =>
  typeof purpose === 'string' ? [purpose] : [...purpose]

/** takes a link up, once: only an open, unexpired one of this kind, and it is spent doing so */
export const redeemChallenge = (token: string, purpose: MailPurpose | readonly MailPurpose[]) =>
  db.query((k) =>
    k
      .updateTable('UserEmailChallenge')
      .set({ consumedAt: sql<Date>`now()` })
      .where('tokenHash', '=', digest(token))
      .where('purpose', 'in', either(purpose))
      .where('consumedAt', 'is', null)
      .where('expiresAt', '>', sql<Date>`now()`)
      .returning(['tenantId', 'userId', 'targetEmail', 'purpose'])
      .executeTakeFirst(),
  )

/** the same link redeemChallenge would take, left where it is */
export const openChallenge = (token: string, purpose: MailPurpose | readonly MailPurpose[]) =>
  db.query((k) =>
    k
      .selectFrom('UserEmailChallenge')
      .select(['tenantId', 'userId', 'targetEmail', 'purpose'])
      .where('tokenHash', '=', digest(token))
      .where('purpose', 'in', either(purpose))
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
