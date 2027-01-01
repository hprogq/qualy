import { Effect, Stream } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import {
  ABSENCE,
  actId,
  actDetail,
  actOf,
  type Asked,
  AWARD,
  batchOf,
  BATCH_ID,
  DEFAULT_VIEWPORT,
  entryId,
  goBack,
  numberOf,
  openOffice,
  type OfficeScene,
  participantId,
  recordOf,
  recordingFrom,
  recordingUntil,
  RECORDS,
  recordsPageOf,
  unrecordedOf,
} from './support/office-pages.tsx'
import { addressNow, apiError } from './support/screen.tsx'

// What the office records in a round: which records there are, who has none
// yet, what was taken back, each time something was done, one record in full,
// and taking records back. Making them is in suites of its own.

afterEach(() => page.viewport(DEFAULT_VIEWPORT.width, DEFAULT_VIEWPORT.height))

const rows = () => page.getByTestId('office-body').getByRole('row')
const said = () => new URL(addressNow(), 'http://here').searchParams
const key = (name: string) => page.getByRole('button', { name, exact: true })
const tab = (name: string | RegExp) => page.getByRole('tab', { name })
const line = (name: string) => page.getByRole('button', { name: new RegExp(`^${name}`) })
const drawer = () => page.getByRole('dialog')

const open = async (at = '', scene: OfficeScene = {}, width = 1440, height = 900) => {
  await page.viewport(width, height)
  const rendered = await openOffice({ ...scene, at })
  // in the hand a list is a page of its own, under its own name
  const name =
    width < 768 && at !== '' ? page.getByRole('heading', { level: 1 }) : page.getByText('行政认定')
  await expect.element(name.first()).toBeVisible()
  return rendered
}

describe('what the office recorded', () => {
  it('is one table over all questions, with why each was made left out until it is asked for', async () => {
    await open()
    await expect.poll(() => rows().elements().length).toBe(4)
    await expect.element(rows().nth(1)).toMatchTextContent('周予安')
    await expect.element(rows().nth(1)).toMatchTextContent('−2.50')
    await expect.element(rows().nth(1)).toMatchTextContent('已认定')
    await expect.element(rows().nth(2)).toMatchTextContent('申诉处理中')
    await expect.element(rows().nth(3)).toMatchTextContent('荣誉称号')
    const heads = () =>
      page
        .getByTestId('office-body')
        .getByRole('columnheader')
        .elements()
        .map((head) => head.getAttribute('data-column'))
    expect(heads()).toEqual(['person', 'item', 'called', 'recorded', 'worth', 'state'])
    // of one question, its own fields are the columns, and why is among them
    await line('早晚自习缺勤').click()
    await expect
      .poll(heads)
      .toEqual(['person', 'field:times', 'basis', 'recorded', 'worth', 'state'])
    expect(document.documentElement.scrollWidth).toBe(1440)
    expect(document.documentElement.scrollHeight).toBe(900)
  })

  it('counts beside each question who has it recorded and who does not yet', async () => {
    await open()
    const figures = (name: string) =>
      (line(name).element().closest('[data-line], [data-slot]') ?? line(name).element())
        .parentElement!.textContent
    await expect.poll(() => figures('早晚自习缺勤')).toContain('早晚自习缺勤25')
    await expect.poll(() => figures('荣誉称号')).toContain('荣誉称号16')
  })

  it('says until when it may, and offers nothing to press once it may not', async () => {
    await open()
    await expect.element(page.getByTestId('until')).toMatchTextContent(/行政认定.*截止剩余/)
    await expect.element(key('认定')).toBeVisible()
    await expect.element(key('导入')).toBeVisible()
  })

  it('only reads and takes copies while the stage does not open it', async () => {
    await open(`?item=${ABSENCE}`, { timeline: recordingFrom() })
    await expect.element(page.getByTestId('until')).toMatchTextContent(/行政认定.*开放/)
    await expect.element(key('导出')).toBeVisible()
    expect(key('认定').elements()).toHaveLength(0)
    expect(key('导入').elements()).toHaveLength(0)
    // nor is anybody without one offered to be recorded on
    await tab(/^未认定/).click()
    // (they stand on the list before it as well, whose lines are ticked to be taken along)
    await expect.poll(() => page.getByRole('checkbox').elements().length).toBe(0)
    await expect.element(page.getByText('李明')).toBeVisible()
  })

  it('stops as the round moves on to a stage that does not open it', async () => {
    let shut = false
    let wake = () => {}
    const moved = new Promise<void>((resolve) => (wake = resolve))
    await open('', {
      stubs: {
        getTimeline: () => Effect.succeed(shut ? recordingFrom() : recordingUntil()),
        watchBatch: () =>
          Effect.succeed(
            Stream.concat(
              Stream.fromEffect(
                Effect.promise(() => moved).pipe(Effect.as({ kind: 'phase-changed' as const })),
              ),
              Stream.never,
            ),
          ),
      },
    })
    await expect.element(key('认定')).toBeVisible()
    shut = true
    wake()
    await expect.poll(() => key('认定').elements().length).toBe(0)
    await expect.element(page.getByTestId('until')).toMatchTextContent(/行政认定.*开放/)
  })

  it('tells whoever may not record so, with whom to ask', async () => {
    await openOffice({
      batch: batchOf({ capabilities: { ...batchOf().capabilities, record: false } }),
    })
    await expect.element(page.getByText('您没有本批次的行政认定权限')).toBeVisible()
    expect(key('认定').elements()).toHaveLength(0)
  })

  it('is narrowed by how it stands and by words, each from its first page', async () => {
    const asked: Asked[] = []
    await open('?page=3', {
      stubs: {
        listOfficeRecords: ({ query }: { query: Asked }) => {
          asked.push(query)
          return Effect.succeed(recordsPageOf(RECORDS, query))
        },
      },
    })
    await page
      .getByRole('group', { name: '按状态筛选认定' })
      .getByRole('button', { name: /^申诉处理中/ })
      .click()
    await expect.poll(() => asked.at(-1)?.filter).toBe(JSON.stringify({ state: ['review'] }))
    expect(asked.at(-1)?.page).toBe('1')
    await expect.element(page.getByTestId('narrowed')).toMatchTextContent('1')
    await page.getByRole('searchbox').fill('李明')
    await expect.poll(() => asked.at(-1)?.search).toBe('李明')
    await key('清除筛选').click()
    await expect.poll(() => asked.at(-1)?.filter).toBeUndefined()
    await expect.poll(() => said().get('q')).toBe(null)
  })

  it('keeps what is on the screen when reading it again fails', async () => {
    let fails = false
    await open('', {
      stubs: {
        listOfficeRecords: ({ query }: { query: Asked }) =>
          fails ? Effect.fail(apiError('INTERNAL')) : Effect.succeed(recordsPageOf(RECORDS, query)),
        revokeRecords: () => Effect.succeed({ revoked: 1, refused: [] }),
      },
    })
    await expect.poll(() => rows().elements().length).toBe(4)
    fails = true
    await revokeFirst()
    await expect.poll(() => page.getByRole('dialog').elements().length).toBe(0)
    await expect.poll(() => rows().elements().length).toBe(4)
  })
})

const revokeFirst = async () => {
  await rows().nth(1).getByRole('checkbox').click()
  await page.getByRole('button', { name: /^撤销认定/ }).click()
  await drawer().getByRole('textbox', { name: '撤销原因' }).fill('次数填写有误')
  await drawer().getByRole('button', { name: '撤销认定', exact: true }).click()
}

describe('whoever has none yet', () => {
  it('is listed on one question, and recorded on from there, one or several', async () => {
    await open(`?item=${ABSENCE}`)
    await tab(/^未认定/).click()
    await expect.element(tab(/^未认定/)).toMatchTextContent('3')
    const list = page.getByTestId('unrecorded-body')
    await expect.element(list.getByText('李明')).toBeVisible()
    // nobody the stage is not for is offered, and why is said in their place
    await expect.element(list.getByText('当前阶段不包括该人员')).toBeVisible()
    expect(page.getByRole('button', { name: '为陈楠认定' }).elements()).toHaveLength(0)
    await page.getByRole('button', { name: '为李明认定' }).click()
    await expect.element(page.getByTestId('taken-many')).toHaveTextContent('已选 1 人')
    await key('取消').click()
    await page.getByRole('checkbox', { name: '选择本页全部' }).click()
    // the ones who cannot be are taken with the page, and left out of what is done
    await page
      .getByRole('group', { name: '已选 3 人' })
      .getByRole('button', { name: /^认定/ })
      .click()
    await expect.element(page.getByTestId('taken-many')).toHaveTextContent('已选 2 人')
  })

  it('is no reading of all questions together', async () => {
    await open('?tab=open')
    await expect.poll(() => rows().elements().length).toBe(4)
    expect(tab(/^未认定/).elements()).toHaveLength(0)
  })

  it('says so where everybody has one', async () => {
    await open(`?item=${ABSENCE}&tab=open`, { open: [] })
    await expect.element(page.getByText('全部参评人均已认定')).toBeVisible()
  })
})

describe('taking records back', () => {
  it('takes a reason, and says what follows from it', async () => {
    const revokeRecords = vi.fn((_: unknown) => Effect.succeed({ revoked: 1, refused: [] }))
    await open('', { stubs: { revokeRecords } })
    await rows().nth(2).getByRole('checkbox').click()
    await page.getByRole('button', { name: /^撤销认定/ }).click()
    await expect.element(drawer()).toMatchTextContent('李明')
    await expect.element(drawer()).toMatchTextContent('撤销后不再计入成绩，原记录保留。')
    await expect.element(drawer()).toMatchTextContent('1 条正在处理申诉，申诉随之终止。')
    const go = drawer().getByRole('button', { name: '撤销认定', exact: true })
    await expect.element(go).toBeDisabled()
    await drawer().getByRole('textbox', { name: '撤销原因' }).fill('次数填写有误')
    await go.click()
    await expect.poll(() => revokeRecords.mock.calls.length).toBe(1)
    expect(revokeRecords.mock.calls[0]![0]).toMatchObject({
      params: { batchId: BATCH_ID },
      payload: { entryIds: [entryId(2)], reason: '次数填写有误' },
    })
    await expect.poll(() => page.getByRole('dialog').elements().length).toBe(0)
  })

  it('names the ones that could not be, and why', async () => {
    await open('', {
      stubs: {
        revokeRecords: () =>
          Effect.succeed({
            revoked: 1,
            refused: [{ entryId: entryId(2), why: 'participant-out-of-scope' }],
          }),
      },
    })
    await page.getByRole('checkbox', { name: '选择本页全部' }).click()
    await page.getByRole('button', { name: /^撤销认定/ }).click()
    await drawer().getByRole('textbox', { name: '撤销原因' }).fill('文件有误')
    await drawer().getByRole('button', { name: '撤销 3 条' }).click()
    await expect.element(page.getByTestId('not-done')).toMatchTextContent('李明')
    await expect.element(page.getByTestId('not-done')).toMatchTextContent('当前阶段不包括该人员')
  })

  it('keeps what was, why it was taken back, and by whom', async () => {
    await open()
    await tab(/^已撤销/).click()
    const list = page.getByTestId('revoked-body')
    await expect.element(list.getByRole('row').nth(1)).toMatchTextContent('周予安')
    await expect.element(list.getByRole('row').nth(1)).toMatchTextContent('次数填写有误')
    await expect.element(list.getByRole('row').nth(1)).toMatchTextContent('蔡老师')
    await list.getByTestId('open-person').click()
    await expect.element(page.getByTestId('claim-notice')).toMatchTextContent('已撤销')
    await expect.element(page.getByTestId('claim-notice')).toMatchTextContent('不计入成绩')
  })
})

describe('a record in full', () => {
  it('is told as it stands determined, with why and the act it came of', async () => {
    await open()
    await page.getByTestId('open-record').first().click()
    const fields = page.getByTestId('claim-fields')
    await expect.element(fields).toMatchTextContent('缺勤次数')
    await expect.element(fields).toMatchTextContent('年级考勤通报')
    await expect.element(page.getByTestId('record-source')).toMatchTextContent('认定 3 人')
    // what is determined is all there is: nobody filed anything to set beside it
    expect(fields.getByText('缺勤次数').elements()).toHaveLength(1)
    await expect.poll(() => said().get('record')).toBe(entryId(1))
    // the act is told in the record of them
    await page.getByTestId('record-source').click()
    await expect.poll(() => said().get('view')).toBe('acts')
    expect(said().get('did')).toBe(actId(1))
    await expect.element(page.getByText('当前有效')).toBeVisible()
  })

  it('says where in the file it stood, and leads to everything of the same person', async () => {
    await open(`?item=${AWARD}`)
    await page.getByTestId('open-record').first().click()
    await expect.element(page.getByTestId('record-source')).toMatchTextContent('第 7 行')
    const { participantName } = recordOf(3)
    await page.getByRole('button', { name: `查看${participantName}` }).click()
    expect(said().get('record')).not.toBe(null)
    await page.getByRole('button', { name: '全部认定' }).click()
    await expect.poll(() => said().get('q')).toBe(numberOf(3))
    expect(said().get('item')).toBe('all')
    expect(said().get('record')).toBe(null)
  })

  it('that is contested says that it stands meanwhile', async () => {
    await open(`?record=${entryId(2)}`)
    await expect.element(page.getByTestId('claim-notice')).toMatchTextContent('参评人提出申诉')
    await expect
      .element(page.getByTestId('claim-notice'))
      .toMatchTextContent('复核期间原认定有效。')
    await expect.element(page.getByTestId('claim-trail')).toMatchTextContent('当周已请假')
  })

  it('says why it cannot be taken back where it cannot', async () => {
    await open(`?record=${entryId(1)}`, {
      rows: [recordOf(1, { revoke: { state: 'blocked', reason: 'participant-out-of-scope' } })],
    })
    await expect.element(page.getByTestId('record-held')).toHaveTextContent('当前阶段不包括该人员')
    await expect
      .element(drawer().getByRole('button', { name: '撤销认定', exact: true }))
      .toBeDisabled()
  })

  it('says it is not there where it is not', async () => {
    await open(`?record=${entryId(77)}`, {
      stubs: {
        getOfficeRecord: () => Effect.fail(apiError('ASSESSMENT_ENTRY_NOT_FOUND')),
        getEntry: () => Effect.fail(apiError('ASSESSMENT_ENTRY_NOT_FOUND')),
        getEntryHistory: () => Effect.fail(apiError('ASSESSMENT_ENTRY_NOT_FOUND')),
      },
    })
    await expect.element(drawer().getByRole('heading', { name: '找不到该内容' })).toBeVisible()
  })
})

describe('each time something was done', () => {
  const did = (at: number) => page.getByTestId('office-act').nth(at)

  it('is one line, that opens to all of it', async () => {
    await open()
    await line('操作记录').click()
    await expect.poll(() => page.getByTestId('office-act').elements().length).toBe(3)
    await expect.element(did(0)).toMatchTextContent('认定 3 人')
    await expect.element(did(0)).toMatchTextContent('年级考勤通报')
    await expect.element(did(1)).toMatchTextContent('荣誉称号（第一批）.xlsx')
    await expect.element(did(1)).toMatchTextContent('已撤销 1 条')
    await expect.element(did(2)).toMatchTextContent('撤销 1 条')
    await did(0).getByRole('button').first().click()
    await expect.element(did(0)).toMatchTextContent('李明')
    await expect.poll(() => said().get('did')).toBe(actId(1))
    // its records are the list, narrowed to them
    await did(0).getByRole('button', { name: '查看认定记录' }).click()
    await expect.poll(() => said().get('act')).toBe(`record:${actId(1)}`)
    expect(said().get('item')).toBe(ABSENCE)
    await expect.element(page.getByTestId('only-act')).toMatchTextContent('认定 3 人')
    await page.getByRole('button', { name: '取消按操作筛选' }).click()
    await expect.poll(() => said().get('act')).toBe(null)
  })

  it('can be taken back as a whole, by the door of what it was', async () => {
    const reverseAdministrativeImport = vi.fn((_: unknown) => Effect.succeed({ affectedCount: 1 }))
    await open(`?view=acts&did=${actId(2)}`, { stubs: { reverseAdministrativeImport } })
    await did(1).getByRole('button', { name: '撤销本次导入' }).click()
    await expect.element(drawer()).toMatchTextContent('荣誉称号（第一批）.xlsx')
    await drawer().getByRole('textbox', { name: '撤销原因' }).fill('文件有误')
    await drawer().getByRole('button', { name: '撤销 1 条' }).click()
    await expect.poll(() => reverseAdministrativeImport.mock.calls.length).toBe(1)
    expect(reverseAdministrativeImport.mock.calls[0]![0]).toMatchObject({
      params: { importId: actId(2) },
      payload: { reason: '文件有误' },
    })
  })

  it('says why it cannot be, and nothing of it to whoever does not reach all of its people', async () => {
    const act = actOf(1, { whole: false, name: [], reason: null })
    await open(`?view=acts&did=${actId(1)}`, {
      acts: [act],
      stubs: {
        getOfficeAct: () =>
          Effect.succeed(
            actDetail(act, {
              reached: 1,
              revoke: { state: 'blocked', reason: 'participant-out-of-scope' },
            }),
          ),
      },
    })
    await expect.element(did(0)).toMatchTextContent('另有 2 人不在您的认定范围内')
    await expect.element(did(0).getByRole('button', { name: '撤销本次认定' })).toBeDisabled()
    await expect.element(did(0)).toMatchTextContent('不能整次撤销')
  })

  it('stays as it was where nothing of it could be taken back', async () => {
    await open(`?view=acts&did=${actId(1)}`, {
      stubs: {
        reverseAdministrativeRecord: () =>
          Effect.fail(
            apiError('ASSESSMENT_ADMINISTRATIVE_RECORD_REFUSED', {
              blocked: [{ participantId: participantId(1), reason: 'phase-closed' }],
            }),
          ),
      },
    })
    await did(0).getByRole('button', { name: '撤销本次认定' }).click()
    await drawer().getByRole('textbox', { name: '撤销原因' }).fill('填写有误')
    await drawer().getByRole('button', { name: '撤销 3 条' }).click()
    await expect
      .element(drawer().getByText('其中有认定当前无法撤销，本次操作未作任何更改'))
      .toBeVisible()
  })
})

describe('taking a copy away', () => {
  it('takes the rows that were taken, or as much as is chosen', async () => {
    const exportOfficeRecords = vi.fn((_: unknown) => Effect.fail(apiError('INTERNAL')))
    await open('', { stubs: { exportOfficeRecords } })
    await rows().nth(1).getByRole('checkbox').click()
    await page
      .getByRole('group', { name: '已选 1 条' })
      .getByRole('button', { name: '导出' })
      .click()
    await drawer().getByRole('button', { name: '导出 Excel' }).click()
    await expect.poll(() => exportOfficeRecords.mock.calls.length).toBe(1)
    expect(exportOfficeRecords.mock.calls[0]![0]).toMatchObject({
      payload: { ids: [entryId(1)], columns: 'called', sheets: 'one' },
    })
    await drawer()
      .getByRole('radio', { name: /全部认定/ })
      .click()
    await drawer()
      .getByRole('radio', { name: /全部字段/ })
      .click()
    await drawer().getByRole('button', { name: '导出 Excel' }).click()
    await expect.poll(() => exportOfficeRecords.mock.calls.length).toBe(2)
    const sent = (exportOfficeRecords.mock.calls[1]![0] as { payload: object }).payload
    expect(sent).toEqual({ sheets: 'one' })
  })
})

describe('in the hand', () => {
  const phone = (at = '', scene: OfficeScene = {}) => open(at, scene, 390, 844)
  const up = () => page.getByRole('link', { name: '返回行政认定' })

  it('goes from the questions to one of them, and a record comes up from below', async () => {
    await phone()
    await expect.element(page.getByRole('heading', { name: '行政认定' })).toBeVisible()
    await expect.element(key('认定')).toBeVisible()
    // how far a question has come is said beside its name, not under a heading above
    await expect.element(line('早晚自习缺勤')).toMatchTextContent(/已认定|未认定/)
    await line('早晚自习缺勤').click()
    await expect.poll(() => said().get('item')).toBe(ABSENCE)
    const list = page.getByTestId('records-list')
    await expect.poll(() => list.getByRole('button').elements().length).toBe(2)
    await list.getByRole('button').first().click()
    await expect.poll(() => said().get('record')).toBe(entryId(1))
    await expect.element(page.getByTestId('claim-fields')).toBeVisible()
    // it is a step to come back from
    goBack()
    await expect.poll(() => said().get('record')).toBe(null)
    expect(said().get('item')).toBe(ABSENCE)
    expect(document.documentElement.scrollWidth).toBe(390)
  })

  it('comes back from a question to the contents by the browser’s own key as by the one at its head', async () => {
    await phone()
    const question = line('早晚自习缺勤')
    const inside = page.getByTestId('records-list')
    await question.click()
    await expect.element(inside).toBeVisible()
    goBack()
    await expect.poll(() => said().get('item')).toBe(null)
    await expect.element(question).toBeVisible()
    await question.click()
    await expect.element(inside).toBeVisible()
    // the head of the window has its name, and the way back before it
    await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('早晚自习缺勤')
    await up().click()
    await expect.poll(() => said().get('item')).toBe(null)
    await expect.element(question).toBeVisible()
  })

  it('leads to the contents from a question that a link opened, in its place', async () => {
    await phone(`?item=${ABSENCE}`)
    await expect.element(up()).toHaveAttribute('href', `/assessment/batches/${BATCH_ID}/record`)
    await up().click()
    await expect.element(line('早晚自习缺勤')).toBeVisible()
    expect(said().get('item')).toBe(null)
    // nothing behind it to come back to
    goBack()
    await new Promise((settle) => setTimeout(settle, 100))
    expect(said().get('item')).toBe(null)
  })

  it('has the way back before anything of the list is here', async () => {
    await phone(`?item=${ABSENCE}`, { stubs: { getOfficeContents: () => Effect.never } })
    await expect.element(up()).toHaveAttribute('href', `/assessment/batches/${BATCH_ID}/record`)
    await expect.element(page.getByText('导出').first()).toBeVisible()
    expect(page.getByTestId('records-list').elements()).toHaveLength(0)
  })

  it('takes people by a press on their line, and says at the thumb how many', async () => {
    await phone(`?item=${ABSENCE}&tab=open`, {
      open: [unrecordedOf(2), unrecordedOf(3)],
    })
    await page.getByText('李明').click()
    await key('认定 1 人').click()
    // what is left to say is what is determined
    await expect.element(page.getByTestId('record-fields')).toBeVisible()
    await expect.element(tab(/^认定对象/)).toMatchTextContent('1')
  })

  it('tells an act in a window over the list, which stays as it was', async () => {
    await phone('?view=acts')
    const acts = page.getByTestId('office-act')
    await expect.poll(() => acts.elements().length).toBeGreaterThan(1)
    const lies = () => acts.elements().map((one) => one.getBoundingClientRect().top)
    const before = lies()
    const line = acts.first().getByRole('button')
    await line.click()
    const told = page.getByRole('dialog')
    await expect.element(told.getByText('当前有效')).toBeVisible()
    await expect.element(told.getByText('操作人')).toBeVisible()
    // nothing of it is in the list, whose lines are where they were
    expect(acts.first().getByText('当前有效').elements()).toHaveLength(0)
    expect(lies()).toEqual(before)
    expect(document.documentElement.scrollWidth).toBe(390)
    await told.getByRole('button', { name: '关闭' }).click()
    await expect.element(told).not.toBeInTheDocument()
    expect(lies()).toEqual(before)
  })
})

describe('in English', () => {
  it('has its own words for all of it', async () => {
    await page.viewport(1440, 900)
    await openOffice({ at: `?item=${ABSENCE}`, locale: 'en-US' })
    await expect.element(page.getByText('Administrative records').first()).toBeVisible()
    await expect.element(page.getByRole('button', { name: 'Import', exact: true })).toBeVisible()
    await expect.element(page.getByText('Under appeal').first()).toBeVisible()
  })
})
