import { Effect } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'
import { encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { requestLocale } from '@qualy/api-kit/locale'
import { cursorUnusable, pageNumber, pageSize } from '@qualy/api-kit/schema'
import { CurrentUser } from '@qualy/auth-contract/session'
import { renderTexts } from '@qualy/text'
import { EmailFlows } from '../email-flows.ts'
import { Iam } from '../index.ts'
import { SignIn } from '../sign-in.ts'
import { local } from './handler.ts'
import {
  bindingView,
  instant,
  numberedPageSize,
  periodOf,
  SELF_PAGE_SIZE,
  sessionItem,
  signInItem,
} from './wire.ts'

// One's own account.

/**
 * The reader's own account. No permission is asked beyond the session: every
 * answer is about the principal, and nothing here can name anybody else.
 */
export const selfApiHandlers = HttpApiBuilder.group(local, 'self', (handlers) =>
  handlers
    .handle(
      'getSelf',
      Effect.fn('iam.getSelf.handler')(function* () {
        const iam = yield* Iam
        return yield* iam.self.profile(yield* CurrentUser)
      }),
    )
    .handle(
      'listSelfEntrances',
      Effect.fn('iam.listSelfEntrances.handler')(function* () {
        const iam = yield* Iam
        const found = yield* iam.self.entrances(yield* CurrentUser)
        const locale = yield* requestLocale
        return renderTexts(
          {
            entrances: found.map((entrance) => ({
              ...entrance,
              binding: bindingView(entrance.binding),
              lastSignInAt: instant(entrance.lastSignInAt),
              bound:
                entrance.bound === null
                  ? null
                  : {
                      ...entrance.bound,
                      boundAt: instant(entrance.bound.boundAt) ?? '',
                      lastUsedAt: instant(entrance.bound.lastUsedAt),
                    },
            })),
          },
          { locale },
        )
      }),
    )
    .handle(
      'deleteSelfAuthBinding',
      Effect.fn('iam.deleteSelfAuthBinding.handler')(function* ({ params }) {
        const iam = yield* Iam
        const signIn = yield* SignIn
        const answer = yield* iam.self.unbind(yield* CurrentUser, params.providerId)
        // the session this came from signed in through what was let go: it
        // has ended, and the cookie that named it goes too
        if (answer.signedOut) yield* signIn.endSession()
        return answer
      }),
    )
    .handle(
      'createSelfEmailVerification',
      Effect.fn('iam.createSelfEmailVerification.handler')(function* () {
        const flows = yield* EmailFlows
        return yield* flows.requestVerification(yield* CurrentUser, yield* requestLocale)
      }),
    )
    .handle(
      'createSelfEmailChange',
      Effect.fn('iam.createSelfEmailChange.handler')(function* ({ payload }) {
        const flows = yield* EmailFlows
        yield* flows.requestChange(yield* CurrentUser, {
          newEmail: payload.newEmail,
          locale: yield* requestLocale,
        })
        return { ok: true as const }
      }),
    )
    .handle(
      'createSelfPasswordAssessment',
      Effect.fn('iam.createSelfPasswordAssessment.handler')(function* ({ payload }) {
        const flows = yield* EmailFlows
        return { checks: yield* flows.assessPassword(yield* CurrentUser, payload) }
      }),
    )
    .handle(
      'putSelfPassword',
      Effect.fn('iam.putSelfPassword.handler')(function* ({ payload }) {
        const flows = yield* EmailFlows
        yield* flows.setPassword(yield* CurrentUser, {
          newPassword: payload.newPassword,
          ...(payload.currentPassword === undefined
            ? {}
            : { currentPassword: payload.currentPassword }),
        })
        return { ok: true as const }
      }),
    )
    .handle(
      'getSelfReauthentication',
      Effect.fn('iam.getSelfReauthentication.handler')(function* () {
        const iam = yield* Iam
        const found = yield* iam.self.reauthentication(yield* CurrentUser)
        return { ...found, until: instant(found.until) }
      }),
    )
    .handle(
      'putSelfReauthentication',
      Effect.fn('iam.putSelfReauthentication.handler')(function* ({ payload }) {
        const flows = yield* EmailFlows
        const answer = yield* flows.reauthenticate(yield* CurrentUser, payload)
        return { until: instant(answer.until) ?? '' }
      }),
    )
    .handle(
      'createSelfReauthenticationCode',
      Effect.fn('iam.createSelfReauthenticationCode.handler')(function* () {
        const flows = yield* EmailFlows
        yield* flows.sendReauthenticationCode(yield* CurrentUser, yield* requestLocale)
        return { ok: true as const }
      }),
    )
    .handle(
      'listSelfSignIns',
      Effect.fn('iam.listSelfSignIns.handler')(function* ({ query }) {
        const iam = yield* Iam
        const principal = yield* CurrentUser
        const period = yield* periodOf(query)
        const pageSize = numberedPageSize(query.limit)
        const found = yield* iam.selfSecurity.signIns(
          principal,
          { ...period, ...(query.outcome === undefined ? {} : { outcome: query.outcome }) },
          { page: pageNumber(query.page), pageSize },
        )
        return {
          items: found.rows.map(signInItem(principal)),
          total: found.total,
          page: found.page,
          pageSize,
        }
      }),
    )
    .handle(
      'getSelfSignInDays',
      Effect.fn('iam.getSelfSignInDays.handler')(function* ({ query }) {
        const iam = yield* Iam
        return yield* iam.selfSecurity.signInDays(yield* CurrentUser, query.zone)
      }),
    )
    .handle(
      'listSelfAccountChanges',
      Effect.fn('iam.listSelfAccountChanges.handler')(function* ({ query }) {
        const iam = yield* Iam
        const principal = yield* CurrentUser
        const period = yield* periodOf(query)
        const pageSize = numberedPageSize(query.limit)
        const found = yield* iam.selfSecurity.accountChanges(principal, period, {
          page: pageNumber(query.page),
          pageSize,
        })
        const locale = yield* requestLocale
        return {
          items: renderTexts([...found.items], { locale }),
          total: found.total,
          page: found.page,
          pageSize,
        }
      }),
    )
    .handle(
      'listSelfSessions',
      Effect.fn('iam.listSelfSessions.handler')(function* ({ query }) {
        const iam = yield* Iam
        const principal = yield* CurrentUser
        const limit = pageSize(query.limit, SELF_PAGE_SIZE)
        const key = readQueryCursor(query.cursor, 'self-sessions', ['timestamp', 'uuid'])
        if (key === null) return yield* cursorUnusable()
        const found = yield* iam.selfSecurity.sessions(principal, {
          ...(key === undefined ? {} : { after: [key[0]!, key[1]!] as const }),
          limit: limit + 1,
        })
        const items = found.slice(0, limit)
        const last = items.at(-1)
        return {
          items: items.map(sessionItem(principal)),
          nextCursor:
            found.length > limit && last !== undefined
              ? encodeQueryCursor('self-sessions', [last.cursorAt, last.id])
              : null,
        }
      }),
    )
    .handle(
      'deleteSelfSession',
      Effect.fn('iam.deleteSelfSession.handler')(function* ({ params }) {
        const iam = yield* Iam
        yield* iam.selfSecurity.endSession(yield* CurrentUser, params.sessionId)
        return { ok: true as const }
      }),
    )
    .handle(
      'deleteSelfSessions',
      Effect.fn('iam.deleteSelfSessions.handler')(function* () {
        const iam = yield* Iam
        return { ended: yield* iam.selfSecurity.endOtherSessions(yield* CurrentUser) }
      }),
    ),
)
