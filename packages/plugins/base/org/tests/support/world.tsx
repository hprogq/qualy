import type { ReactNode } from 'react'
import { Effect } from 'effect'
import { vi } from 'vitest'
import { emptyManifest, fakeClient, renderScreen } from './screen.tsx'

// A small school for the two pages of the organization: a university of two
// colleges, one of them with a year and its classes, and an office.

export const TYPES = {
  school: '11111111-1111-4111-8111-111111111101',
  college: '11111111-1111-4111-8111-111111111102',
  grade: '11111111-1111-4111-8111-111111111103',
  klass: '11111111-1111-4111-8111-111111111104',
  office: '11111111-1111-4111-8111-111111111105',
} as const

export const UNITS = {
  root: '22222222-2222-4222-8222-222222222201',
  software: '22222222-2222-4222-8222-222222222202',
  letters: '22222222-2222-4222-8222-222222222203',
  grade: '22222222-2222-4222-8222-222222222204',
  one: '22222222-2222-4222-8222-222222222205',
  two: '22222222-2222-4222-8222-222222222206',
  ten: '22222222-2222-4222-8222-222222222207',
  office: '22222222-2222-4222-8222-222222222208',
} as const

const type = (id: string, name: string, sortOrder: number) => ({
  id,
  name,
  sortOrder,
  createdAt: '2024-02-19T01:30:00.000Z',
})
export const types = [
  type(TYPES.school, '学校', 0),
  type(TYPES.college, '学院', 1),
  type(TYPES.grade, '年级', 2),
  type(TYPES.klass, '班级', 3),
  type(TYPES.office, '部门', 4),
]
export const rules = [
  { parentTypeId: TYPES.school, childTypeId: TYPES.college },
  { parentTypeId: TYPES.school, childTypeId: TYPES.office },
  { parentTypeId: TYPES.college, childTypeId: TYPES.grade },
  { parentTypeId: TYPES.college, childTypeId: TYPES.office },
  { parentTypeId: TYPES.grade, childTypeId: TYPES.klass },
]

export const unit = (
  id: string,
  name: string,
  orgTypeId: string,
  parentId: string | null,
  over: Record<string, unknown> = {},
) => ({
  id,
  name,
  orgTypeId,
  parentId,
  depth: 0,
  sortOrder: 0,
  manageable: true,
  subtreeManageable: true,
  subtreeVisible: true,
  ...over,
})
export const units = (over: Record<string, unknown> = {}) => [
  unit(UNITS.root, '示例大学', TYPES.school, null, over),
  unit(UNITS.software, '软件学院', TYPES.college, UNITS.root, { depth: 1, ...over }),
  unit(UNITS.letters, '外语学院', TYPES.college, UNITS.root, { depth: 1, ...over }),
  unit(UNITS.grade, '2023级', TYPES.grade, UNITS.software, { depth: 2, ...over }),
  unit(UNITS.ten, '2023级10班', TYPES.klass, UNITS.grade, { depth: 3, ...over }),
  unit(UNITS.two, '2023级2班', TYPES.klass, UNITS.grade, { depth: 3, ...over }),
  unit(UNITS.one, '2023级1班', TYPES.klass, UNITS.grade, { depth: 3, ...over }),
  unit(UNITS.office, '教务处', TYPES.office, UNITS.root, { depth: 1, ...over }),
]

const headcounts = { [UNITS.one]: 30, [UNITS.two]: 28, [UNITS.ten]: 0, [UNITS.grade]: 2 }

/** the organization's half of a fake server, everything in it to be read and nothing in the way */
export const orgServer = (over: Record<string, unknown> = {}) => ({
  getTree: { roots: [UNITS.root], nodes: units() },
  listTypes: { types },
  listRules: { rules },
  getNode: ({ params }: { params: { nodeId: string } }) =>
    Effect.succeed({
      node: units().find(({ id }) => id === params.nodeId),
      createdAt: '2024-02-19T01:30:00.000Z',
    }),
  listDeletedNodes: { items: [], total: 0, page: 1, pageSize: 50 },
  previewMove: { effects: [] },
  checkDeletion: ({ payload }: { payload: { nodeIds: readonly string[] } }) =>
    Effect.succeed({
      units: payload.nodeIds.map((id) => ({
        id,
        name: units().find((one) => one.id === id)?.name ?? '',
        isRoot: id === UNITS.root,
        children: units().filter((one) => one.parentId === id && !payload.nodeIds.includes(one.id))
          .length,
        usage: [],
      })),
    }),
  getTypeUsage: { units: { standing: 0, binned: 0 }, usage: [] },
  ...over,
})

export const write = (answer: unknown = { ok: true }) =>
  vi.fn((_: { params?: unknown; payload: never }) => Effect.succeed(answer))

/** one of the pages at an address, with the pages it leads to */
export const open = (
  page: ReactNode,
  route: string,
  {
    org = {},
    people = headcounts as Record<string, number> | null,
    trail = false,
  }: {
    org?: Record<string, unknown>
    /** null where the reader may read nobody */
    people?: Record<string, number> | null
    trail?: boolean
  } = {},
) =>
  renderScreen({
    route,
    path: '/',
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            pages: [
              { id: 'org/page', path: '/', layout: 'app' },
              { id: 'org/types', path: '/kinds', layout: 'app' },
              { id: 'auth/users', path: '/people', layout: 'app' },
              { id: 'rbac/roles', path: '/offices', layout: 'app' },
            ],
            ...(trail ? { slots: { 'audit/act-log': [{ id: 'audit/act-log', order: 0 }] } } : {}),
          }),
      },
      org: orgServer(org),
      identity: {
        getHeadcounts: () =>
          people === null
            ? Effect.fail({ _tag: 'ACCESS_DENIED', reason: 'no' })
            : Effect.succeed({ units: people }),
      },
    }),
    children: page,
  })
