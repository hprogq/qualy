import { afterEach, describe, expect, it, vi } from 'vitest'
import { commands, page, userEvent } from 'vitest/browser'
import { LOOKUP_REF } from '../src/scoring/score-table.ts'
import {
  formulaItem,
  FORMULA_VERSION_ID,
  GRADE,
  ITEM_ID,
  LEVEL,
  officerItem,
  officerWithAppeals,
  open,
  ORG_TYPE_ID,
  participant,
  previewFor,
  RECOGNITION_ID,
  ROLE_ID,
  seat,
  type TrialCall,
} from './support/question-page.tsx'

// One question of a round as whoever runs the round reads it: how it is
// scored, what it asks, how it is reviewed and how it stands - and beside it
// the question as those it is made for meet it.

afterEach(async () => {
  await page.viewport(1280, 800)
})

const body = () => page.getByTestId('question-body')
const read = (had: Parameters<typeof open>[0] = {}) =>
  open({ question: ITEM_ID, status: 'active', items: [officerItem()], ...had })
const address = () => page.getByTestId('address')
const part = (name: string) => page.getByRole('region', { name, exact: true })
const preview = () => page.getByTestId('preview')
/** it is asked for, and there */
const opened = async () => {
  await page.getByTestId('preview-open').click()
  await expect.element(preview()).toBeVisible()
}
/** another question of the round, and the way to one by the list beside the page */
const volunteering = () => ({
  ...officerItem(),
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  title: '志愿服务',
})
const toQuestion = (name: string) =>
  page.getByRole('navigation', { name: '项目配置' }).getByRole('button', { name }).click()
/** the parts of the sheet beside it, whose choices are under their words */
const choose = async (tab: 'try' | 'route' | 'reading') =>
  userEvent.click(await seat(`[data-testid="preview"] input[value="${tab}"]`))
const table = (rows: number) => ({
  ...officerItem(),
  currentRevision: {
    ...officerItem().currentRevision,
    scoringConfig: {
      version: 1,
      calculator: {
        ref: LOOKUP_REF,
        config: {
          axes: [
            {
              key: 'level',
              title: '级别',
              options: Array.from({ length: rows }, (_, at) => ({
                value: `l${String(at)}`,
                label: `第 ${String(at + 1)} 级`,
              })),
            },
            {
              key: 'prize',
              title: '奖项',
              options: [
                { value: 'one', label: '一等奖' },
                { value: 'two', label: '二等奖' },
              ],
            },
          ],
          amounts: Array.from({ length: rows }, (_, at) => [String(at + 2), String(at + 1)]),
        },
      },
      aggregator: { ref: 'max@1', config: {} },
      recognitions: {},
      bindings: {},
    },
  },
})

describe('the page of one question', () => {
  it('tells how it is scored, what it asks and how it stands, and leads to where each is set', async () => {
    await read({
      items: [
        {
          ...officerWithAppeals(),
          currentRevision: {
            ...officerWithAppeals().currentRevision,
            displayConfig: { description: '每学期申报一次。', basis: '依照评分细则第二章。' },
          },
        },
      ],
      stands: { [ITEM_ID]: { claims: 12, savedBy: '蔡昕' } },
    })
    await expect
      .element(page.getByRole('heading', { name: '学生干部任职', level: 2 }))
      .toBeVisible()
    for (const fact of ['参评人申报', '每人最多 5 条', '仅计最高一条'])
      await expect.element(page.getByText(fact, { exact: true }).first()).toBeVisible()
    await expect.element(part('计分方式')).toMatchTextContent(/2分每条申报/)
    await expect.element(page.getByTestId('question-filed')).toMatchTextContent(/获奖级别/)
    await expect.element(part('评审依据')).toMatchTextContent(/依照评分细则第二章。/)
    const way = part('审核流程')
    await expect.element(way).toMatchTextContent(/班委初审所在班级的审核员/)
    await expect.element(way).toMatchTextContent(/学院复核/)
    const about = page.getByTestId('question-about')
    await expect.element(about).toMatchTextContent(/12 条/)
    await expect.element(about).toMatchTextContent(/第 1 版/)
    await expect.element(about).toMatchTextContent(/蔡昕/)
    await page.getByRole('button', { name: '编辑审核流程' }).click()
    await expect.element(address()).toMatchTextContent(/panel=review/)
  })

  it('says of one out of use why that is, and leads to nothing that would change it', async () => {
    await read({
      items: [{ ...officerItem(), status: 'voided', voidReason: '与另一项重复' }],
      stands: { [ITEM_ID]: { stopped: { at: '2026-03-04T02:00:00.000Z', by: '林然' } } },
    })
    const stopped = page.getByTestId('question-stopped')
    await expect.element(stopped).toMatchTextContent(/已停用与另一项重复林然/)
    await expect.element(page.getByTestId('question-setup')).toHaveTextContent('查看配置')
    expect(page.getByRole('button', { name: /^编辑/ }).elements()).toHaveLength(0)
  })

  it('shows a table by its two conditions, and the rest of a long one at a press', async () => {
    await read({ items: [table(12)] })
    const amounts = page.getByTestId('question-amounts')
    await expect.element(part('计分方式')).toMatchTextContent(/按级别和奖项确定每条分值/)
    await expect.element(amounts.getByRole('columnheader', { name: '一等奖' })).toBeVisible()
    expect(amounts.getByRole('row').elements()).toHaveLength(8)
    await page.getByRole('button', { name: '展开全部 12 行' }).click()
    expect(amounts.getByRole('row').elements()).toHaveLength(13)
    await expect.element(amounts.getByRole('rowheader', { name: '第 12 级' })).toBeVisible()
  })

  it('tells what a rule is given apart from what is filed and what is settled', async () => {
    await read({
      items: [formulaItem({ bindings: { bonus: { kind: 'constant', value: '65.5' } } })],
      preview: previewFor('formula@1', {
        parameters: {
          level: { ...GRADE, title: '等级分' },
          bonus: { ...GRADE, title: '固定加分' },
        },
      }),
    })
    await expect.element(page.getByTestId('question-fixed')).toMatchTextContent(/固定加分65.5/)
    const filed = page.getByTestId('question-filed').getByRole('listitem')
    const judged = page.getByTestId('question-judged').getByRole('listitem')
    await expect.element(judged).toMatchTextContent(/认定级别/)
    await expect.element(judged).toMatchTextContent(/60 至 100/)
    // the two that are one fact are told by the same sign, and light up together
    expect(filed.element().getAttribute('data-link')).toBe('claimed-level')
    expect(judged.element().getAttribute('data-link')).toBe('claimed-level')
    const ground = () => getComputedStyle(judged.element()).backgroundImage
    const quiet = ground()
    await userEvent.hover(filed.element())
    await vi.waitFor(() => expect(ground()).not.toBe(quiet))
  })

  it('counts the units nobody reviews in and whom a way finds nowhere, each with who that is', async () => {
    await read({
      vacancies: [
        {
          nodeTypeId: ORG_TYPE_ID,
          roleIds: [ROLE_ID],
          units: 3,
          vacant: [
            { id: 'c1', name: '一班', above: null, people: 30 },
            { id: 'c2', name: '二班', above: null, people: 28 },
          ],
        },
      ],
      reach: [
        {
          itemId: ITEM_ID,
          itemTitle: '学生干部任职',
          route: 'normal',
          participants: 4,
          levelNames: ['班级'],
        },
      ],
      cannotSubmit: 4,
    })
    await page.getByRole('button', { name: '2 个班级缺少审核人' }).click()
    const vacant = page.getByRole('dialog', { name: '缺少审核人的班级' })
    await expect.element(vacant).toMatchTextContent(/二班/)
    await vacant.getByRole('button', { name: '关闭' }).first().click()
    await expect.element(vacant).not.toBeInTheDocument()
    await page.getByRole('button', { name: '4 名参评人无法提交' }).click()
    await expect.element(page.getByRole('dialog', { name: '无法提交该项目的参评人' })).toBeVisible()
  })
})

describe('the question tried out beside its page', () => {
  it('comes when it is asked for, and goes along to the next question until it is put away', async () => {
    await page.viewport(1728, 940)
    await read({ items: [officerItem(), volunteering()] })
    // however much room there is, the page begins without it
    await expect.element(page.getByTestId('question-body')).toBeVisible()
    expect(preview().elements()).toHaveLength(0)
    await opened()
    const [sheet, beside] = [
      (await seat('[data-slot="folio-sheet"]')).element().getBoundingClientRect(),
      preview().element().getBoundingClientRect(),
    ]
    expect(beside.left).toBeGreaterThan(sheet.right)
    await toQuestion('志愿服务')
    await expect.element(page.getByRole('heading', { name: '志愿服务', level: 2 })).toBeVisible()
    await expect.element(preview()).toBeVisible()
    await page.getByTestId('preview-shut').click()
    await expect.element(preview()).not.toBeInTheDocument()
    await toQuestion(officerItem().title)
    await expect
      .element(page.getByRole('heading', { name: officerItem().title, level: 2 }))
      .toBeVisible()
    expect(preview().elements()).toHaveLength(0)
  })

  it('comes in at the press that asks for it, and is simply there at the next question', async () => {
    await commands.emulateMedia({ reducedMotion: 'no-preference' })
    let came = 0
    const watch = (event: AnimationEvent) => {
      if (event.target === preview().query()) came += 1
    }
    document.addEventListener('animationstart', watch)
    try {
      await page.viewport(1728, 940)
      await read({ items: [officerItem(), volunteering()] })
      await opened()
      await vi.waitFor(() => expect(came).toBe(1))
      await vi.waitFor(() => expect(preview().element().getAnimations()).toHaveLength(0))
      await toQuestion('志愿服务')
      await expect.element(page.getByRole('heading', { name: '志愿服务', level: 2 })).toBeVisible()
      await expect.element(preview()).toBeVisible()
      // what is to move has begun to by the second frame
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      expect(came).toBe(1)
    } finally {
      document.removeEventListener('animationstart', watch)
      await commands.emulateMedia({ reducedMotion: 'reduce' })
    }
  })

  it('lies over the page where there is no room beside it, and goes at Escape', async () => {
    await page.viewport(1100, 800)
    await read()
    await opened()
    const sheet = (await seat('[data-slot="folio-sheet"]')).element().getBoundingClientRect()
    expect(preview().element().getBoundingClientRect().left).toBeLessThan(sheet.right)
    await userEvent.click(preview().getByRole('textbox').first())
    await userEvent.keyboard('{Escape}')
    await expect.element(preview()).not.toBeInTheDocument()
  })

  it('is filled in at a press and scored, and says what several come to together', async () => {
    await page.viewport(1728, 940)
    const tried: TrialCall[] = []
    await read({
      items: [formulaItem({ defaultFromFieldId: 'level' }) as never].map((item: any) => ({
        ...item,
        currentRevision: {
          ...item.currentRevision,
          formConfig: {
            fields: [
              {
                id: 'level',
                key: 'level',
                label: '获奖级别',
                type: 'choice',
                required: true,
                options: LEVEL.enum.map((value) => ({
                  id: value,
                  value,
                  label: LEVEL['x-qualy-enumLabels'][value as 'city'],
                })),
              },
            ],
          },
          scoringConfig: {
            ...item.currentRevision.scoringConfig,
            calculator: { ref: 'formula@1', config: { versionId: FORMULA_VERSION_ID } },
            recognitions: {
              [RECOGNITION_ID]: {
                label: '认定级别',
                refinement: null,
                defaultFromFieldId: 'level',
              },
            },
          },
        },
      })),
      preview: previewFor('formula@1', { parameters: { level: { ...LEVEL, title: '级别' } } }),
      tried,
    })
    await opened()
    const foot = page.getByTestId('trial-score')
    await expect.element(foot).toMatchTextContent(/还需填写认定级别/)
    await page.getByTestId('trial-fill').click()
    await vi.waitFor(() => expect(tried.length).toBeGreaterThan(0))
    expect(tried.at(-1)?.records).toEqual([{ payload: { level: 'school' }, recognition: {} }])
    await page.getByTestId('trial-add').click()
    await expect.element(foot).toMatchTextContent(/第 2 条待填写/)
    await expect.element(foot).toMatchTextContent(/合计仅计最高一条/)
  })

  it('shows who would review it for somebody, and for somebody else who is chosen', async () => {
    await page.viewport(1728, 940)
    const asked: string[] = []
    await read({
      items: [officerWithAppeals()],
      people: [participant('p-0001', '王一鸣'), participant('p-0002', '李思', '二班')],
      route: ({ participantId }) => {
        asked.push(participantId)
        const [name, ...rest] = participantId === 'p-0001' ? ['周宁', '陈越'] : ['何青']
        const step = (id: string, route: string, label: string, people: readonly string[]) => ({
          id,
          route,
          label,
          nodeName: '班级',
          roleNames: ['审核员'],
          current: false,
          skipped: null,
          blockedReason: people.length === 0 ? 'no-assignee' : null,
          reviewers: people.map((one) => ({ id: one, name: one, businessNo: null })),
        })
        return [
          step('s-first', 'normal', '班委初审', [name, ...rest]),
          step('s-appeal', 'escalation', '学院复核', []),
        ]
      },
    })
    await opened()
    await choose('route')
    const route = page.getByTestId('preview-route')
    await expect.element(page.getByTestId('preview-whom')).toMatchTextContent(/王一鸣/)
    await expect.element(route).toMatchTextContent(/周宁、陈越任一人处理/)
    await expect.element(route).toMatchTextContent(/学院复核暂无审核人/)
    await page.getByTestId('preview-whom').click()
    const window = page.getByRole('dialog', { name: '选择参评人' })
    await window.getByRole('button', { name: /^二班/ }).click()
    await window.getByRole('button', { name: /李思/ }).click()
    await expect.element(route).toMatchTextContent(/何青/)
    expect(asked).toEqual(['p-0001', 'p-0002'])
  })

  it('has no way to show for a question nobody reviews', async () => {
    await page.viewport(1728, 940)
    await read({
      items: [
        {
          ...officerItem(),
          currentRevision: { ...officerItem().currentRevision, reviewPolicy: { mode: 'none' } },
        },
      ],
    })
    await opened()
    expect(document.querySelector('[data-testid="preview"] input[value="route"]')).toBeNull()
    await expect.element(part('审核流程')).toMatchTextContent(/提交即生效，无需审核/)
  })
})

describe('a question in the hand', () => {
  it('is a page under the list with its preview from below', async () => {
    await page.viewport(390, 844)
    await read()
    await expect
      .element(page.getByRole('heading', { name: '学生干部任职', level: 1 }))
      .toBeVisible()
    await expect.element(body()).toMatchTextContent(/班委初审/)
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390)
    await page.getByTestId('preview-open').click()
    const rise = page.getByRole('dialog', { name: '预览' })
    await expect.element(rise).toBeVisible()
    await rise.getByRole('tab', { name: '条款' }).click()
    await expect.element(rise).toMatchTextContent(/尚未设置评分依据、章程条款和业务字典/)
    await rise.getByRole('button', { name: '关闭' }).click()
    await expect.element(rise).not.toBeInTheDocument()
    await page.getByTestId('question-setup').click()
    await expect.element(address()).toMatchTextContent(/panel=home/)
  })
})
