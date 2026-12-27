import type { Effect } from 'effect'
import type { ClientOf } from '@qualy/web-runtime/api'
import { authApi } from '../api.ts'

export type View = 'home' | 'more' | 'method' | 'renewal'
/** the order views stand in, so moving between two slides the right way */
export const DEPTH: Record<View, number> = {
  home: 0,
  more: 1,
  method: 2,
  renewal: 3,
}

/** how everything on the page comes and goes */
export const EASE = [0.2, 0.8, 0.2, 1] as const

/**
 * What a server rendering this page already asked, in the request that asked
 * for it (LoginPage.server.tsx): the workspace's ways in, and whether
 * somebody is signed in - both this request's own answers, and each left
 * out when the server could not get one, for the page to ask itself.
 */
export interface RenderedSignIn {
  readonly context:
    | Effect.Success<ReturnType<ClientOf<typeof authApi>['auth']['listLoginMethods']>>
    | undefined
  readonly signedIn: boolean | undefined
  /** whether this browser said it is a computer others use, as its cookie says */
  readonly sharedDevice?: boolean
  readonly recentMethod?: string | null
}
