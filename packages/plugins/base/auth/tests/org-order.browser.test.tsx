import { describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { Effect } from 'effect'
import UsersPage from '../src/client/iam/UsersPage.tsx'
import OrgNodePicker from '../src/client/iam/OrgNodePicker.tsx'
import OrgNodePickerView from '../src/client/iam/OrgNodePickerView.tsx'
import PeoplePicker from '../src/client/iam/PeoplePicker.tsx'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

const ROOT = '22222222-2222-4222-8222-222222222201'
const names = ['信息管理与信息系统', '计算机科学与技术', '大数据管理与应用', '软件工程']
const nodes = [
  { id: ROOT, name: 'Qualy', parentId: null, sortOrder: 0 },
  ...names.map((name, index) => ({
    id: `22222222-2222-4222-8222-22222222220${index + 2}`,
    name,
    parentId: ROOT,
    sortOrder: name === '软件工程' ? 0 : 1,
  })),
]
const nameOf = new Map(nodes.map((node) => [node.id, node.name]))
const choose = () => {}

const screens = {
  users: () => <UsersPage />,
  single: () => <OrgNodePicker context={{ value: [], single: true, onChange: choose }} />,
  multi: () => <OrgNodePicker context={{ value: [], onChange: choose }} />,
  'supplied-single': () => (
    <OrgNodePickerView context={{ nodes, value: [], single: true, onChange: choose }} />
  ),
  'supplied-multi': () => <OrgNodePickerView context={{ nodes, value: [], onChange: choose }} />,
  people: () => <PeoplePicker context={{ value: [], onChange: choose }} />,
}

describe.each([
  ['zh-CN', ['Qualy', '软件工程', '大数据管理与应用', '计算机科学与技术', '信息管理与信息系统']],
  ['en-US', ['Qualy', '软件工程', '信息管理与信息系统', '大数据管理与应用', '计算机科学与技术']],
] as const)('organization order in a %s document', (locale, expected) => {
  it.each(Object.entries(screens))(
    'keeps the same explicit and name order in %s',
    async (mode, screen) => {
      await renderScreen({
        locale,
        client: fakeClient({
          app: { getManifest: () => Effect.succeed(emptyManifest()) },
          identity: {
            getUserOptions: () =>
              Effect.succeed({
                truncated: false,
                nodes: nodes.map(({ id, ...node }) => ({
                  ...node,
                  orgNodeId: id,
                  depth: node.parentId === null ? 0 : 1,
                  orgTypeId: 'unit',
                  manageable: true,
                  userCount: 0,
                })),
                orgTypes: [],
                userTypes: [],
              }),
            listUsers: () =>
              Effect.succeed({ items: [], total: 0, page: 1, pageSize: 20, nextCursor: null }),
          },
        }),
        children: screen(),
      })
      const read = () => {
        if (mode === 'users') {
          return [...document.querySelectorAll('[data-node-name]')].map((row) =>
            row.getAttribute('data-node-name'),
          )
        }
        if (mode.includes('multi')) {
          return page
            .getByRole('checkbox')
            .elements()
            .map((box) => box.closest('label')?.textContent?.trim())
        }
        return [...document.querySelectorAll('[data-tree-row]')].map((row) =>
          nameOf.get(row.getAttribute('data-tree-row') ?? ''),
        )
      }
      await expect.poll(read).toEqual(expected)
    },
  )
})
