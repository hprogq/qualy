import { Clock, Effect, Option, Redacted, Schema } from 'effect'
import type { HttpServerRequest } from 'effect/http/HttpServerRequest'
import type { LoginSessionsShape, SecretChecks } from '@qualy/auth-contract/login'
import { TooManyAttempts } from '@qualy/auth-contract/session'
import { SignInFlowRejected } from '@qualy/auth-contract/sign-in-failure'
import { transaction } from '@qualy/plugin-database/server'
import type { SecretRef } from '@qualy/plugin-secrets/plugin'
import { lockTenant } from '../db.ts'
import { digest } from '../email-flows/challenges.ts'
import { personOf } from '../email-flows/people.ts'
import { AuthBindingCredentialInvalid, CredentialUnchanged } from '../errors.ts'
import { HARD_LIMITS } from '../limiter.ts'
import { makeWriteOwnCredential } from '../own-credential.ts'
import { secretSubjectOf } from '../secret-subject.ts'
import type { SignInBasics } from './basics.ts'
import type { SignInDeps } from './deps.ts'
import { currentProofBinding, providerById } from './doors.ts'
import { classifyUnusable } from './events.ts'

// A credential somebody else set for one sign-in, and the person's own that
// takes its place.
//
// The door that proves such a credential is handed a ticket rather than a
// session. The ticket names the binding and the credential that was proven,
// sealed under the deployment's key, and nothing is written down for it: it
// runs out in a few minutes, and once the credential is replaced - with this
// ticket, by an administrator, through a mailed link - it names one that is
// no longer there.

/** long enough to think of a password, too short to be worth keeping */
const TICKET_MS = 10 * 60_000

const Ticket = Schema.Struct({
  providerId: Schema.String,
  userId: Schema.String,
  bindingId: Schema.String,
  /** which credential was proven, by its digest's digest */
  credential: Schema.String,
  until: Schema.Number,
})
const encodeTicket = Schema.encodeSync(Schema.fromJsonString(Ticket))
const decodeTicket = Schema.decodeUnknownOption(Schema.fromJsonString(Ticket))

const ticketRef = (tenantId: string): SecretRef => ({
  tenantId,
  ownerKind: 'auth-renewal',
  ownerId: tenantId,
  key: 'ticket',
})

interface RenewalInput {
  readonly ticket: string
  readonly secret: string
}

export interface Renewing extends Pick<LoginSessionsShape, 'beginRenewal'> {
  /** the checks the credential a ticket would set is held to, while it is typed */
  readonly assessRenewal: (
    input: RenewalInput,
  ) => Effect.Effect<SecretChecks, SignInFlowRejected | TooManyAttempts>
  /** puts the person's own credential in place and signs them in with it */
  readonly renew: (
    input: RenewalInput,
  ) => Effect.Effect<
    void,
    SignInFlowRejected | AuthBindingCredentialInvalid | CredentialUnchanged | TooManyAttempts,
    HttpServerRequest
  >
}

export const makeRenewing = (
  { audit, drivers, limiter, secrets }: SignInDeps,
  { bound, defaultTenant, loadUser, record }: SignInBasics,
  { completeLogin }: Pick<LoginSessionsShape, 'completeLogin'>,
): Renewing => {
  const writeOwn = makeWriteOwnCredential(audit)

  /** what a ticket is for, while it is good for anything */
  const opened = Effect.fn('Auth.signIn.openRenewal')(
    function* (ticket: string) {
      const tenant = yield* defaultTenant()
      if (tenant === undefined) return yield* new SignInFlowRejected()
      const tenantId = tenant.id
      const said = yield* secrets
        .open(ticketRef(tenantId), ticket)
        .pipe(Effect.catchTag('SecretUnreadable', () => new SignInFlowRejected()))
      const told = Option.getOrUndefined(decodeTicket(Redacted.value(said)))
      if (told === undefined || told.until <= (yield* Clock.currentTimeMillis)) {
        return yield* new SignInFlowRejected()
      }
      const { providerId, userId, bindingId } = told
      const standing = yield* currentProofBinding({ tenantId, providerId, userId, bindingId })
      if (
        standing === undefined ||
        !standing.temporary ||
        standing.credentialHash === null ||
        digest(standing.credentialHash) !== told.credential
      ) {
        return yield* new SignInFlowRejected()
      }
      const provider = yield* providerById(tenantId, providerId)
      const managed =
        provider === undefined ? undefined : (yield* drivers.forType(provider.type))?.driver.binding
      if (managed?.mode !== 'managed') return yield* new SignInFlowRejected()
      // each is a guess estimate, and a digest at the end: counted as one
      // judged through a mailed link is
      const judged = yield* limiter.consumeHard(
        tenantId,
        HARD_LIMITS.passwordAssessment,
        `renewal:${userId}`,
      )
      if (!judged.allowed) {
        return yield* new TooManyAttempts({ retryAfterSeconds: judged.retryAfterSeconds })
      }
      const { credentialHash } = standing
      return { tenantId, providerId, userId, bindingId, credentialHash, managed }
    },
    Effect.catchTag('QueryFailed', Effect.die),
  )

  return {
    beginRenewal: bound(
      Effect.fn('Auth.signIn.beginRenewal')(function* (input) {
        const { tenantId, providerId, userId, bindingId, credentialHash } = input
        // an account that may not come in is told so now, by the same answer
        // a wrong password gets, and not after a password was thought of
        if ((yield* loadUser(tenantId, userId)) === undefined) {
          yield* record(
            { tenantId, providerId },
            {
              outcome: 'failure',
              reason: yield* classifyUnusable(tenantId, userId).pipe(Effect.orDie),
              userId,
              bindingId,
            },
          )
          return undefined
        }
        return Redacted.make(
          yield* secrets.seal(
            ticketRef(tenantId),
            Redacted.make(
              encodeTicket({
                providerId,
                userId,
                bindingId,
                credential: digest(credentialHash),
                until: (yield* Clock.currentTimeMillis) + TICKET_MS,
              }),
            ),
          ),
        )
      }),
    ),

    assessRenewal: bound(
      Effect.fn('Auth.signIn.assessRenewal')(function* ({ ticket, secret }) {
        const { tenantId, userId, managed } = yield* opened(ticket)
        const subject = yield* secretSubjectOf(tenantId, userId).pipe(Effect.orDie)
        return yield* managed.assess({ secret, subject })
      }),
    ),

    renew: bound(
      Effect.fn('Auth.signIn.renew')(function* ({ ticket, secret }) {
        const { managed, credentialHash: set, ...proven } = yield* opened(ticket)
        const { tenantId, providerId, userId, bindingId } = proven
        // the one it replaces is known to whoever set it
        if (yield* managed.verify({ secret, credentialHash: set })) {
          return yield* new CredentialUnchanged()
        }
        const prepared = yield* managed.prepare({
          secret,
          subject: yield* secretSubjectOf(tenantId, userId).pipe(Effect.orDie),
        })
        if (!prepared.ok)
          return yield* new AuthBindingCredentialInvalid({ checks: prepared.checks })
        // The digests are worked out before anything is locked; whether the
        // ticket still names what stands there is asked again inside.
        yield* transaction(
          Effect.gen(function* () {
            yield* lockTenant(tenantId)
            const standing = yield* currentProofBinding(proven)
            if (standing?.temporary !== true || standing.credentialHash !== set) {
              return yield* new SignInFlowRejected()
            }
            const person = yield* personOf(tenantId, userId)
            if (person === undefined) return yield* new SignInFlowRejected()
            yield* writeOwn(
              tenantId,
              person,
              { id: providerId },
              prepared.credentialHash,
              undefined,
              { tenantId, userId, sessionId: '' },
            )
          }),
        ).pipe(Effect.catchTag('QueryFailed', Effect.die))
        const user = yield* completeLogin({
          tenantId,
          providerId,
          userId,
          bindingId,
          bindingCredentialHash: prepared.credentialHash,
          // both passwords were typed just now
          present: true,
        })
        // the door closed or the account was disabled meanwhile: recorded, and
        // the next sign-in says what any other would be told
        if (user === undefined) return yield* new SignInFlowRejected()
      }),
    ),
  }
}
