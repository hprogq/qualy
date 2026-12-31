import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type Locator, page } from 'vitest/browser'
import type { ApiResult } from '@qualy/web-runtime/api'
import type { directoryApi } from '../src/client/api.ts'
import RecordsView from '../src/client/records/RecordsView.tsx'
import { apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// What was brought in, as a list of the page of people: a file to a line, and
// what it came to beside it, with the two ways of taking it back.

type Records = ApiResult<typeof directoryApi, 'directory', 'listUserImports'>
type Found = ApiResult<typeof directoryApi, 'directory', 'getUserImport'>
type Row = ApiResult<typeof directoryApi, 'directory', 'listUserImportRows'>['items'][number]

const id = (kind: number, n: number) =>
  `${String(kind).repeat(8)}-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`

const record = (n: number, over: Partial<Records['items'][number]> = {}) => ({
  id: id(1, n),
  filename: `名单${String(n)}.xlsx`,
  sizeBytes: '88000',
  actorId: id(2, 1),
  actorName: '李老师',
  userTypeName: '学生',
  anchorPath: '示范大学 / 软件学院',
  chain: ['学院', '年级', '班级'],
  sourceRowCount: 128,
  createdUserCount: 125,
  existingUserCount: 3,
  createdNodeCount: 6,
  reusedNodeCount: 2,
  // of this year, which is not said
  createdAt: `${String(new Date().getFullYear())}-05-01T04:00:00.000Z`,
  standing: { living: 125, deleted: 0 },
  ...over,
})
const found = (over: Partial<Found> = {}): Found => ({
  import: record(1),
  events: [],
  nodes: [
    {
      id: id(3, 1),
      orgNodeId: id(4, 1),
      path: '示范大学 / 软件学院 / 2023级',
      depth: 2,
      disposition: 'created',
      present: true,
    },
    {
      id: id(3, 2),
      orgNodeId: null,
      path: '示范大学 / 软件学院 / 2023级 / 1班',
      depth: 3,
      disposition: 'created',
      present: false,
    },
  ],
  hidden: { rows: 0, nodes: 0 },
  ...over,
})
const row = (n: number, over: Partial<Row> = {}): Row => ({
  sourceRowNo: n + 1,
  userId: id(5, n),
  businessNo: `23010${String(n)}`,
  displayName: `学生${String(n)}`,
  orgPath: '示范大学 / 软件学院 / 2023级 / 1班',
  disposition: 'created',
  standing: 'active',
  ...over,
})

const open = (over: Record<string, unknown> = {}, route = '/organization/users') =>
  renderScreen({
    route,
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            pages: [
              {
                id: 'auth/users',
                path: '/organization/users',
                layout: 'app-shell/v1',
                object: { type: 'auth.user', param: 'person', in: 'query' },
              },
            ],
          }),
      },
      directory: {
        listUserImports: () =>
          Effect.succeed({
            items: [record(1), record(2, { standing: { living: 0, deleted: 125 } })],
            total: 2,
            page: 1,
            pageSize: 20,
          }),
        getUserImport: () => Effect.succeed(found()),
        listUserImportRows: () =>
          Effect.succeed({
            items: [row(1), row(2, { disposition: 'existing', standing: 'deleted' })],
            total: 2,
            page: 1,
            pageSize: 50,
          }),
        previewUserImportReversal: () =>
          Effect.succeed({ toRetire: 125, alreadyGone: 0, withBindings: 2, withGrants: 0 }),
        // asked only once another file is brought in from here
        getUserImportOptions: () => Effect.never,
        ...over,
      },
    }),
    children: (
      <RecordsView context={{ page: '用户', title: '导入记录', contentsLabel: '选择单位' }} />
    ),
  })
const panel = () => page.getByTestId('import-record')
const cells = (selector: string) => () =>
  [...document.querySelectorAll(`${selector} tbody tr`)].map((line) =>
    [...line.querySelectorAll('td')].map((cell) => cell.textContent).join('|'),
  )
const holds = (part: Locator, words: string) =>
  expect.poll(() => part.element().textContent).toContain(words)

beforeEach(() => page.viewport(1440, 900))
afterEach(() => vi.restoreAllMocks())

describe('what was brought in', () => {
  it('is a line to each file, one that was taken back among them', async () => {
    await open()
    await expect
      .poll(cells('[data-testid="import-records"]'))
      .toEqual([
        '名单1.xlsx学生，示范大学 / 软件学院|125|6|李老师|5月1日 12:00|有效',
        '名单2.xlsx学生，示范大学 / 软件学院|125|6|李老师|5月1日 12:00|已撤销',
      ])
  })

  it('says how there will be some where there is none', async () => {
    await open({
      listUserImports: () => Effect.succeed({ items: [], total: 0, page: 1, pageSize: 20 }),
    })
    await expect.element(page.getByText('暂无导入记录')).toBeVisible()
  })

  it('opens what a file came to, with the people and the units it made', async () => {
    await open({ getUserImport: () => Effect.succeed(found({ hidden: { rows: 4, nodes: 0 } })) })
    await page.getByText('名单1.xlsx').click()
    await holds(panel().getByTestId('import-facts'), '125 人均存在')
    await panel().getByRole('tab', { name: '用户' }).click()
    await expect.element(panel().getByText('另有 4 行不在您的管理范围内')).toBeVisible()
    await expect
      .poll(cells('[data-testid="import-people"]'))
      .toEqual(['2|学生1230101|1班|新建|正常', '3|学生2230102|1班|已有|已删除'])
    await panel().getByRole('tab', { name: '单位' }).click()
    await expect
      .poll(cells('[data-testid="import-units"]'))
      .toEqual([
        '示范大学 / 软件学院 / 2023级|新建|存在',
        '示范大学 / 软件学院 / 2023级 / 1班|新建|已删除',
      ])
  })

  it('takes the people back once a reason is given, and says how many', async () => {
    const reverseUserImport = vi.fn(() => Effect.succeed({ retired: 125, skipped: 0 }))
    await open({ reverseUserImport }, `/organization/users?import=${id(1, 1)}`)
    await panel().getByRole('button', { name: '撤销导入' }).click()
    const dialog = page.getByRole('dialog', { name: '撤销导入「名单1.xlsx」' })
    await holds(dialog, '新建且仍存在的 125 人，其中 2 人设有登录凭据。')
    const act = dialog.getByRole('button', { name: '撤销导入' })
    await expect.element(act).toBeDisabled()
    await dialog.getByRole('textbox', { name: '原因' }).fill('名单有误')
    await act.click()
    await expect.poll(() => reverseUserImport.mock.calls.length).toBe(1)
    expect((reverseUserImport.mock.calls[0] as unknown as [object])[0]).toEqual({
      params: { importId: id(1, 1) },
      payload: { reason: '名单有误' },
    })
    await expect.element(page.getByText('已删除 125 人')).toBeVisible()
  })

  it('asks for no reason where nobody it made is left', async () => {
    await open(
      {
        previewUserImportReversal: () =>
          Effect.succeed({ toRetire: 0, alreadyGone: 125, withBindings: 0, withGrants: 0 }),
      },
      `/organization/users?import=${id(1, 1)}`,
    )
    await panel().getByRole('button', { name: '撤销导入' }).click()
    const dialog = page.getByRole('dialog', { name: '撤销导入「名单1.xlsx」' })
    await expect.element(dialog.getByText('本次导入新建的用户已全部删除')).toBeVisible()
    await expect.element(dialog.getByRole('textbox')).not.toBeInTheDocument()
  })

  it('cleans up the units nothing uses, after asking', async () => {
    const cleanUserImportNodes = vi.fn(() =>
      Effect.succeed({
        deleted: 1,
        retained: [{ orgNodeId: id(4, 1), path: '2023级', reason: 'in-use' }],
      }),
    )
    await open({ cleanUserImportNodes }, `/organization/users?import=${id(1, 1)}`)
    await panel().getByRole('button', { name: '清理未使用的单位' }).click()
    expect(cleanUserImportNodes).not.toHaveBeenCalled()
    await page.getByRole('alertdialog').getByRole('button', { name: '清理' }).click()
    await expect.element(page.getByText('已删除 1 个单位，1 个仍在使用，已保留')).toBeVisible()
  })

  it('says of a record that is not there that it is not there', async () => {
    await open(
      { getUserImport: () => Effect.fail(apiError('USER_IMPORT_NOT_FOUND')) },
      `/organization/users?import=${id(1, 1)}`,
    )
    await expect.element(panel().getByText('找不到该导入记录')).toBeVisible()
  })
})
