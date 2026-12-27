import { Effect } from 'effect'
import type { ApiResult } from '@qualy/web-runtime/api'
import type { authApi } from '@qualy/plugin-auth/client/api'
import { emptyManifest } from './screen.tsx'

// The reader's own account as a server tells it, for the pages that keep it.

export type Own = ApiResult<typeof authApi, 'self', 'getSelf'>
export type OwnWay = ApiResult<typeof authApi, 'self', 'listSelfEntrances'>['entrances'][number]
export type Reauthentication = ApiResult<typeof authApi, 'self', 'getSelfReauthentication'>

export const LOCAL = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
export const HUB = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
export const CAMPUS = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'

export const own = (over: Partial<Own> = {}): Own => ({
  id: '66666666-6666-4666-8666-666666666666',
  displayName: '张三',
  businessNo: '20990001',
  email: 'zhang@school.edu',
  emailVerified: true,
  userType: { id: 'ut', name: '学生' },
  unit: { id: 'n', name: '示例学院' },
  unitLineage: [
    { id: 'r', name: '示例大学', typeName: '学校' },
    { id: 'n', name: '示例学院', typeName: '学院' },
  ],
  passwordStatus: 'set',
  ...over,
  preferredLocale: over.preferredLocale ?? null,
})

const way = (over: Partial<OwnWay> & Pick<OwnWay, 'providerId' | 'name' | 'type'>): OwnWay => ({
  code: over.type,
  icon: null,
  resolution: null,
  binding: null,
  lastSignInAt: null,
  bound: null,
  thisSession: false,
  bindHref: null,
  unbindable: false,
  ...over,
})
const bound = (over: Partial<NonNullable<OwnWay['bound']>> = {}): NonNullable<OwnWay['bound']> => ({
  id: 'b',
  subject: null,
  displayLabel: null,
  boundAt: '2099-01-01T00:00:00.000Z',
  lastUsedAt: null,
  hasCredential: false,
  temporary: false,
  ...over,
})

/** finds them by their number, and asks for nothing of theirs here */
export const campus = (over: Partial<OwnWay> = {}): OwnWay =>
  way({
    providerId: CAMPUS,
    name: '统一认证',
    type: 'cas',
    resolution: { mode: 'user-field', field: 'businessNo' },
    ...over,
  })
/** finds them by their address, with a password they keep here */
export const local = (over: Partial<OwnWay> = {}): OwnWay =>
  way({
    providerId: LOCAL,
    name: '邮箱密码',
    type: 'local',
    resolution: { mode: 'user-field', field: 'email' },
    binding: {
      mode: 'managed',
      secret: { label: '密码', hint: null, minLength: 12, maxLength: 128 },
    },
    bound: bound({ hasCredential: true }),
    ...over,
  })
/** an account elsewhere they bound themselves */
export const hub = (over: Partial<OwnWay> = {}): OwnWay =>
  way({
    providerId: HUB,
    name: '代码托管',
    type: 'github',
    resolution: { mode: 'binding-subject' },
    binding: { mode: 'self' },
    bound: bound({ subject: '1024', displayLabel: 'zhang-dev' }),
    unbindable: true,
    ...over,
  })
export const unboundHub = (): OwnWay =>
  hub({ bound: null, unbindable: false, bindHref: '/api/auth/github/hub/start?intent=bind' })

/** a session that showed it is the reader's a moment ago, until an hour from now */
export const shown = (over: Partial<Reauthentication> = {}): Reauthentication => ({
  method: 'password',
  until: new Date(Date.now() + 3_600_000).toISOString(),
  entrances: [],
  ...over,
})

/** what a password is held to, as every page that sets one reads it */
const passwordRule = () =>
  Effect.succeed({ tenant: null, methods: [], passwordRule: { minLength: 15, maxLength: 128 } })

export const ACCOUNT_PAGES = [
  { id: 'auth/account', path: '/account', layout: 'account-shell/v1' },
  { id: 'auth/account-security', path: '/account/security', layout: 'account-shell/v1' },
  { id: 'auth/account-activity', path: '/account/activity', layout: 'account-shell/v1' },
]

const nobody = { items: [], total: 0, page: 1, pageSize: 20 }

/** everything the pages of the account ask, answered; what a test is about it says over it */
export const accountStubs = (
  self: Record<string, unknown> = {},
  over: Record<string, Record<string, unknown>> = {},
) => ({
  app: {
    getManifest: () => Effect.succeed({ ...emptyManifest(), pages: ACCOUNT_PAGES }),
    ...over['app'],
  },
  auth: { listLoginMethods: passwordRule, ...over['auth'] },
  self: {
    getSelf: () => Effect.succeed(own()),
    listSelfEntrances: () => Effect.succeed({ entrances: [campus(), local()] }),
    getSelfReauthentication: () => Effect.succeed(shown()),
    listSelfSessions: () => Effect.succeed({ items: [], nextCursor: null }),
    listSelfSignIns: () => Effect.succeed(nobody),
    listSelfAccountChanges: () => Effect.succeed(nobody),
    getSelfSignInDays: () => Effect.succeed({ starts: [], days: [] }),
    createSelfPasswordAssessment: () =>
      Effect.succeed({ checks: { length: true, impersonal: true, unguessable: true } }),
    ...self,
  },
})
