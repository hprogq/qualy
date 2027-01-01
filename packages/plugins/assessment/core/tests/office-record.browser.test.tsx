import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import {
  ABSENCE,
  AWARD,
  CLASS_1,
  CLASS_3,
  DEFAULT_VIEWPORT,
  LEVEL,
  NETWORK,
  numberOf,
  openOffice,
  type OfficeScene,
  participantId,
  SOFTWARE,
  TARGETS,
  targetsOf,
} from './support/office-pages.tsx'
import { apiError } from './support/screen.tsx'

// Recording one determination for one person or for many, in one window: whom
// it is about on the left, what and why on the right, and what it comes to at
// the foot.

afterEach(() => page.viewport(DEFAULT_VIEWPORT.width, DEFAULT_VIEWPORT.height))

const dialog = () => page.getByTestId('record-dialog')
const unit = (id: string) => dialog().getByRole('checkbox', { name: id })
const taken = () => page.getByTestId('taken-many')
const says = () => page.getByTestId('work-says')
const act = () => dialog().getByRole('button', { name: /^认定( \d+ 人)?$/ })
const find = () => dialog().getByRole('searchbox').first()
const times = () => dialog().getByRole('textbox', { name: /^缺勤次数/ })
const why = () => dialog().getByRole('textbox', { name: /^认定理由/ })

const recorded = () => ({
  previewRecordTargets: vi.fn(({ payload }: { payload: { target: { units?: unknown[] } } }) =>
    Effect.succeed({
      people: payload.target.units === undefined ? 1 : 2,
      refused: [] as { participantId: string; reason: string }[],
      stamp: 'stamp-1',
    }),
  ),
  recordForPeople: vi.fn((_: { payload: Record<string, unknown> }) =>
    Effect.succeed({ operationId: 'act-1', recordedCount: 2 }),
  ),
})

const open = async (scene: OfficeScene = {}, at = `?item=${ABSENCE}`, width = 1440) => {
  await page.viewport(width, 900)
  await openOffice({ ...scene, at })
  await page.getByRole('button', { name: '认定', exact: true }).click()
  await expect.element(dialog()).toBeVisible()
}

describe('whom it is about', () => {
  it('is chosen by unit, counted by who can be, and told in as few units as say it', async () => {
    const doors = recorded()
    await open({ stubs: doors })
    // what everything is under, and nobody stands at, is no choice of its own
    await expect.element(unit('选择全部参评人')).toBeVisible()
    expect(dialog().getByText('信息学院').elements()).toHaveLength(0)
    await expect.element(dialog().getByText('软件 1 班')).toBeVisible()
    await unit('选择软件 1 班').click()
    await expect.element(taken()).toHaveTextContent('已选 2 人')
    await expect.element(unit('选择软件工程')).toBePartiallyChecked()
    await times().fill('5')
    await why().fill('年级考勤通报')
    await expect.element(page.getByTestId('record-worth')).toMatchTextContent('−2.50')
    await expect.element(says()).toHaveTextContent('为 2 人认定，每人 −2.50 分')
    await act().click()
    await expect.poll(() => doors.recordForPeople.mock.calls.length).toBe(1)
    const sent = doors.recordForPeople.mock.calls[0]![0].payload
    expect(sent).toMatchObject({
      itemId: ABSENCE,
      expectedItemRevisionId: 'absence-1',
      target: { units: [{ unitId: CLASS_1, whole: true }] },
      stamp: 'stamp-1',
      payload: { times: 5 },
      recognition: { values: { 'rec-times': '5' } },
      basis: '年级考勤通报',
    })
    await expect.poll(() => dialog().elements().length).toBe(0)
  })

  it('may be people who stand at a unit that has others below it', async () => {
    await open()
    await expect.element(dialog().getByText('直属人员')).toBeVisible()
    await unit('选择直属人员').click()
    await expect.element(taken()).toHaveTextContent('已选 1 人')
    await expect.element(unit('选择网络工程')).toBePartiallyChecked()
    await unit('选择网络工程').click()
    await expect.element(taken()).toHaveTextContent('已选 2 人')
    await expect.element(unit('选择网工 3 班')).toBeChecked()
  })

  it('is seen one by one in a unit, with why somebody cannot be', async () => {
    const doors = recorded()
    await open({ stubs: doors })
    await dialog()
      .getByRole('button', { name: /^软件 1 班/ })
      .click()
    await expect.element(dialog().getByText('可认定 2 人')).toBeVisible()
    await expect.element(dialog().getByText('已认定', { exact: true })).toBeVisible()
    expect(unit('选择周予安').elements()).toHaveLength(0)
    await dialog().getByRole('button', { name: '全选' }).click()
    await unit('选择王晓').click()
    await expect.element(taken()).toHaveTextContent('已选 1 人')
    await dialog().getByRole('button', { name: '返回单位' }).click()
    await expect.element(unit('选择软件 1 班')).toBePartiallyChecked()
    // looked at: the unit, with how many of it, and not somebody at a time
    await dialog().getByRole('button', { name: '查看', exact: true }).click()
    await expect.element(dialog().getByText('1 / 2 人')).toBeVisible()
    await dialog().getByRole('button', { name: '移除软件 1 班' }).click()
    await expect.element(taken()).toHaveTextContent('尚未选择')
  })

  it('is found by name or number, whichever unit they are in', async () => {
    await open()
    await find().fill('何慧')
    await expect.element(dialog().getByText('“何慧”的搜索结果')).toBeVisible()
    await unit('选择何慧').click()
    await expect.element(taken()).toHaveTextContent('已选 1 人')
    await dialog().getByRole('button', { name: '返回单位' }).click()
    await expect.element(find()).toHaveValue('')
    await expect.element(unit('选择网络工程')).toBePartiallyChecked()
  })

  it('is taken from a pasted list, telling apart who was not found and who cannot be', async () => {
    const doors = recorded()
    await open({ stubs: doors })
    await find().click()
    const list = new DataTransfer()
    list.setData('text/plain', [numberOf(1), numberOf(2), numberOf(3), '2023149901'].join('\n'))
    find()
      .element()
      .dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: list, bubbles: true, cancelable: true }),
      )
    await expect.element(dialog().getByText('粘贴的 4 个学工号')).toBeVisible()
    const group = (name: string) => dialog().getByRole('region', { name, exact: true })
    await expect.element(group('未找到')).toMatchTextContent('2023149901')
    await expect.element(group('未找到')).toMatchTextContent('不在您可认定的名单中')
    await expect.element(group('无法认定')).toMatchTextContent('周予安')
    await expect.element(group('可认定')).toMatchTextContent('李明')
    await expect.element(taken()).toHaveTextContent('已选 2 人')
  })

  it('says why nobody can be, where the stage does not take the question', async () => {
    await open({
      stubs: {
        getRecordTargets: () =>
          Effect.succeed({ ...targetsOf(TARGETS), shut: 'item-out-of-scope' }),
      },
    })
    await expect
      .element(page.getByTestId('nobody-to-record'))
      .toHaveTextContent('当前阶段不包括该项目')
    await expect.element(act()).toBeDisabled()
  })

  it('is read again where it could not be', async () => {
    let fails = true
    await open({
      stubs: {
        getRecordTargets: () =>
          fails ? Effect.fail(apiError('INTERNAL')) : Effect.succeed(targetsOf(TARGETS)),
      },
    })
    const again = dialog().getByRole('button', { name: '重试' })
    await expect.element(again).toBeVisible()
    fails = false
    await again.click()
    await expect.element(unit('选择软件 1 班')).toBeVisible()
  })

  it('stands open on its first level in an organization of hundreds of units', async () => {
    const many = Array.from({ length: 90 }, (_, at) => ({
      id: `unit-${String(at)}`,
      name: `第 ${String(at + 1)} 班`,
      parentId: at % 2 === 0 ? SOFTWARE : NETWORK,
      free: 1,
      full: 0,
      shut: 0,
    }))
    const { units } = targetsOf([])
    await open({
      stubs: {
        getRecordTargets: () =>
          Effect.succeed({
            ...targetsOf([]),
            units: [...units.filter(({ id }) => id !== CLASS_3), ...many],
          }),
      },
    })
    await expect.element(unit('选择软件工程')).toBeVisible()
    expect(dialog().getByText('第 1 班', { exact: true }).elements()).toHaveLength(0)
    await dialog()
      .getByRole('button', { name: /^软件工程/ })
      .click()
    await expect.element(dialog().getByText('第 1 班', { exact: true })).toBeVisible()
  })
})

describe('what is determined', () => {
  it('is asked once: a level is the determination, and a count is worked out of the field', async () => {
    const doors = recorded()
    await open({ stubs: doors }, `?item=${AWARD}`)
    await unit('选择软件 1 班').click()
    // the level the form asks for is the one that is determined, under the form's own name
    await expect.element(dialog().getByLabelText(/^荣誉级别/)).toBeVisible()
    expect(
      dialog()
        .getByLabelText(/^认定级别/)
        .elements(),
    ).toHaveLength(0)
    await expect.element(says()).toHaveTextContent('请填写荣誉名称')
    await dialog()
      .getByRole('textbox', { name: /^荣誉名称/ })
      .fill('优秀团员')
    await expect.element(says()).toHaveTextContent('请填写荣誉级别')
    await dialog()
      .getByRole('combobox', { name: /^荣誉级别/ })
      .click()
    await page.getByRole('option', { name: '国家级' }).click()
    await expect.element(says()).toHaveTextContent('请填写认定理由')
    await why().fill('校团委表彰决定')
    await act().click()
    await expect.poll(() => doors.recordForPeople.mock.calls.length).toBe(1)
    const sent = doors.recordForPeople.mock.calls[0]![0].payload as {
      payload: Record<string, unknown>
      recognition: { values: unknown }
    }
    expect(sent.recognition.values).toEqual({ 'rec-level': 'national' })
    // the server writes the field from it
    expect(sent.payload).toEqual({ name: '优秀团员' })
  })

  it('holds what the judge or the formula would refuse, saying so while it can be changed', async () => {
    let answer: unknown = {
      issues: [{ recognitionId: 'rec-times', reason: 'out-of-range' }],
      amount: null,
      refusal: null,
    }
    await open({ stubs: { previewRecordDetermination: () => Effect.succeed(answer) } })
    await unit('选择软件 1 班').click()
    await times().fill('500')
    await why().fill('年级考勤通报')
    await expect.element(says()).toHaveTextContent('请改正缺勤次数')
    await expect.element(act()).toBeDisabled()
    answer = { issues: [], amount: null, refusal: '缺勤次数不能超过 30' }
    await times().fill('31')
    await expect.element(says()).toHaveTextContent('当前计分规则不接受该内容：缺勤次数不能超过 30')
    await expect.element(act()).toBeDisabled()
  })

  it('takes files for one person, and says so in their place for several', async () => {
    await open({}, `?item=${AWARD}`)
    await unit('选择软件 1 班').click()
    await expect.element(dialog().getByText('仅为 1 人认定时可以添加附件')).toBeVisible()
    await unit('选择软件 1 班').click()
    await unit('选择直属人员').click()
    await expect
      .poll(() => dialog().getByText('仅为 1 人认定时可以添加附件').elements().length)
      .toBe(0)
    expect(dialog().element().querySelector('input[type=file]')).not.toBe(null)
  })

  it('waits for a file that is still on its way', async () => {
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    await open(
      {
        stubs: {
          // the ticket is held until the test lets go of it, and then refused
          prepareAttachmentUpload: () =>
            Effect.flatMap(
              Effect.promise(() => held),
              () => Effect.fail(apiError('ASSESSMENT_ENTRY_ACTION_REFUSED', { reason: 'other' })),
            ),
        },
      },
      `?item=${AWARD}`,
    )
    await unit('选择直属人员').click()
    await dialog()
      .getByRole('textbox', { name: /^荣誉名称/ })
      .fill('优秀团员')
    await dialog()
      .getByLabelText(/^荣誉级别/)
      .click()
    await page.getByRole('option', { name: '国家级' }).click()
    await why().fill('校团委表彰决定')
    await expect.element(act()).toBeEnabled()
    await userEvent.upload(
      dialog().element().querySelector<HTMLInputElement>('input[type="file"]')!,
      new File(['%PDF'], 'certificate.pdf', { type: 'application/pdf' }),
    )
    await expect.element(says()).toHaveTextContent('文件正在上传')
    await expect.element(act()).toBeDisabled()
    release()
    await expect.element(act()).toBeEnabled()
  })

  it('carries a determination named like nothing else as it is', async () => {
    // what a determination is called is the question's to choose, and
    // `__proto__` is a legal name: it travels as a value of its own
    const doors = recorded()
    await open({
      stubs: {
        ...doors,
        getRecognitionContract: () =>
          Effect.succeed({
            contract: {
              itemRevisionId: 'absence-1',
              fields: [{ id: '__proto__', schema: LEVEL }],
              defaults: [],
            },
          }),
      },
    })
    await unit('选择软件 1 班').click()
    await times().fill('5')
    await dialog()
      .getByLabelText(/^认定级别/)
      .click()
    await page.getByRole('option', { name: '国家级' }).click()
    await why().fill('年级考勤通报')
    await act().click()
    await expect.poll(() => doors.recordForPeople.mock.calls.length).toBe(1)
    const { values } = doors.recordForPeople.mock.calls[0]![0].payload['recognition'] as {
      values: object
    }
    expect(Object.getOwnPropertyDescriptor(values, '__proto__')?.value).toBe('national')
  })

  it('is kept while the people it is about change, and begins anew on another question', async () => {
    await open()
    await times().fill('5')
    await why().fill('年级考勤通报')
    await unit('选择软件 1 班').click()
    await expect.element(times()).toHaveValue('5')
    await dialog().getByRole('button', { name: '选择认定项目' }).click()
    await page.getByRole('searchbox', { name: '项目名称' }).fill('荣誉')
    await page
      .getByRole('button', { name: /^荣誉称号/ })
      .last()
      .click()
    await expect.element(dialog().getByRole('textbox', { name: /^荣誉名称/ })).toHaveValue('')
    await expect.element(why()).toHaveValue('')
    await expect.element(taken()).toHaveTextContent('尚未选择')
  })

  it('waits for a question where none is open yet', async () => {
    await open({}, '')
    await expect.element(says()).toHaveTextContent('请选择认定项目')
    await page
      .getByRole('button', { name: /^早晚自习缺勤/ })
      .last()
      .click()
    await expect.element(says()).toHaveTextContent('请选择认定对象')
  })
})

describe('the press that records it', () => {
  const filled = async (stubs: Record<string, unknown>) => {
    await open({ stubs })
    await unit('选择软件 1 班').click()
    await times().fill('5')
    await why().fill('年级考勤通报')
    await expect.element(act()).toBeEnabled()
  }

  it('records for nobody somebody was not shown, and says that they have changed', async () => {
    const doors = recorded()
    doors.previewRecordTargets.mockImplementation(() =>
      Effect.succeed({ people: 1, refused: [], stamp: 'stamp-2' }),
    )
    await filled(doors)
    await act().click()
    await expect.element(dialog().getByText('认定对象已有变化，请核对人数后再次提交')).toBeVisible()
    expect(doors.recordForPeople.mock.calls).toHaveLength(0)
  })

  it('sent again after its answer was lost is the same act, and another once it says something else', async () => {
    const doors = recorded()
    const lost = vi.fn((_: { payload: Record<string, unknown> }) =>
      Effect.fail(apiError('INTERNAL')),
    )
    await filled({ ...doors, recordForPeople: lost })
    await act().click()
    await expect.poll(() => lost.mock.calls.length).toBe(1)
    await expect.element(act()).toBeEnabled()
    await act().click()
    await expect.poll(() => lost.mock.calls.length).toBe(2)
    await why().fill('年级考勤通报（更正）')
    await act().click()
    await expect.poll(() => lost.mock.calls.length).toBe(3)
    const keys = lost.mock.calls.map(([{ payload }]) => payload['idempotencyKey'])
    expect(keys[0]).toBe(keys[1])
    expect(keys[2]).not.toBe(keys[1])
  })

  it('stays on whoever has none yet when it was from there', async () => {
    const doors = recorded()
    await page.viewport(1440, 900)
    await openOffice({ stubs: doors, at: `?item=${ABSENCE}&tab=open` })
    await page.getByRole('button', { name: '为李明认定' }).click()
    await expect.element(taken()).toHaveTextContent('已选 1 人')
    await times().fill('5')
    await why().fill('年级考勤通报')
    await act().click()
    await expect.poll(() => doors.recordForPeople.mock.calls.length).toBe(1)
    expect(doors.recordForPeople.mock.calls[0]![0].payload['target']).toEqual({
      people: [participantId(2)],
    })
    await expect.poll(() => dialog().elements().length).toBe(0)
    await expect
      .element(page.getByRole('tab', { name: /^未认定/ }))
      .toHaveAttribute('aria-selected', 'true')
  })
})

describe('in the hand', () => {
  it('asks for the question with the whole window, and is led back to it', async () => {
    await open({}, '', 390)
    const questions = () =>
      dialog().getByRole('group', { name: '选择认定项目' }).getByRole('button').elements()
    await expect.poll(() => questions().length).toBeGreaterThan(1)
    // each on a line of its own: nothing lies over anything else, and all of it is in the window
    const inside = dialog().element().getBoundingClientRect()
    const rows = questions().map((row) => row.getBoundingClientRect())
    rows.forEach((row, at) => {
      expect(row.height).toBeGreaterThanOrEqual(44)
      expect(row.left).toBeGreaterThanOrEqual(inside.left)
      expect(row.right).toBeLessThanOrEqual(inside.right)
      if (at > 0) expect(row.top).toBeGreaterThanOrEqual(rows[at - 1]!.bottom)
    })
    await dialog()
      .getByRole('button', { name: /^早晚自习缺勤/ })
      .click()
    await expect.element(unit('选择软件 1 班')).toBeVisible()
    await dialog().getByRole('button', { name: '选择认定项目' }).click()
    await expect.poll(() => questions().length).toBeGreaterThan(1)
    expect(questions().filter((row) => row.getAttribute('aria-pressed') === 'true')).toHaveLength(1)
    expect(document.documentElement.scrollWidth).toBe(390)
  })

  it('goes from whom to what, one at a time', async () => {
    const doors = recorded()
    await open({ stubs: doors }, `?item=${ABSENCE}`, 390)
    const next = dialog().getByRole('button', { name: '下一步' })
    await expect.element(next).toBeDisabled()
    await unit('选择软件 1 班').click()
    await next.click()
    await times().fill('5')
    await why().fill('年级考勤通报')
    await expect.element(says()).toMatchTextContent('为 2 人认定')
    await act().click()
    await expect.poll(() => doors.recordForPeople.mock.calls.length).toBe(1)
    expect(document.documentElement.scrollWidth).toBe(390)
  })
})
