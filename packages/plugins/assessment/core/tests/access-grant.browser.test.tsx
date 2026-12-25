import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import {
  CLASS_1,
  CLASS_2,
  CLASS_3,
  DAY,
  NOW,
  person,
  R_CLASS,
  R_MAJOR,
  roundOf,
  staffScreen,
} from './support/staff-scene.tsx'
import { apiError } from './support/screen.tsx'

// Bringing people into a round for its own while: chosen by unit, by name or
// by a pasted list, given a role each at their own unit or at the ones named,
// until some time - one at a time here, or as a list from a file.

const grant = page.getByTestId('grant-dialog')
const sums = grant.getByTestId('grant-sums')
const act = grant.getByRole('button', { name: /^(授权|任命|移交)/ }).last()

const role = async (name: string) => {
  await grant.getByTestId('choose-role').click()
  await page
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .last()
    .click()
}

afterEach(async () => {
  await page.viewport(1280, 800)
})

describe('bringing people in', () => {
  it('gives each the role at a unit of their own, and leaves out who has it', async () => {
    const world = roundOf()
    await staffScreen(world)
    await page.getByRole('button', { name: '临时授权', exact: true }).click()
    await expect.element(grant).toMatchTextContent(/尚未选择人员/)
    await grant.getByRole('checkbox', { name: '选择软件 1 班' }).click()
    await grant.getByRole('checkbox', { name: '选择软件 2 班' }).click()
    await grant.getByRole('checkbox', { name: '选择信息学院', exact: true }).click()
    await expect.element(grant).toMatchTextContent(/尚未选择角色/)
    await role('班级审核员')
    // whoever teaches is in no class, and has to be given a unit by name
    await expect
      .element(grant.getByTestId('unplaced'))
      .toMatchTextContent(/不在任何班级中，需要指定单位/)
    await expect.element(sums).toMatchTextContent(/新增授权\s*3 人，3 项/)
    await expect.element(sums).toMatchTextContent(/已有相同授权\s*3 项，不重复授权/)
    await grant.getByRole('textbox', { name: '说明（可选）' }).fill('期末集中审核')
    await act.click()
    await expect.element(grant).not.toBeInTheDocument()
    const lent = world.sources.filter(({ origin }) => origin === 'explicit')
    expect(lent.map(({ userId, orgNodeId }) => [userId, orgNodeId])).toEqual(
      expect.arrayContaining([
        [person(7), CLASS_2],
        [person(6), CLASS_3],
        [person(8), CLASS_3],
      ]),
    )
    expect(lent.at(-1)?.note).toBe('期末集中审核')
  })

  it('gives it at the units that are named, until a stage ends', async () => {
    const world = roundOf()
    const makeAppointments = vi.fn((_: { payload: Record<string, unknown> }) =>
      Effect.succeed({ made: 2, people: 1, skipped: 0 }),
    )
    await staffScreen(world, { stubs: { makeAppointments } })
    await page.getByRole('button', { name: '临时授权', exact: true }).click()
    const seek = grant.getByRole('searchbox').or(grant.getByRole('textbox')).first()
    await seek.fill('周景')
    await grant.getByRole('checkbox', { name: '选择周景行' }).click()
    await role('班级审核员')
    await grant.getByRole('radio', { name: '指定单位' }).click({ force: true })
    await expect.element(grant).toMatchTextContent(/尚未指定单位/)
    await grant.getByTestId('add-unit').click()
    const units = page.getByRole('dialog', { name: '指定单位' })
    await expect.element(units.getByData('unit', CLASS_3)).toMatchTextContent(/缺少审核人/)
    await units.getByRole('checkbox', { name: /网工 3 班/ }).click()
    await units.getByRole('checkbox', { name: /软件 1 班/ }).click()
    await userEvent.keyboard('{Escape}')
    await grant.getByRole('radio', { name: '至「申诉处理」结束' }).click({ force: true })
    await expect.element(sums).toMatchTextContent(/1 人，2 项/)
    await expect.element(sums).toMatchTextContent(/2 个单位将增加审核人/)
    await act.click()
    await expect.poll(() => makeAppointments.mock.calls.length).toBe(1)
    expect(makeAppointments.mock.calls[0]![0].payload).toMatchObject({
      who: { people: [person(9)] },
      roleId: R_CLASS,
      at: { kind: 'named', unitIds: [CLASS_3, CLASS_1] },
      until: new Date(NOW + 9 * DAY).toISOString(),
      note: null,
      from: null,
    })
  })

  it('takes a pasted list, and says whom it does not know', async () => {
    await staffScreen(roundOf())
    await page.getByRole('button', { name: '临时授权', exact: true }).click()
    const seek = grant.getByRole('searchbox').or(grant.getByRole('textbox')).first()
    await seek.click()
    await seek.fill('2023001 2023004 9999999')
    await userEvent.keyboard('{Enter}')
    await expect.element(grant).toMatchTextContent(/粘贴的 3 个学工号/)
    await expect.element(grant).toMatchTextContent(/未找到\s*1.*9999999/)
    await expect.element(grant.getByTestId('taken-many')).toMatchTextContent('已选 2 人')
    // what they hold in the round already stands beside them
    await expect.element(grant.getByData('person', person(3))).toMatchTextContent(/班级审核员/)
  })

  it('says why a role cannot be given, and says no more than the server does', async () => {
    const world = roundOf()
    await staffScreen(world, {
      stubs: {
        makeAppointments: () =>
          Effect.fail(apiError('ASSESSMENT_ACCESS_INVALID', { reason: 'too-many' })),
      },
    })
    await page.getByRole('button', { name: '临时授权', exact: true }).click()
    await grant.getByRole('checkbox', { name: '选择网工 3 班' }).click()
    await grant.getByTestId('choose-role').click()
    const refused = page.getByRole('button', { name: /^机构管理员/ })
    await expect.element(refused).toBeDisabled()
    await expect.element(refused).toMatchTextContent(/含有本批次之外的权限/)
    await page
      .getByRole('button', { name: /^班级审核员/ })
      .last()
      .click()
    await expect.element(act).toBeEnabled()
    await act.click()
    await expect.element(grant).toMatchTextContent(/一次授权不能超过 2,000 项/)
  })
})

describe('handing review work over', () => {
  it('gives it to somebody else, and stops the one who had it', async () => {
    const world = roundOf()
    await staffScreen(world, { at: `?person=${person(5)}` })
    await page.getByRole('button', { name: '移交审核工作' }).click()
    await expect.element(grant).toMatchTextContent(/移交审核工作.*冯晨的审核工作，软件 2 班/)
    await expect.element(grant.getByTestId('choose-role')).toMatchTextContent('班级审核员')
    await grant.getByRole('checkbox', { name: '选择网工 3 班' }).click()
    await expect
      .element(grant.getByRole('checkbox', { name: '同时停用冯晨的审核申报' }))
      .toBeChecked()
    await expect.element(act).toBeEnabled()
    await act.click()
    await expect.element(grant).not.toBeInTheDocument()
    expect(world.denials).toContainEqual(
      expect.objectContaining({ userId: person(5), code: 'assessment.review.process' }),
    )
    expect(
      world.sources
        .filter(({ origin, orgNodeId }) => origin === 'explicit' && orgNodeId === CLASS_2)
        .map(({ userId }) => userId),
    ).toEqual([person(6), person(8)])
  })
})

describe('a list from a file', () => {
  const rows = [
    ['new', null, '周景行', 'T1009', '专业审核员', '网络工程'],
    ['standing', null, '陈奕', '2023004', '专业审核员', '网络工程'],
    ['fault', 'no-person', '', '9999999', '专业审核员', '软件工程'],
  ].map(([result, fault, name, number, roleName, unit], at) => ({
    line: at + 2,
    number,
    name,
    role: roleName,
    unit,
    result,
    fault,
  }))

  it('says what is wrong with each line, and does the rest once those are left out', async () => {
    const importAppointments = vi.fn((_: { payload: Record<string, unknown> }) =>
      Effect.succeed({ made: 1, skipped: 2 }),
    )
    await staffScreen(roundOf(), {
      stubs: {
        previewAppointmentImport: () => Effect.succeed({ rows }),
        importAppointments,
      },
    })
    await page.getByRole('button', { name: '导入', exact: true }).click()
    const bring = page.getByTestId('staff-import')
    await expect.element(bring).toMatchTextContent(/审核分工模板.*共 5 行/)
    const input = bring.element().querySelector<HTMLInputElement>('input[type="file"]')!
    await userEvent.upload(input, new File(['学工号,角色,单位'], '名单.csv', { type: 'text/csv' }))
    await expect.element(bring).toMatchTextContent(/名单\.csv.*3 行/)
    // the wrong ones first, whatever line they are on
    const lines = bring.getByTestId('import-lines').getByData('line')
    await expect.element(lines.nth(0)).toMatchTextContent(/4.*未找到.*9999999.*学工号不存在/)
    await expect.element(lines.nth(1)).toMatchTextContent(/周景行.*可以授权/)
    const key = bring.getByRole('button', { name: '授权 1 项' })
    await expect.element(key).toBeDisabled()
    await bring.getByRole('checkbox', { name: '跳过有错误的 1 行' }).click()
    await key.click()
    await expect.poll(() => importAppointments.mock.calls.length).toBe(1)
    expect(importAppointments.mock.calls[0]![0].payload).toMatchObject({
      filename: '名单.csv',
      skipFaults: true,
    })
    await expect.element(bring).not.toBeInTheDocument()
  })

  it('goes back to choose another where the file cannot be read', async () => {
    await staffScreen(roundOf(), {
      stubs: {
        previewAppointmentImport: () =>
          Effect.fail(apiError('ASSESSMENT_ACCESS_INVALID', { reason: 'columns-missing' })),
      },
    })
    await page.getByRole('button', { name: '导入', exact: true }).click()
    const bring = page.getByTestId('staff-import')
    const input = bring.element().querySelector<HTMLInputElement>('input[type="file"]')!
    await userEvent.upload(input, new File(['x'], '名单.csv', { type: 'text/csv' }))
    await expect.element(bring).toMatchTextContent(/文件缺少必填的列，请使用模板填写/)
    await expect.element(bring).toMatchTextContent(/选择文件，或拖到此处/)
  })
})

describe('a copy taken away', () => {
  it('is of whoever was taken, or of everybody, with the parts that were asked for', async () => {
    const exportAccess = vi.fn((_: { payload: Record<string, unknown> }) =>
      Effect.fail(apiError('ASSESSMENT_EXPORT_TOO_LARGE', { many: 60_000, most: 50_000 })),
    )
    await staffScreen(roundOf(), { stubs: { exportAccess } })
    await page.getByData('row', person(3)).getByRole('checkbox').click()
    await page.getByRole('button', { name: '导出', exact: true }).last().click()
    const dialog = page.getByRole('dialog', { name: '导出人员权限' })
    await expect.element(dialog.getByRole('radio', { name: /所选人员/ })).toBeChecked()
    await dialog.getByRole('checkbox', { name: /授权记录/ }).click()
    await dialog.getByRole('button', { name: '导出 Excel' }).click()
    await expect.poll(() => exportAccess.mock.calls.length).toBe(1)
    expect(exportAccess.mock.calls[0]![0].payload).toEqual({
      whom: { userIds: [person(3)] },
      people: true,
      temporary: true,
      duties: true,
      acts: true,
    })
    await expect.element(dialog).toMatchTextContent(/50,000/)
  })
})

describe('in the hand', () => {
  it('asks whom first, and then as what', async () => {
    await page.viewport(390, 844)
    const world = roundOf()
    await staffScreen(world)
    await page.getByRole('button', { name: '临时授权', exact: true }).click()
    await grant.getByRole('checkbox', { name: '选择软件 2 班' }).click()
    await grant.getByRole('button', { name: '下一步，已选 2 人' }).click()
    await role('专业审核员')
    await expect.element(sums).toMatchTextContent(/2 人，2 项/)
    await act.click()
    await expect.element(grant).not.toBeInTheDocument()
    expect(
      world.sources.filter(({ origin, roleId }) => origin === 'explicit' && roleId === R_MAJOR),
    ).toHaveLength(3)
  })
})
