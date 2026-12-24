import { Effect, Option } from 'effect'
import { TooManyAttempts } from '@qualy/auth-contract/session'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { BindingWritten } from '../../actions.ts'
import { actorOf } from '../audit-actor.ts'
import { db, lockTenant } from '../db.ts'
import { ChallengeInvalid, MailNotSent } from '../errors.ts'
import type { HardLimitRule } from '../limiter.ts'
import { type MailPurpose, noticeFor } from '../mail.ts'
import { doorsOf } from '../self.ts'
import { insertChallenge, openChallenge, retireChallenges, spend } from './challenges.ts'
import type { EmailDeps } from './deps.ts'
import { credentialOf, endSessions, type Person, tenantSlug } from './people.ts'

// What the parts of these flows do alike.

export const emailBasics = (deps: EmailDeps) => {
  const { withDb, mailer, audit, drivers, origins, limiter, scope } = deps

  /** the workspace a message comes from, by name, for its header */
  const workspaceOf = (tenantId: string) =>
    withDb(
      db.query((k) =>
        k.selectFrom('Tenant').select('name').where('id', '=', tenantId).executeTakeFirst(),
      ),
    ).pipe(
      Effect.map((row) => row?.name ?? null),
      Effect.orElseSucceed(() => null),
    )

  /**
   * Word to an address the account just left: after the answer, on its
   * own fiber, so a relay that fails costs the notice and never the change.
   */
  const tellLeft = (
    tenantId: string,
    purpose: 'email-changed' | 'email-changed-by-administrator',
    input: { readonly to: string; readonly locale: SupportedLocale; readonly signedOut: boolean },
  ) =>
    Effect.forkIn(
      Effect.gen(function* () {
        const slug = (yield* withDb(tenantSlug(tenantId)).pipe(Effect.orDie)).slug
        const origin = yield* origins
          .resolve({ id: tenantId, slug })
          .pipe(Effect.option, Effect.map(Option.getOrNull))
        const message = noticeFor(purpose, input.locale, {
          to: input.to,
          workspace: yield* workspaceOf(tenantId),
          origin: origin === null ? null : origin.toString(),
          signedOut: input.signedOut,
        })
        yield* mailer
          .send({ to: input.to, ...message })
          .pipe(
            Effect.catchTag('MailUnavailable', (failed) =>
              Effect.logWarning('the old address could not be told of a change').pipe(
                Effect.annotateLogs({ tenantId, reason: failed.reason }),
              ),
            ),
          )
      }).pipe(Effect.ignore),
      scope,
    ).pipe(Effect.asVoid)

  const throttle = Effect.fn('Auth.email.throttle')(function* (
    tenantId: string,
    rule: HardLimitRule,
    key: string,
  ) {
    const answer = yield* limiter.consumeHard(tenantId, rule, key)
    if (!answer.allowed) {
      return yield* new TooManyAttempts({ retryAfterSeconds: answer.retryAfterSeconds })
    }
  })

  /**
   * A link is issued only when it can be written down. Without the
   * address this deployment is reached at there is no link to mail, and
   * refusing inside the transaction undoes whatever it counted for the
   * request: no link is left open and no quota is spent on it.
   */
  const issueChallenge = (...args: Parameters<typeof insertChallenge>) =>
    origins.configured
      ? insertChallenge(...args)
      : Effect.logWarning(
          'a link was asked for, and QUALY_PUBLIC_URL is not set to write it with',
        ).pipe(Effect.andThen(Effect.fail(new MailNotSent())))

  const linkTo = Effect.fn('Auth.email.link')(function* (
    tenantId: string,
    path: string,
    fragment: Record<string, string>,
  ) {
    const slug = (yield* tenantSlug(tenantId)).slug
    const origin = yield* origins.resolve({ id: tenantId, slug }).pipe(Effect.orDie)
    const url = new URL(path, origin)
    // a fragment, which a browser does not send: the token stays out of
    // every access log and proxy between the reader and this server
    url.hash = new URLSearchParams(fragment).toString()
    return url.toString()
  })

  /** the one password way in open to this person, with its driver */
  const passwordDoor = Effect.fn('Auth.email.passwordDoor')(function* (
    tenantId: string,
    person: Person,
  ) {
    for (const door of yield* doorsOf(tenantId, person.id, person.userTypeId)) {
      const driver = (yield* drivers.forType(door.type))?.driver
      if (
        driver?.binding?.mode === 'managed' &&
        driver.resolution.mode === 'user-field' &&
        driver.resolution.field === 'email'
      ) {
        return { id: door.id, driver, binding: driver.binding }
      }
    }
    return undefined
  })

  /**
   * How this person shows it is them: the password when they hold one at
   * the password door open to them, else a code to the address they
   * proved. Undefined when neither is theirs to use.
   */
  const ownProofOf = Effect.fn('Auth.email.ownProof')(function* (tenantId: string, person: Person) {
    const door = yield* passwordDoor(tenantId, person)
    const standing =
      door === undefined ? undefined : yield* credentialOf(tenantId, person.id, door.id)
    if (door !== undefined && standing?.credentialHash != null) {
      return { method: 'password', door, credentialHash: standing.credentialHash } as const
    }
    if (person.email !== null && person.emailVerifiedAt !== null) {
      return { method: 'code', email: person.email } as const
    }
    return undefined
  })

  /** hands a message to the mailer after the link is committed; spends the link if it does not go */
  const deliver = (
    tenantId: string,
    challengeId: string,
    to: string,
    message: { readonly subject: string; readonly text: string; readonly html?: string },
  ) =>
    mailer
      .send({
        to,
        subject: message.subject,
        text: message.text,
        ...(message.html === undefined ? {} : { html: message.html }),
      })
      .pipe(
        Effect.catchTag('MailUnavailable', (failed) =>
          withDb(spend(challengeId)).pipe(
            Effect.orDie,
            Effect.andThen(Effect.fail(new MailNotSent())),
            Effect.tap(() =>
              Effect.logWarning('a link could not be mailed and was spent').pipe(
                Effect.annotateLogs({ tenantId, reason: failed.reason }),
              ),
            ),
          ),
        ),
      )

  const writeCredential = Effect.fn('Auth.email.writeCredential')(function* (
    tenantId: string,
    person: Person,
    door: { readonly id: string },
    credentialHash: string,
    keep: string | undefined,
    actor: Principal,
  ) {
    const standing = yield* credentialOf(tenantId, person.id, door.id)
    const bindingId =
      standing === undefined
        ? (yield* db.query((k) =>
            k
              .insertInto('UserAuthBinding')
              .values({
                tenantId,
                userId: person.id,
                authProviderId: door.id,
                subject: null,
                credentialHash,
              })
              .returning('id')
              .executeTakeFirstOrThrow(),
          )).id
        : (yield* db.query((k) =>
            k
              .updateTable('UserAuthBinding')
              .set({ credentialHash })
              .where('tenantId', '=', tenantId)
              .where('id', '=', standing.id)
              .returning('id')
              .executeTakeFirstOrThrow(),
          )).id
    const endedSessions = yield* endSessions(tenantId, person.id, keep)
    // a move to another address asked for in a session that just ended
    // must not outlive it in somebody's inbox
    yield* retireChallenges(tenantId, person.id, ['change'])
    yield* audit.record(BindingWritten, {
      tenantId,
      actor: yield* actorOf(tenantId, actor),
      target: { id: person.id, label: person.displayName },
      ...(person.primaryOrgNodeId === null ? {} : { organizationId: person.primaryOrgNodeId }),
      details: {
        providerId: door.id,
        bindingId,
        replaced: standing !== undefined,
        endedSessions,
      },
    })
  })

  const inLock = <A, E, R>(tenantId: string, body: Effect.Effect<A, E, R>) =>
    withDb(
      transaction(
        Effect.gen(function* () {
          yield* lockTenant(tenantId)
          return yield* body
        }),
      ),
    ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))

  /**
   * A link that would not be taken is answered before anything is locked:
   * anybody may present one, and the tenant's row is every structural
   * write's queue. Taking it up stays inside the lock, where two presented
   * at once are decided.
   */
  const unlessIssued = (tenantId: string, token: string, purpose: MailPurpose) =>
    withDb(openChallenge(token, purpose)).pipe(
      Effect.orDie,
      Effect.flatMap((open) =>
        open === undefined || open.tenantId !== tenantId
          ? Effect.fail(new ChallengeInvalid())
          : Effect.void,
      ),
    )

  return {
    workspaceOf,
    tellLeft,
    throttle,
    issueChallenge,
    linkTo,
    passwordDoor,
    ownProofOf,
    deliver,
    writeCredential,
    inLock,
    unlessIssued,
  }
}

export type EmailBasics = ReturnType<typeof emailBasics>
