import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import {
  ABSENCE,
  BATCH_ID,
  DEFAULT_VIEWPORT,
  numberOf,
  openOffice,
  type OfficeScene,
  participantId,
  type PreviewDto,
} from './support/office-pages.tsx'
import { addressNow, apiError } from './support/screen.tsx'

// Bringing a list of determinations in from a workbook, in one window: what
// the template asks for, the file, what the server makes of every row of it,
// and taking all of it in or none.

const upload = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('@qualy/plugin-storage/client', async (original) => ({
  ...(await original<object>()),
  upload,
}))

afterEach(() => page.viewport(DEFAULT_VIEWPORT.width, DEFAULT_VIEWPORT.height))

const dialog = () => page.getByTestId('import-dialog')
const says = () => page.getByTestId('work-says')
const act = () => dialog().getByRole('button', { name: /^导入( \d+ 条)?$/ })
const said = () => new URL(addressNow(), 'http://here').searchParams

const row = (rowNo: number, over: Partial<PreviewDto['rows'][number]> = {}) => ({
  rowNo,
  businessNo: numberOf(rowNo),
  displayNameFromFile: `参评人${String(rowNo)}`,
  matchedParticipant: {
    id: participantId(rowNo),
    displayName: `参评人${String(rowNo)}`,
    businessNo: numberOf(rowNo),
  },
  payloadPreview: { times: rowNo },
  recognitionPreview: { 'rec-times': String(rowNo) },
  basis: '年级考勤通报',
  issues: [],
  ...over,
})
const issue = (severity: 'error' | 'warning', field: string | null, reason: string) => ({
  severity,
  field,
  reason,
})
const WRONG = row(3, {
  payloadPreview: {},
  issues: [issue('error', 'evidence.times', 'integer-syntax')],
})
const UNSURE = row(4, {
  displayNameFromFile: '王书伟',
  matchedParticipant: { id: participantId(4), displayName: '王书晨', businessNo: numberOf(4) },
  issues: [issue('warning', 'displayName', 'name-mismatch')],
})
const NOBODY = row(5, {
  businessNo: '',
  displayNameFromFile: '',
  matchedParticipant: null,
  payloadPreview: {},
  recognitionPreview: {},
  basis: '',
  issues: [issue('error', 'businessNo', 'participant-not-found')],
})

const previewOf = (rows: PreviewDto['rows'], blank = 0): PreviewDto => {
  const errors = rows.filter((one) =>
    one.issues.some(({ severity }) => severity === 'error'),
  ).length
  return {
    item: { id: ABSENCE, title: '早晚自习缺勤', revisionId: 'absence-1' },
    summary: {
      rows: rows.length,
      valid: rows.length - errors,
      warnings: rows.filter((one) => one.issues.some(({ severity }) => severity === 'warning'))
        .length,
      errors,
      blank,
    },
    rows,
    canCommit: errors === 0,
  }
}

const doors = (rows: PreviewDto['rows'], over: Record<string, unknown> = {}) => ({
  prepareAdministrativeImportUpload: vi.fn(() =>
    Effect.succeed({
      reservationId: 'reserved-1',
      attachmentId: 'file-1',
      grant: { driver: 'local', payload: {} },
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    }),
  ),
  completeAdministrativeImportUpload: vi.fn(() =>
    Effect.succeed({
      id: 'file-1',
      filename: '早晚自习缺勤.xlsx',
      declaredMime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      size: '8400',
      status: 'staged',
    }),
  ),
  previewAdministrativeImport: vi.fn((_: { payload: Record<string, unknown> }) =>
    Effect.succeed(previewOf(rows)),
  ),
  commitAdministrativeImport: vi.fn((_: { payload: Record<string, unknown> }) =>
    Effect.succeed({ importId: 'import-1', importedCount: rows.length }),
  ),
  ...over,
})

const open = async (stubs: Record<string, unknown> = {}, scene: OfficeScene = {}, width = 1440) => {
  await page.viewport(width, 900)
  await openOffice({ at: `?item=${ABSENCE}`, ...scene, stubs: { ...doors([]), ...stubs } })
  await page.getByRole('button', { name: '导入', exact: true }).click()
  await expect.element(dialog()).toBeVisible()
}

const choose = async () => {
  const input = dialog().element().querySelector<HTMLInputElement>('input[type=file]')!
  await userEvent.upload(
    input,
    new File(['rows'], '早晚自习缺勤.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  )
}

describe('before there is a file', () => {
  it('says what the template asks for, column by column', async () => {
    await open()
    const columns = page.getByTestId('import-columns')
    await expect.element(columns).toMatchTextContent('学工号必填用于对应参评人')
    await expect.element(columns).toMatchTextContent('姓名选填与名单核对')
    await expect.element(columns).toMatchTextContent('缺勤次数必填整数')
    await expect.element(columns).toMatchTextContent('认定理由选填未填写时使用默认认定理由')
    await expect.element(says()).toHaveTextContent('请选择名单文件')
    await expect.element(act()).toBeDisabled()
  })

  it('hands out the template with nobody in it, whoever has none yet, or everybody', async () => {
    const administrativeImportTemplate = vi.fn((_: unknown) => Effect.fail(apiError('INTERNAL')))
    await open({ administrativeImportTemplate })
    await dialog().getByRole('button', { name: '下载模板' }).click()
    await expect.element(page.getByRole('menuitem', { name: /空白模板/ })).toBeVisible()
    // two of the seven have it recorded
    const open5 = page.getByRole('menuitem', { name: /含未认定的参评人/ })
    await expect.element(open5).toMatchTextContent('5 人')
    await expect
      .element(page.getByRole('menuitem', { name: /含全部参评人/ }))
      .toMatchTextContent('7 人')
    await open5.click()
    await expect.poll(() => administrativeImportTemplate.mock.calls.length).toBe(1)
    expect(administrativeImportTemplate.mock.calls[0]![0]).toMatchObject({
      params: { itemId: ABSENCE },
      query: { people: 'open' },
    })
  })

  it('takes no list for a question that insists on a file with every one', async () => {
    await open({
      describeAdministrativeImportColumns: () =>
        Effect.succeed({ columns: [], mostRows: 2000, refused: 'attachment-required' }),
    })
    await expect.element(says()).toHaveTextContent('该项目要求附件，不能通过名单导入')
    await expect.element(act()).toBeDisabled()
  })
})

describe('what the file says', () => {
  it('is taken in as it is where nothing is wrong with it', async () => {
    const stubs = doors([row(2), row(3)])
    await open(stubs)
    await choose()
    await expect.element(page.getByTestId('import-file')).toMatchTextContent('早晚自习缺勤.xlsx')
    await expect.element(page.getByText('全部行均可导入')).toBeVisible()
    await dialog()
      .getByRole('textbox', { name: /^默认认定理由/ })
      .fill('年级考勤通报')
    // the rows that give none are held against it before it is taken in
    await expect
      .poll(() => stubs.previewAdministrativeImport.mock.calls.at(-1)?.[0].payload['defaultBasis'])
      .toBe('年级考勤通报')
    await expect.element(act()).toBeEnabled()
    await expect.element(act()).toHaveTextContent('导入 2 条')
    await act().click()
    await expect.poll(() => stubs.commitAdministrativeImport.mock.calls.length).toBe(1)
    expect(stubs.commitAdministrativeImport.mock.calls[0]![0]).toMatchObject({
      params: { batchId: BATCH_ID },
      payload: {
        attachmentId: 'file-1',
        itemId: ABSENCE,
        expectedItemRevisionId: 'absence-1',
        defaultBasis: '年级考勤通报',
        confirmWarnings: false,
      },
    })
    await expect.poll(() => dialog().elements().length).toBe(0)
    expect(said().get('item')).toBe(ABSENCE)
  })

  it('says how many of a list with everybody in it nothing is said of', async () => {
    await open(
      doors([], { previewAdministrativeImport: () => Effect.succeed(previewOf([row(2)], 884)) }),
    )
    await choose()
    await expect
      .element(page.getByTestId('import-blank'))
      .toHaveTextContent('另有 884 行只有人员信息，未填写内容，不会导入')
    await expect.element(act()).toHaveTextContent('导入 1 条')
  })

  it('is not taken in while a row of it is wrong, and shows those rows first', async () => {
    await open(doors([row(2), WRONG, UNSURE, NOBODY]))
    await choose()
    const list = page.getByRole('table', { name: '名单内容' })
    await expect.poll(() => list.getByRole('row').elements().length).toBe(4)
    await expect.element(list).toMatchTextContent('缺勤次数：不是整数')
    await expect.element(list).toMatchTextContent('姓名与名单不一致，名单中为王书晨')
    await expect.element(list).toMatchTextContent('该学工号不在您可认定的名单中')
    // somebody out of reach is only told of by their row
    await expect.element(list.getByRole('row').nth(3)).toMatchTextContent('5未找到')
    await expect.element(says()).toHaveTextContent('2 行有错误，请改正后重新选择文件')
    await expect.element(act()).toBeDisabled()
    const keys = dialog().getByRole('group', { name: '按核对结果筛选' })
    await keys.getByRole('button', { name: /^全部/ }).click()
    await expect.poll(() => list.getByRole('row').elements().length).toBe(5)
    await expect.element(list).toMatchTextContent('可以导入')
    await keys.getByRole('button', { name: /^需核对/ }).click()
    await expect.poll(() => list.getByRole('row').elements().length).toBe(2)
  })

  it('wants what is doubtful looked at before it is taken in', async () => {
    const stubs = doors([row(2), UNSURE])
    await open(stubs)
    await choose()
    await expect.element(says()).toHaveTextContent('请先核对标记为需核对的行')
    await expect.element(act()).toBeDisabled()
    await dialog().getByRole('checkbox', { name: '已核对 1 行需核对的记录' }).click()
    await act().click()
    await expect.poll(() => stubs.commitAdministrativeImport.mock.calls.length).toBe(1)
    expect(stubs.commitAdministrativeImport.mock.calls[0]![0].payload).toMatchObject({
      confirmWarnings: true,
    })
  })

  it('that is no list of this question says why, and takes another', async () => {
    await open(
      doors([], {
        previewAdministrativeImport: () =>
          Effect.fail(
            apiError('ASSESSMENT_ADMINISTRATIVE_IMPORT_INVALID', {
              issues: [issue('error', null, 'template-for-another-item')],
            }),
          ),
      }),
    )
    await choose()
    await expect
      .element(page.getByTestId('import-refused'))
      .toMatchTextContent('该模板是其他认定项目的，请下载本项目的模板')
    await expect.element(act()).toBeDisabled()
    await dialog().getByRole('button', { name: '重新选择' }).click()
    await expect.element(page.getByTestId('import-columns')).toBeVisible()
  })

  it('says that another file is being read, and not that this one is wrong', async () => {
    await open(
      doors([], {
        previewAdministrativeImport: () =>
          Effect.fail(apiError('ASSESSMENT_ADMINISTRATIVE_IMPORT_BUSY')),
      }),
    )
    await choose()
    await expect.element(page.getByTestId('import-refused')).toMatchTextContent(/正在|稍后/)
  })

  it('stays with why it was refused at the last press, and is looked at again', async () => {
    const stubs = doors([row(2)], {
      commitAdministrativeImport: () =>
        Effect.fail(
          apiError('ASSESSMENT_ADMINISTRATIVE_IMPORT_INVALID', {
            issues: [issue('error', 'businessNo', 'participant-not-found')],
          }),
        ),
    })
    await open(stubs)
    await choose()
    await expect.element(act()).toBeEnabled()
    const looked = stubs.previewAdministrativeImport.mock.calls.length
    await act().click()
    await expect.element(dialog().getByRole('alert').first()).toBeVisible()
    await expect
      .poll(() => stubs.previewAdministrativeImport.mock.calls.length)
      .toBeGreaterThan(looked)
  })
})

describe('in the hand', () => {
  it('reads the file and what it says down one page', async () => {
    await open(doors([row(2), WRONG]), {}, 390)
    await choose()
    await expect.element(dialog().getByText('缺勤次数：不是整数').last()).toBeVisible()
    await expect.element(says()).toHaveTextContent('1 行有错误，请改正后重新选择文件')
    expect(document.documentElement.scrollWidth).toBe(390)
  })
})
