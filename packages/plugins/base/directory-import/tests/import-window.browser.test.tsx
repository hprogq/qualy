import { Effect } from 'effect'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { type Locator, page, userEvent } from 'vitest/browser'
import { registerUploadDriver } from '@qualy/plugin-storage/client'
import type { ApiResult } from '@qualy/web-runtime/api'
import type { directoryApi } from '../src/client/api.ts'
import ImportKey from '../src/client/ImportKey.tsx'
import { addressNow, apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// Bringing people in from a file, in one window: the file is read as soon as
// it is there, its columns are taken by what they are headed, and what it
// comes to is worked out by itself as soon as it can be, again after every
// change. The server does every reading of the file.

// The key fetches it a moment after the page stands. Made from its sources that can
// take longer than a test waits, and only for the first of them.
beforeAll(() => import('../src/client/window/ImportWindow.tsx'))

type Options = ApiResult<typeof directoryApi, 'directory', 'getUserImportOptions'>
type Workbook = ApiResult<typeof directoryApi, 'directory', 'inspectUserImportUpload'>
type Preview = ApiResult<typeof directoryApi, 'directory', 'previewUserImport'>

const id = (kind: number, n: number) =>
  `${String(kind).repeat(8)}-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`
const FILE = id(1, 1)
const PUPIL = id(2, 1)
const KIND = { school: id(3, 1), college: id(3, 2), year: id(3, 3), class: id(3, 4) } as const
const UNIT = { school: id(4, 1), college: id(4, 2) } as const
const IMPORT = id(5, 1)

const options: Options = {
  userTypes: [{ id: PUPIL, name: '学生' }],
  orgTypes: [
    { id: KIND.class, name: '班级', sortOrder: 3 },
    { id: KIND.school, name: '学校', sortOrder: 0 },
    { id: KIND.year, name: '年级', sortOrder: 2 },
    { id: KIND.college, name: '学院', sortOrder: 1 },
  ],
  rules: [
    { parentTypeId: KIND.school, childTypeId: KIND.college },
    { parentTypeId: KIND.college, childTypeId: KIND.year },
    { parentTypeId: KIND.year, childTypeId: KIND.class },
  ],
  root: { id: UNIT.school, name: '示范大学', orgTypeId: KIND.school },
  units: [
    { id: UNIT.school, name: '示范大学', parentId: null, orgTypeId: KIND.school },
    { id: UNIT.college, name: '软件学院', parentId: UNIT.school, orgTypeId: KIND.college },
  ],
}
const workbook = (over: Partial<Workbook['table']> = {}): Workbook => ({
  sheets: [
    { name: '名单', rowCount: 129, columnCount: 5 },
    { name: '说明', rowCount: 4, columnCount: 1 },
  ],
  table: {
    sheet: '名单',
    headerRow: 1,
    headers: [
      { column: 'A', text: '学号' },
      { column: 'B', text: '姓名' },
      { column: 'C', text: '入学年级' },
      { column: 'E', text: '班级' },
    ],
    rowCount: 128,
    sample: [
      { rowNo: 2, cells: { A: '2301', B: '张明远', C: '2023级', E: '1班' } },
      { rowNo: 3, cells: { A: '2301', B: '李文静', C: '2023级', E: '1班' } },
    ],
    ...over,
  },
})
const preview = (over: Partial<Preview> = {}): Preview => ({
  chain: [],
  nodes: { reused: 2, created: 6, conflicts: 0 },
  users: { create: 125, existing: 3, warnings: 0, errors: 0 },
  rowCount: 128,
  issues: [],
  createdNodes: ['示范大学 / 软件学院 / 2023级'],
  planFingerprint: 'plan-1',
  ...over,
})
const faulty = preview({
  users: { create: 126, existing: 0, warnings: 0, errors: 2 },
  issues: [
    { rowNo: 3, field: 'businessNo', severity: 'error', reason: 'duplicate-in-file', detail: '2' },
    { rowNo: null, field: null, severity: 'error', reason: 'too-many-sheets' },
  ],
})

const open = async (
  over: Record<string, unknown> = {},
  { unitId = UNIT.college, onChanged = () => {} } = {},
) => {
  await renderScreen({
    route: '/organization/users',
    client: fakeClient({
      app: { getManifest: () => Effect.succeed(emptyManifest()) },
      directory: {
        getUserImportOptions: () => Effect.succeed(options),
        prepareUserImportUpload: () =>
          Effect.succeed({
            reservationId: id(1, 2),
            attachmentId: FILE,
            grant: { driver: 'browser-suite', payload: {} },
            expiresAt: new Date(Date.now() + 600_000).toISOString(),
          }),
        completeUserImportUpload: () =>
          Effect.succeed({ id: FILE, filename: '本科生名单.xlsx', size: '88000' }),
        inspectUserImportUpload: () => Effect.succeed(workbook()),
        previewUserImport: () => Effect.succeed(preview()),
        ...over,
      },
    }),
    children: <ImportKey context={{ anchorNodeId: unitId, onChanged }} />,
  })
  await page.getByTestId('users-import').click()
}
const window_ = () => page.getByTestId('import-window')
const pickFile = async () => {
  await expect.element(window_().getByTestId('import-rules')).toBeVisible()
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!
  await userEvent.upload(input, new File(['x'], '本科生名单.xlsx'))
  await expect.element(window_().getByText('本科生名单.xlsx')).toBeVisible()
}
const pickType = async () => {
  await window_()
    .getByRole('combobox', { name: /用户类型/ })
    .click()
  await page.getByRole('option', { name: '学生' }).click()
}
const act = () => window_().getByRole('button', { name: '导入', exact: true })
const holds = (part: Locator, words: string) =>
  expect.poll(() => part.element().textContent).toContain(words)
const sent = (call: { mock: { calls: unknown[][] } }) =>
  (call.mock.calls.at(-1)![0] as { payload: Record<string, unknown> }).payload

let unregister = () => {}
beforeEach(async () => {
  await page.viewport(1440, 900)
  unregister = registerUploadDriver({
    driver: 'browser-suite',
    upload: () => Promise.resolve(),
  })
})
afterEach(() => {
  unregister()
  vi.restoreAllMocks()
})

describe('bringing people in from a file', () => {
  it('says what the file has to be before it is asked for', async () => {
    await open()
    await holds(window_().getByTestId('import-rules'), '每行一名用户，至少包含姓名和学工号')
    await expect.element(act()).toBeDisabled()
  })

  it('takes the columns by what they are headed, and works out what it comes to', async () => {
    const previewUserImport = vi.fn(() => Effect.succeed(preview()))
    await open({ previewUserImport })
    await pickFile()
    // the kinds of unit below the one the list is of, from the top down
    const taken = () =>
      [...document.querySelectorAll('[data-testid="import-file"] [data-taken]')].map((cell) =>
        cell.getAttribute('data-taken'),
      )
    await expect.poll(taken).toEqual(['学工号', '姓名', '年级', '班级'])
    await holds(window_().getByTestId('work-says'), '请选择用户类型')
    expect(previewUserImport).not.toHaveBeenCalled()
    await pickType()
    await holds(window_().getByTestId('work-says'), '将新建 125 人和 6 个单位')
    expect(sent(previewUserImport)).toEqual({
      attachmentId: FILE,
      sheet: '名单',
      headerRow: 1,
      userTypeId: PUPIL,
      mapping: {
        displayName: { column: 'B' },
        businessNo: { column: 'A' },
        organization: {
          anchorNodeId: UNIT.college,
          levels: [
            { orgTypeId: KIND.year, column: 'C' },
            { orgTypeId: KIND.class, column: 'E' },
          ],
        },
      },
    })
  })

  it('works it out again after another column is said', async () => {
    const previewUserImport = vi.fn(() => Effect.succeed(preview()))
    await open({ previewUserImport })
    await pickFile()
    await pickType()
    await window_().getByRole('combobox', { name: '年级对应的列' }).click()
    await page.getByRole('option', { name: '不使用' }).click()
    await expect
      .poll(() => sent(previewUserImport)['mapping'])
      .toMatchObject({ organization: { levels: [{ orgTypeId: KIND.class, column: 'E' }] } })
  })

  it('says which rows are wrong, marks them in the file, and brings nothing in', async () => {
    await open({ previewUserImport: () => Effect.succeed(faulty) })
    await pickFile()
    await pickType()
    await holds(window_().getByTestId('work-says'), '2 行存在问题')
    await expect.element(act()).toBeDisabled()
    await window_().getByRole('tab', { name: '核对结果' }).click()
    await holds(window_().getByTestId('import-issues'), '第 3 行学工号与第 2 行重复')
    await holds(window_().getByTestId('import-issues'), '文件工作簿中的工作表过多')
  })

  it('says what the columns lack where they do not hold together', async () => {
    await open({
      previewUserImport: () =>
        Effect.fail(
          apiError('USER_IMPORT_MAPPING_INVALID', {
            reason: 'chain-broken',
            subject: KIND.college,
          }),
        ),
    })
    await pickFile()
    await pickType()
    await window_().getByRole('tab', { name: '核对结果' }).click()
    await holds(window_().getByTestId('import-refused'), '学院之下缺少一级单位')
    await expect.element(act()).toBeDisabled()
  })

  it('says why a file cannot be read, and takes another', async () => {
    await open({
      inspectUserImportUpload: () =>
        Effect.fail(
          apiError('USER_IMPORT_INVALID', {
            issues: [{ rowNo: null, field: null, severity: 'error', reason: 'not-xlsx' }],
          }),
        ),
    })
    await pickFile()
    await holds(window_().getByTestId('import-unreadable'), '文件不是 .xlsx 格式的工作簿')
    await window_().getByRole('button', { name: '更换' }).click()
    await expect.element(window_().getByTestId('import-rules')).toBeVisible()
  })

  it('brings them in, and leads to the record of it', async () => {
    const commitUserImport = vi.fn(() =>
      Effect.succeed({
        importId: IMPORT,
        createdUsers: 125,
        existingUsers: 3,
        createdNodes: 6,
        reusedNodes: 2,
      }),
    )
    const onChanged = vi.fn()
    await open({ commitUserImport }, { onChanged })
    await pickFile()
    await pickType()
    await expect.element(act()).toBeEnabled()
    await act().click()
    await expect.element(window_()).not.toBeInTheDocument()
    expect(sent(commitUserImport)).toMatchObject({ expectedPlanFingerprint: 'plan-1' })
    expect(onChanged).toHaveBeenCalledTimes(1)
    await expect
      .poll(() => {
        const address = new URL(addressNow(), 'http://qualy.test').searchParams
        return [address.get('view'), address.get('import')]
      })
      .toEqual(['directory-import/records', IMPORT])
  })

  it('looks again when something changed since it was checked', async () => {
    const previewUserImport = vi.fn(() => Effect.succeed(preview()))
    await open({
      previewUserImport,
      commitUserImport: () => Effect.fail(apiError('USER_IMPORT_PLAN_CHANGED')),
    })
    await pickFile()
    await pickType()
    await expect.element(act()).toBeEnabled()
    const before = previewUserImport.mock.calls.length
    await act().click()
    await expect.element(page.getByText('核对后数据已发生变化，请重新查看核对结果')).toBeVisible()
    await expect.poll(() => previewUserImport.mock.calls.length).toBeGreaterThan(before)
    await expect.element(window_()).toBeVisible()
  })

  it('takes one part after the other in the hand', async () => {
    await page.viewport(390, 844)
    await open({ previewUserImport: () => Effect.succeed(faulty) })
    await pickFile()
    await pickType()
    await window_()
      .getByRole('tab', { name: /核对结果/ })
      .click()
    await expect.element(window_().getByTestId('import-issues')).toBeVisible()
    await expect
      .element(window_().getByRole('combobox', { name: /用户类型/ }))
      .not.toBeInTheDocument()
  })
})
