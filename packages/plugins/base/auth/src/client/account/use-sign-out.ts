import { toast } from '@qualy/ui/toast'
import { formatPlatformFailure } from '@qualy/web-i18n'
import { useApi, useRunApi, useSessionTransition } from '@qualy/web-runtime'
import { authApi } from '../api.ts'

/**
 * Ends the session in hand and leaves for the sign-in page. Only the server can
 * end it: a request that failed leaves the reader signed in, and says so.
 */
export const useSignOut = () => {
  const api = useApi(authApi)
  const run = useRunApi()
  const endSession = useSessionTransition()
  return () =>
    void run(api.auth.endSession())
      .then(() => endSession({ destination: { kind: 'page', page: 'auth/login' } }))
      .catch((error: unknown) => toast.error(formatPlatformFailure(error)))
}
