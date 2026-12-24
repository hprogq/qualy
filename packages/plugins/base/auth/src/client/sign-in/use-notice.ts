import { formatPlatformFailure as formatError } from '@qualy/web-i18n'
import * as m from '#messages'

/**
 * What the address says a sign-in that went elsewhere came back with: what
 * happened, and what to do. Only an expired or finished sign-in is not an
 * error - it is mostly nobody's fault - and is said in grey.
 */
export function useNotice(
  failed: { _tag: string; retryAfterSeconds: number } | undefined,
  failureMessages: Readonly<Record<string, string>> = {},
) {
  if (failed === undefined) return undefined
  const minutes = Math.max(1, Math.ceil(failed.retryAfterSeconds / 60))
  switch (failed._tag) {
    case 'AUTH_EXTERNAL_ACCOUNT_UNBOUND':
      return { tone: 'danger', title: m.login_failUnbound(), body: m.login_failUnboundBody() }
    case 'AUTH_FLOW_REJECTED':
      return { tone: 'info', title: m.login_failFlow(), body: m.login_failFlowBody() }
    case 'AUTH_PERSON_NOT_FOUND':
      return { tone: 'danger', title: m.login_failPerson(), body: m.login_failPersonBody() }
    case 'AUTH_METHOD_UNAVAILABLE':
      return { tone: 'danger', title: m.login_failMethod(), body: m.login_failMethodBody() }
    case 'TOO_MANY_ATTEMPTS':
      return {
        tone: 'danger',
        title: m.login_failAttempts(),
        body: m.login_failAttemptsBody({ minutes }),
      }
    default:
      // a driver's own reason: its sentence, and the ways in below it
      return {
        tone: 'danger',
        title: failureMessages[failed._tag] ?? formatError(failed),
        body: null,
      }
  }
}
