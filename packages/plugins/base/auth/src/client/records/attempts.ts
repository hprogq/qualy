import type { ApiResult } from '@qualy/web-runtime/api'
import type { authApi } from '../api.ts'
import * as m from '#messages'

// Attempts to come in as somebody, whoever reads them: the person, or whoever
// administers their account.

export type Attempt = ApiResult<typeof authApi, 'self', 'listSelfSignIns'>['items'][number]

/** as many as a page of them has */
export const ATTEMPTS = 20

/** what an attempt came to */
export const attemptWords = (outcome: Attempt['outcome']): string =>
  outcome === 'success' ? m.signIn_success() : m.signIn_failure()

/** the way they came in through, which may be gone by now */
export const doorOf = ({ entrance }: Pick<Attempt, 'entrance'>): string =>
  entrance?.name ?? m.sessions_entranceGone()
