import { Effect, Redacted } from 'effect'
import { sql } from 'kysely'
import { normalizeEmail } from '@qualy/auth-contract/email'
import { SystemAccountRefused, type SystemAccounts } from '@qualy/auth-contract/system-account'
import { transaction, type QueryFailed } from '@qualy/plugin-database/server'
import { render, text, type Text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import { defaultLocale } from '@qualy/i18n-contract'
import type * as M from '#messages'
import { LOCAL_PROVIDER_CODE, RESET_PASSWORD_PATH, SYSTEM_ACCOUNT_USER_TYPE } from '../constants.ts'
import { db, lockTenant } from './db.ts'
import type { EmailBasics } from './email-flows/basics.ts'
import { ACTIVATION_HOURS, retireChallenges } from './email-flows/challenges.ts'
import type { EmailDeps } from './email-flows/deps.ts'
import { emailTaken, endSessions, personOf } from './email-flows/people.ts'
import type { MailNotSent } from './errors.ts'
import { mailFor } from './mail.ts'
import { recoveryDoorTypes } from './recovery.ts'

// The account an institution begins with (@qualy/auth-contract/system-account):
// made with it, found again, handed to somebody else, and let in by a link.

const m = messageRefs<typeof M>(import.meta.url)
/** what is written into a new institution; whoever administers it may call it something else */
const named = (said: Text) => render(said, { locale: defaultLocale })

const refuse = (reason: SystemAccountRefused['reason']) =>
  Effect.fail(new SystemAccountRefused({ reason }))

/** the account, whichever state it is in; the oldest where there should only be one */
const accountOf = (tenantId: string) =>
  db.query((k) =>
    k
      .selectFrom('User as u')
      .innerJoin('UserType as t', (join) =>
        join.onRef('t.tenantId', '=', 'u.tenantId').onRef('t.id', '=', 'u.userTypeId'),
      )
      .select((eb) => [
        'u.id',
        'u.displayName',
        'u.email',
        eb
          .selectFrom('UserAuthBinding as b')
          .innerJoin('AuthProvider as p', 'p.id', 'b.authProviderId')
          .select((q) => q.fn.countAll<string>().as('n'))
          .whereRef('b.tenantId', '=', 'u.tenantId')
          .whereRef('b.userId', '=', 'u.id')
          .where('b.revokedAt', 'is', null)
          .where('b.credentialHash', 'is not', null)
          .where('p.isSystem', '=', true)
          .where('p.deletedAt', 'is', null)
          .as('passwords'),
        eb
          .selectFrom('SignInEvent as e')
          .select((q) => q.fn.max('e.occurredAt').as('at'))
          .whereRef('e.tenantId', '=', 'u.tenantId')
          .whereRef('e.userId', '=', 'u.id')
          .where('e.outcome', '=', 'success')
          .as('lastSignInAt'),
      ])
      .where('u.tenantId', '=', tenantId)
      .where('t.code', '=', SYSTEM_ACCOUNT_USER_TYPE)
      .where('t.isSystem', '=', true)
      .where('u.deletedAt', 'is', null)
      .orderBy('u.createdAt')
      .orderBy('u.id')
      .limit(1)
      .executeTakeFirst(),
  )

export const makeSystemAccounts = (
  { withDb, drivers, mailer, origins }: EmailDeps,
  { workspaceOf, issueChallenge, linkTo }: EmailBasics,
): SystemAccounts['Service'] => {
  /** in the caller's transaction or one of its own, with the institution's row held either way */
  const held = <A, R>(
    tenantId: string,
    body: Effect.Effect<A, SystemAccountRefused | MailNotSent | QueryFailed, R>,
  ) =>
    withDb(transaction(Effect.andThen(lockTenant(tenantId), body))).pipe(
      Effect.catchTags({
        QueryFailed: (error) => Effect.die(error),
        // what the links say when this deployment has no address to write one with
        AUTH_MAIL_NOT_SENT: () => refuse('no-address'),
      }),
    )

  /** the account somebody could set a password for now, and the address to write a link with */
  const reachable = Effect.fnUntraced(function* (tenantId: string) {
    const account = yield* accountOf(tenantId)
    const person = account && (yield* personOf(tenantId, account.id))
    if (!person || person.email === null) return yield* refuse('missing')
    const { slug } = yield* db.query((k) =>
      k.selectFrom('Tenant').select('slug').where('id', '=', tenantId).executeTakeFirstOrThrow(),
    )
    // written only where it leads somewhere: asked before the link is made
    yield* origins
      .resolve({ id: tenantId, slug })
      .pipe(Effect.catchTag('PublicOriginUnavailable', () => refuse('no-address')))
    return { ...person, email: person.email }
  })

  const issue = (tenantId: string, userId: string, email: string | null) =>
    Effect.gen(function* () {
      const issued = yield* issueChallenge(tenantId, userId, 'activate', email)
      const url = yield* linkTo(tenantId, RESET_PASSWORD_PATH, {
        token: Redacted.value(issued.token),
        // the page says it is the first one, also once the link works no more
        first: '1',
      })
      return { id: issued.id, url }
    })

  return {
    open: Effect.fn('Auth.systemAccount.open')(function* (tenantId, account) {
      const email = normalizeEmail(account.email)
      if (email === null) return yield* refuse('email-malformed')
      const [type] = recoveryDoorTypes(yield* drivers.all)
      if (type === undefined) return yield* refuse('no-door')
      return yield* held(
        tenantId,
        Effect.gen(function* () {
          const kind = yield* db.query((k) =>
            k
              .insertInto('UserType')
              .values({
                tenantId,
                code: SYSTEM_ACCOUNT_USER_TYPE,
                name: named(text(m.provision_systemAccount)),
                sortOrder: 0,
                isSystem: true,
                enabled: true,
                // pinned to the root by rule, so no list of places is kept of it
                placementMode: 'unrestricted',
              })
              .returning('id')
              .executeTakeFirstOrThrow(),
          )
          yield* db.query((k) =>
            k
              .insertInto('AuthProvider')
              .values({
                tenantId,
                code: LOCAL_PROVIDER_CODE,
                type,
                name: named(text(m.provision_passwordDoor)),
                // the only way in there is, and not one of the others
                prominence: 'primary',
                isSystem: true,
                enabled: true,
              })
              .execute(),
          )
          const user = yield* db.query((k) =>
            k
              .insertInto('User')
              .values({
                tenantId,
                displayName: account.displayName,
                userTypeId: kind.id,
                primaryOrgNodeId: account.rootNodeId,
                email,
              })
              .returning('id')
              .executeTakeFirstOrThrow(),
          )
          return { userId: user.id }
        }),
      )
    }),

    find: Effect.fn('Auth.systemAccount.find')(function* (tenantId) {
      const row = yield* withDb(accountOf(tenantId)).pipe(Effect.orDie)
      if (row === undefined) return null
      return {
        id: row.id,
        displayName: row.displayName,
        email: row.email,
        ready: row.email !== null && Number(row.passwords) > 0,
        lastSignInAt: row.lastSignInAt === null ? null : new Date(row.lastSignInAt),
      }
    }),

    moveTo: Effect.fn('Auth.systemAccount.moveTo')(function* (tenantId, asked) {
      const email = normalizeEmail(asked)
      if (email === null) return yield* refuse('email-malformed')
      yield* held(
        tenantId,
        Effect.gen(function* () {
          const account = yield* accountOf(tenantId)
          if (account === undefined) return yield* refuse('missing')
          if (yield* emailTaken(tenantId, email, account.id)) return yield* refuse('email-taken')
          yield* db.query((k) =>
            k
              .updateTable('User')
              .set((eb) => ({
                email,
                emailVerifiedAt: null,
                version: eb('version', '+', 1),
                updatedAt: sql<Date>`now()`,
              }))
              .where('tenantId', '=', tenantId)
              .where('id', '=', account.id)
              .execute(),
          )
          yield* db.query((k) =>
            k
              .updateTable('UserAuthBinding')
              .set({ revokedAt: sql<Date>`now()` })
              .where('tenantId', '=', tenantId)
              .where('userId', '=', account.id)
              .where('revokedAt', 'is', null)
              .execute(),
          )
          yield* retireChallenges(tenantId, account.id, ['activate', 'reset', 'verify', 'change'])
          yield* endSessions(tenantId, account.id, undefined)
        }),
      )
    }),

    link: Effect.fn('Auth.systemAccount.link')(function* (tenantId) {
      return yield* held(
        tenantId,
        Effect.gen(function* () {
          const person = yield* reachable(tenantId)
          yield* retireChallenges(tenantId, person.id, ['activate'])
          // handed over by somebody, it proves nothing of who is at the address
          const { url } = yield* issue(tenantId, person.id, null)
          return { url, until: new Date(Date.now() + ACTIVATION_HOURS * 3_600_000) }
        }),
      )
    }),

    mail: Effect.fn('Auth.systemAccount.mail')(function* (tenantId, locale) {
      const { to, id, url } = yield* held(
        tenantId,
        Effect.gen(function* () {
          const person = yield* reachable(tenantId)
          return {
            to: person.email,
            ...(yield* issue(tenantId, person.id, person.email)),
          }
        }),
      )
      const workspace = yield* workspaceOf(tenantId)
      yield* mailer.send({ to, ...mailFor('activate', locale, url, { to, workspace }) }).pipe(
        Effect.catchTag('MailUnavailable', () =>
          withDb(
            db.query((k) =>
              k
                .updateTable('UserEmailChallenge')
                .set({ consumedAt: sql<Date>`now()` })
                .where('id', '=', id)
                .execute(),
            ),
          ).pipe(Effect.orDie, Effect.andThen(refuse('mail-not-sent'))),
        ),
      )
      return { to }
    }),

    untouched: Effect.fn('Auth.systemAccount.untouched')(function* (tenantId) {
      const row = yield* withDb(
        db.query((k) =>
          k
            .selectNoFrom((eb) => [
              // whoever was ever there, those who were taken out again included
              eb
                .exists(
                  eb
                    .selectFrom('User as u')
                    .innerJoin('UserType as t', 't.id', 'u.userTypeId')
                    .select('u.id')
                    .where('u.tenantId', '=', tenantId)
                    .where('t.isSystem', '=', false),
                )
                .as('people'),
              eb
                .exists(
                  eb
                    .selectFrom('SignInEvent as e')
                    .select('e.id')
                    .where('e.tenantId', '=', tenantId)
                    .where('e.outcome', '=', 'success'),
                )
                .as('signIns'),
            ])
            .executeTakeFirstOrThrow(),
        ),
      ).pipe(Effect.orDie)
      return !row.people && !row.signIns
    }),

    signEverybodyOut: Effect.fn('Auth.systemAccount.signEverybodyOut')(function* (tenantId) {
      const ended = yield* withDb(
        db.query((k) =>
          k.deleteFrom('Session').where('tenantId', '=', tenantId).returning('id').execute(),
        ),
      ).pipe(Effect.orDie)
      return ended.length
    }),
  }
}
