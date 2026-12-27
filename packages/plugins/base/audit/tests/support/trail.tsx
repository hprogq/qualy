import { Effect } from 'effect'
import type { AuditActDetail, AuditActView, SignInView } from '../../src/api.ts'

// A trail made up for the screens that read it, answered the way the server
// would.

export const ACTOR = '11111111-1111-4111-8111-111111111111'
export const PERSON = '66666666-6666-4666-8666-666666666666'

export const act = (id: string, over: Partial<AuditActView> = {}): AuditActView => ({
  id,
  at: '2026-12-20T01:12:00.000Z',
  actionCode: 'test.person.update',
  actionName: '编辑用户',
  areaId: 'people',
  actor: { kind: 'user', id: ACTOR, name: '李老师' },
  targets: ['张三'],
  many: 1,
  outcome: 'success',
  reasonCode: null,
  clientIp: '203.0.113.7',
  changes: [{ name: '邮箱', from: null, to: null }],
  ...over,
})

export const detail = (of: AuditActView, over: Partial<AuditActDetail> = {}): AuditActDetail => ({
  ...of,
  targetKind: 'auth.user',
  targetId: of.many === 1 ? PERSON : null,
  source: 'http',
  requestId: '01a2a4c1-8f20-7c31-b1f4-6e0d2ac95b17',
  traceId: null,
  userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/140.0 Safari/537.36',
  details: { fields: ['email'] },
  near: [],
  ...over,
})

export const attempt = (id: string, over: Partial<SignInView> = {}): SignInView => ({
  id,
  at: '2026-12-26T05:50:00.000Z',
  user: { id: PERSON, name: '徐瑜', businessNo: 'T2017', gone: false },
  doorId: 'door-1',
  outcome: 'success',
  reasonCode: null,
  clientIp: '10.1.1.1',
  userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/140.0 Safari/537.36',
  ...over,
})

/** what a column holds, for the few that matter to a test */
export const held = (column: string, ...keys: readonly (readonly [string, number])[]) => ({
  column,
  filled: keys.reduce((sum, [, many]) => sum + many, 0),
  blank: 0,
  kinds: keys.length,
  repeated: 0,
  values: keys.map(([key, many]) => ({ key, many })),
  lengths: null,
  scale: null,
})

export const framed = <Item,>(items: readonly Item[], over: Record<string, unknown> = {}) => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 50,
  facts: [],
  firstId: null,
  at: null,
  ...over,
})

export const days = (last: readonly { many: number; failed: number }[]) => [
  ...Array.from({ length: 90 - last.length }, () => ({ many: 0, failed: 0 })),
  ...last,
]

/** the trail's half of a fake server */
export const trailServer = (over: Record<string, unknown> = {}) => ({
  listAuditActs: framed([act('a1')], { actions: [] }),
  getAuditAct: ({ params }: { params: { eventId: string } }) =>
    Effect.succeed({ act: detail(act(params.eventId)) }),
  listAuditActTargets: { items: [], total: 0, page: 1, pageSize: 50 },
  summarizeAudit: {
    days: days([
      { many: 4, failed: 0 },
      { many: 3, failed: 1 },
    ]),
    areas: [
      { id: 'people', name: '用户', many: 5 },
      { id: 'words', name: '术语', many: 2 },
    ],
    signIns: 9,
  },
  listAuditAreas: { areas: [{ id: 'people', name: '用户' }] },
  listSignIns: framed([attempt('s1')], {
    people: 1,
    users: [{ id: PERSON, name: '徐瑜' }],
    doors: [{ id: 'door-1', name: '统一身份认证' }],
  }),
  summarizeSignIns: { days: days([{ many: 9, failed: 2 }]) },
  ...over,
})
