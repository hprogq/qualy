import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { Effect } from 'effect'
import type { QuestionMakingContext } from '../src/surfaces.ts'
import {
  ARTS,
  BLOOD,
  CADET,
  cells,
  COACH,
  contents,
  dialog,
  FLAG,
  groupRow,
  groups,
  lines,
  MORAL,
  openPaper,
  question,
  questions,
  roundName,
  row,
  tab,
  TALK,
  TRIAL,
  ways,
} from './support/paper-scene.tsx'
import {
  BATCH_ID,
  formulaItem,
  ORG_TYPE_ID,
  OWN_CALCULATORS,
  ROLE_ID,
} from './support/question-page.tsx'
import { addressNow, apiError } from './support/screen.tsx'

// The questions of a round as a list: the whole paper as a table and as the
// contents beside it, what stands behind a line, what is not in use, and what
// waits for somebody.

const DESK = [1600, 900] as const
const PHONE = [390, 844] as const
beforeEach(() => page.viewport(...DESK))
afterEach(() => page.viewport(1280, 800))

const FOLDED = `qualy.assessment.structure-folded.${BATCH_ID}`
const EVERYTHING = [
  '[品德行为表现]',
  '无偿献血',
  '志愿服务时长（试行）',
  '[教官与国旗班]',
  '优秀学生教官',
  '国旗班成员',
  '[文体表现]',
  '学术讲座',
]

describe('the paper as a table', () => {
  it('says of every group and question the same things under the same heads', async () => {
    await openPaper({ stands: { [BLOOD]: { claims: 1240 } } })
    await vi.waitFor(() => expect(lines()).toEqual(EVERYTHING))
    expect(cells(await row(BLOOD))).toEqual([
      '无偿献血',
      '每条 2 分',
      '1',
      '2',
      '参评人申报',
      '1 步',
      '1,240',
    ])
    // two questions of two points each where three can be had
    expect(cells(await groupRow(CADET))[0]).toBe('教官与国旗班2 个项目，合计 4 分')
    expect(cells(await groupRow(MORAL)).slice(0, 3)).toEqual(['品德行为表现4 个项目', '', '15'])
    await expect.element(page.getByText('各分组已分配 100 分')).toBeVisible()
  })

  it('names the rule another plugin keeps, and says nothing it cannot know', async () => {
    const scored = { ...formulaItem(), scoreGroupId: ARTS }
    await openPaper({ items: [scored], surfaces: OWN_CALCULATORS })
    const at = await row(scored.id)
    // nobody here draws a formula, so it goes by the name of the way
    await expect.element(at).toMatchTextContent('按规则')
    expect(cells(at)[3]).toBe('–')
    await expect.element(at.getByLabelText('无法预先计算')).toBeInTheDocument()
  })

  it('tells what of a question has a newer version, or is in force no more', async () => {
    await openPaper({
      stands: {
        [BLOOD]: {
          news: [
            { key: 'a', name: '条款', how: 'newer', part: 'basis' },
            { key: 'b', name: '字典', how: 'newer', part: 'basis' },
            { key: 'c', name: '章程', how: 'withdrawn', part: 'basis' },
          ],
        },
      },
    })
    await expect
      .element(await row(BLOOD))
      .toMatchTextContent('无偿献血引用的章程已废止、条款、字典有新版本')
    // and beside it in the contents, for whoever cannot see the colour either
    await expect
      .element(contents().getByRole('img', { name: '引用的章程已废止、条款、字典有新版本' }))
      .toBeVisible()
  })

  it('says whom a route finds nowhere before how many steps it has', async () => {
    await openPaper({
      reach: [
        { itemId: BLOOD, itemTitle: '', route: 'normal', participants: 3, levelNames: [] },
        { itemId: BLOOD, itemTitle: '', route: 'escalation', participants: 5, levelNames: [] },
        { itemId: COACH, itemTitle: '', route: 'escalation', participants: 2, levelNames: [] },
      ],
      cannotSubmit: 3,
      cannotAppeal: 5,
    })
    await expect.element(await row(BLOOD)).toMatchTextContent('3 人无法提交')
    await expect.element(await row(COACH)).toMatchTextContent('2 人无法申诉')
  })

  it('folds a group in the contents as well', async () => {
    await openPaper()
    await (await groupRow(MORAL)).getByRole('button', { name: '展开或收起品德行为表现' }).click()
    expect(lines()).toEqual(['[品德行为表现]', '[文体表现]', '学术讲座'])
    await expect
      .element(contents().getByRole('button', { name: '无偿献血' }))
      .not.toBeInTheDocument()
    expect(window.localStorage.getItem(FOLDED)).toBe(JSON.stringify([MORAL]))
  })

  it('stands as this reader left it', async () => {
    await openPaper({ storage: { [FOLDED]: JSON.stringify([MORAL]) } })
    await vi.waitFor(() => expect(lines()).toHaveLength(3))
  })

  it('finds a question where it lies and a group with all it holds, folded or not', async () => {
    await openPaper({ groups })
    const search = page.getByRole('searchbox', { name: '搜索分组或项目' })
    await (await groupRow(MORAL)).getByRole('button', { name: '展开或收起品德行为表现' }).click()
    await search.fill('国旗班成员')
    await vi.waitFor(() =>
      expect(lines()).toEqual(['[品德行为表现]', '[教官与国旗班]', '国旗班成员']),
    )
    await search.fill('教官与')
    await vi.waitFor(() =>
      expect(lines()).toEqual(['[品德行为表现]', '[教官与国旗班]', '优秀学生教官', '国旗班成员']),
    )
    await search.fill('没有的')
    await expect.element(page.getByText('没有符合条件的项目或分组')).toBeVisible()
  })
})

describe('what stands behind a line', () => {
  it('says which question it is, and leads to it, to its settings and to its claims', async () => {
    await openPaper({ stands: { [BLOOD]: { claims: 12 } } })
    await (await row(BLOOD)).click()
    const window = ways('无偿献血')
    await expect.element(window).toBeVisible()
    await expect.element(window).toMatchTextContent('品德行为表现无偿献血当前版本第 1 版更新')
    await expect.element(window).toMatchTextContent('蔡昕')
    expect(
      window
        .getByRole('button')
        .elements()
        .map((one) => one.textContent),
    ).toEqual(['查看详情', '进入配置', '复制', '移动到其他分组', '停用'])
    await window.getByRole('button', { name: '进入配置' }).click()
    await vi.waitFor(() => expect(addressNow()).toContain(`question=${BLOOD}&panel=home`))
  })

  it('leads to what was filed to it and to its figures, with the way back from there', async () => {
    await openPaper({ stands: { [BLOOD]: { claims: 12 } }, leadsOn: true })
    const leads = async (id: string, name: string) => {
      await (await row(id)).click()
      const window = ways(name)
      await expect.element(window).toBeVisible()
      const found = Object.fromEntries(
        window
          .getByRole('link')
          .elements()
          .map((one) => {
            const { pathname, searchParams } = new URL((one as HTMLAnchorElement).href)
            return [pathname.split('/').at(-1), Object.fromEntries(searchParams)]
          }),
      )
      await userEvent.keyboard('{Escape}')
      return found
    }
    expect(await leads(BLOOD, '无偿献血')).toEqual({
      claims: { item: BLOOD, from: 'items' },
      statistics: { tab: 'items', item: BLOOD },
    })
    // figures are told by the outermost groups: one inside another leads to that
    await (await groupRow(CADET)).click()
    const inner = ways('教官与国旗班').getByRole('link').element() as HTMLAnchorElement
    expect(new URL(inner.href).searchParams.get('group')).toBe(MORAL)
  })

  it('opens from the keyboard, and gives the line its focus back', async () => {
    await openPaper()
    const key = (await row(COACH)).getByRole('button', { name: '优秀学生教官' })
    ;(key.element() as HTMLElement).focus()
    await userEvent.keyboard('{Enter}')
    await expect.element(ways('优秀学生教官')).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(ways('优秀学生教官')).not.toBeInTheDocument()
    await expect.element(key).toHaveFocus()
  })

  it('offers of each only what may be done with it as it stands', async () => {
    await openPaper()
    const offers = async (id: string, name: string) => {
      await (await row(id)).getByRole('button', { name }).click()
      const window = ways(name)
      await expect.element(window).toBeVisible()
      const said = window
        .getByRole('button')
        .elements()
        .map((one) => one.textContent)
      await userEvent.keyboard('{Escape}')
      await expect.element(window).not.toBeInTheDocument()
      return said
    }
    expect(await offers(TALK, '学术讲座')).toEqual([
      '查看详情',
      '进入配置',
      '发布',
      '复制',
      '移动到其他分组',
      '删除',
    ])
    expect(await offers(TRIAL, '志愿服务时长（试行）')).toEqual([
      '查看详情',
      '查看配置',
      '复制',
      '重新启用',
    ])
    // a group with something in it is not taken away
    await (await groupRow(CADET)).getByRole('button', { name: '教官与国旗班' }).click()
    expect(
      ways('教官与国旗班')
        .getByRole('button')
        .elements()
        .map((one) => one.textContent),
    ).toEqual(['查看详情', '编辑分组', '新建项目', '新建下级分组'])
  })

  it('shows a round that is closed whole, and offers nothing that would change it', async () => {
    await openPaper({ status: 'archived', vacancies: [{ vacant: [{}] }] })
    await vi.waitFor(() => expect(lines()).toEqual(EVERYTHING))
    await expect.element(page.getByRole('button', { name: '新建' })).not.toBeInTheDocument()
    await expect.element(page.getByRole('button', { name: '编辑评分结构' })).not.toBeInTheDocument()
    // what it still lacks nobody can see to any more
    await expect.element(tab('待处理')).not.toBeInTheDocument()
    await (await row(BLOOD)).click()
    expect(
      ways('无偿献血')
        .getByRole('button')
        .elements()
        .map((one) => one.textContent),
    ).toEqual(['查看详情', '查看配置'])
  })
})

describe('one group of the paper', () => {
  it('says what it counts and where, and holds only its own', async () => {
    await openPaper()
    await contents().getByRole('button', { name: '教官与国旗班', exact: true }).click()
    await vi.waitFor(() => expect(addressNow()).toContain(`group=${CADET}`))
    await expect.element(page.getByRole('heading', { name: '教官与国旗班' })).toBeVisible()
    await expect.element(page.getByText('计入品德行为表现，上限 15 分')).toBeVisible()
    expect(lines()).toEqual(['优秀学生教官', '国旗班成员'])
  })

  it('says so where a group has nothing in it, and where there is no such group', async () => {
    await openPaper({ items: [] })
    await contents().getByRole('button', { name: '文体表现', exact: true }).click()
    await expect.element(page.getByText('该分组还没有项目')).toBeVisible()
  })
})

describe('the questions that are not in use yet', () => {
  const some = () => [
    question(BLOOD, '无偿献血', MORAL, { status: 'draft' }),
    question(COACH, '优秀学生教官', CADET, { status: 'draft' }),
    question(TALK, '学术讲座', ARTS, { status: 'draft' }),
    question(FLAG, '国旗班成员', CADET),
  ]
  const publish = () => page.getByTestId('publish-picked')

  it('are put to use together, in the order the paper reads', async () => {
    const statuses: { itemId: string; status: string }[] = []
    await openPaper({ items: some(), statuses })
    await tab('未发布').click()
    await expect.element(publish()).toMatchTextContent('发布 3 个项目')
    await page.getByRole('checkbox', { name: '选择优秀学生教官' }).click()
    await publish().click()
    await vi.waitFor(() =>
      expect(statuses).toEqual([
        { itemId: BLOOD, status: 'active' },
        { itemId: TALK, status: 'active' },
      ]),
    )
    await expect.element(publish()).toMatchTextContent(/^发布$/)
    await expect.element(page.getByText('优秀学生教官', { exact: true }).last()).toBeVisible()
  })

  it('say why one of them could not be, and let it be tried again', async () => {
    const statuses: { itemId: string; status: string }[] = []
    await openPaper({
      items: some(),
      statuses,
      refuseStatus: [
        undefined,
        apiError('ASSESSMENT_ITEM_CONFIG_INVALID', {
          issues: [{ path: 'reviewPolicy.normal.stages.0', reason: 'unknown-role' }],
        }),
      ],
    })
    await tab('未发布').click()
    await publish().click()
    await expect.element(page.getByTestId('unused-body')).toBeVisible()
    await expect.element(await row(COACH)).toMatchTextContent('1 处需要修正')
    expect(statuses).toHaveLength(3)
    await expect.element(publish()).toMatchTextContent('发布 1 个项目')
    await publish().click()
    await vi.waitFor(() => expect(statuses).toHaveLength(4))
    // none is left: what remains is the paper
    await expect.element(tab('未发布')).not.toBeInTheDocument()
    await vi.waitFor(() => expect(lines()).toContain('优秀学生教官'))
  })

  it('stop at what stops all of them', async () => {
    const statuses: { itemId: string; status: string }[] = []
    await openPaper({
      items: some(),
      statuses,
      refuseStatus: [apiError('ASSESSMENT_BATCH_READ_ONLY')],
    })
    await tab('未发布').click()
    await publish().click()
    await vi.waitFor(() => expect(statuses).toHaveLength(1))
    await expect.element(page.getByText('该批次已结束，无法修改。')).toBeVisible()
  })
})

describe('the questions that are out of use', () => {
  it('say why, and are brought back', async () => {
    const statuses: { itemId: string; status: string }[] = []
    await openPaper({
      statuses,
      stands: { [TRIAL]: { stopped: { at: '2026-03-02T04:10:00.000Z', by: '程馨月' } } },
    })
    await tab('已停用').click()
    await expect.element(page.getByTestId('stopped-body')).toBeVisible()
    const at = await row(TRIAL)
    await expect.element(at).toMatchTextContent('与另一项重复程馨月')
    await at.getByRole('button', { name: '重新启用' }).click()
    await page.getByTestId('confirm-accept').click()
    await vi.waitFor(() => expect(statuses).toEqual([{ itemId: TRIAL, status: 'active' }]))
    await expect.element(tab('已停用')).not.toBeInTheDocument()
  })
})

describe('what waits for somebody', () => {
  const unit = (n: number, above: string) => ({
    id: `u${String(n)}`,
    name: `软工 23${String(n).padStart(2, '0')} 班`,
    above: { id: above, name: above },
    people: 30,
  })
  const vacancies = [
    {
      nodeTypeId: ORG_TYPE_ID,
      roleIds: [ROLE_ID],
      units: 80,
      vacant: [
        ...Array.from({ length: 58 }, (_, n) => unit(n + 1, '软件工程')),
        unit(70, '网络工程'),
      ],
    },
  ]

  it('is one line for all the questions it touches, with every unit behind it', async () => {
    await openPaper({ vacancies, coverage: [] })
    await tab('待处理').click()
    const due = page.getByTestId('paper-dues').getByRole('button')
    await expect.element(due).toMatchTextContent('59 个班级缺少审核员影响 3 个项目')
    await due.click()
    const window = page.getByTestId('vacant-window')
    await expect.element(window.getByRole('heading', { name: '59 个班级缺少审核员' })).toBeVisible()
    expect(window.getByRole('row').elements()).toHaveLength(51)
    await window.getByRole('button', { name: /^网络工程/ }).click()
    await expect.element(window.getByRole('cell', { name: '软工 2370 班' })).toBeVisible()
    expect(window.getByRole('row').elements()).toHaveLength(2)
    // what is looked for is looked for in all of them
    await window.getByRole('searchbox').fill('2301')
    await expect.element(window.getByRole('cell', { name: '软工 2301 班' })).toBeVisible()
    await expect
      .element(window.getByRole('link', { name: '前往人员权限' }))
      .toHaveAttribute('href', `/assessment/batches/${BATCH_ID}/access?tab=duties&state=vacant`)
  })

  it('tells of claims nobody is there to look at, by the units they stopped in', async () => {
    await openPaper({
      alerts: [
        {
          nodeId: 'n1',
          nodeName: '1班',
          unitPath: ['示例大学', '管理学院', '1班'],
          roleIds: [ROLE_ID],
          roleNames: ['班长', '学习委员'],
          reason: 'no-independent-reviewer',
          waiting: 4,
        },
      ],
    })
    await tab('待处理').click()
    await page.getByRole('button', { name: /^4 条申报暂无审核人/ }).click()
    const unitLine = page.getByTestId('waiting-unit')
    await expect
      .element(unitLine)
      .toMatchTextContent('管理学院/1班现有审核人均需回避班长、学习委员4 条等待')
  })
})

describe('what was changed about the paper', () => {
  const change = (over: Record<string, unknown>) => ({
    id: String(Math.random()),
    kind: 'item',
    subjectId: BLOOD,
    name: '无偿献血',
    act: 'edited',
    edits: [],
    version: null,
    at: '2026-03-02T04:10:00.000Z',
    actorName: '蔡昕',
    reason: null,
    ...over,
  })
  const changes = [
    change({ edits: [{ of: 'group', from: '文体表现', to: '品德行为表现' }], reason: '归类有误' }),
    change({
      version: 2,
      edits: [
        { of: 'most', from: 1, to: null },
        { of: 'part', part: 'review' },
        { of: 'part', part: 'basis' },
      ],
    }),
    change({
      kind: 'group',
      subjectId: CADET,
      name: '教官与国旗班',
      edits: [{ of: 'cap', from: '2', to: '3' }],
    }),
    change({ act: 'deleted', subjectId: 'gone', name: '暂不使用' }),
  ]

  it('names what was done to what, from what to what, and why', async () => {
    await openPaper({ changes })
    await contents().getByRole('button', { name: '变更记录' }).click()
    const said = page.getByTestId('paper-change')
    await vi.waitFor(() => expect(said.elements()).toHaveLength(4))
    const words = said.elements().map((one) => one.textContent)
    expect(words[0]).toContain('移动项目无偿献血所属分组文体表现→品德行为表现原因：归类有误蔡昕')
    expect(words[1]).toContain(
      '修改项目无偿献血第 2 版每人可申报1 条→不限条数修改了审核流程、评审依据',
    )
    expect(words[2]).toContain('修改分组教官与国旗班上限2 分→3 分')
    // one that is gone is named, and leads nowhere
    expect(words[3]).toContain('删除项目暂不使用')
    await expect.element(page.getByRole('button', { name: '暂不使用' })).not.toBeInTheDocument()
    await page.getByRole('button', { name: '教官与国旗班' }).last().click()
    await expect.element(ways('教官与国旗班')).toBeVisible()
  })

  it('is narrowed to questions or groups', async () => {
    const askedChanges: Record<string, unknown>[] = []
    await openPaper({ changes, askedChanges })
    await contents().getByRole('button', { name: '变更记录' }).click()
    await tab('分组').click()
    await vi.waitFor(() => expect(page.getByTestId('paper-change').elements()).toHaveLength(1))
    expect(askedChanges.at(-1)).toEqual({ kind: 'group' })
  })
})

describe('a way to make questions that another plugin brings', () => {
  const asked: unknown[] = []
  const Way = ({ context: { batch, draw } }: { context: QuestionMakingContext }) =>
    draw({
      action: '导入旧项目',
      title: '从上一批次开始',
      hint: '沿用上一批次的分组和项目。',
      run: () => asked.push(batch),
    })
  afterEach(() => void (asked.length = 0))

  it('stands among what can be made', async () => {
    await openPaper({ making: Way })
    await page.getByRole('button', { name: '新建' }).click()
    await page.getByRole('menuitem', { name: '导入旧项目' }).click()
    expect(asked).toEqual([{ id: BATCH_ID, name: roundName }])
  })

  it('is one more way to begin where nothing is set up yet', async () => {
    await openPaper({ groups: [], items: [], making: Way })
    await expect.element(page.getByTestId('paper-start')).toBeVisible()
    await page.getByRole('button', { name: '导入旧项目' }).click()
    expect(asked).toHaveLength(1)
  })

  it('is not there in a closed round', async () => {
    await openPaper({ groups: [], items: [], status: 'archived', making: Way })
    await expect.element(page.getByText('没有分组或项目', { exact: true })).toBeVisible()
    await expect.element(page.getByRole('button', { name: '导入旧项目' })).not.toBeInTheDocument()
  })
})

describe('the list in the hand', () => {
  beforeEach(() => page.viewport(...PHONE))

  it('is a card to each group, and a question is a page of its own', async () => {
    await openPaper({ withBack: true })
    const moral = page.getByRole('region', { name: '品德行为表现' })
    await expect.element(moral.getByRole('button', { name: /^无偿献血/ })).toBeVisible()
    await expect.element(moral).toMatchTextContent('教官与国旗班上限 3 分')
    await moral.getByRole('button', { name: '教官与国旗班的更多操作' }).click()
    await page.getByRole('menuitem', { name: '编辑分组' }).click()
    await expect.element(dialog('编辑分组')).toBeVisible()
    await dialog('编辑分组').getByRole('button', { name: '取消' }).click()
    await moral.getByRole('button', { name: /^无偿献血/ }).click()
    await vi.waitFor(() => expect(addressNow()).toContain(`question=${BLOOD}`))
  })

  it('takes the questions that are not in use yet by their boxes', async () => {
    const statuses: { itemId: string; status: string }[] = []
    await openPaper({ statuses })
    await tab('未发布').click()
    await page.getByRole('button', { name: '发布 1 个项目' }).click()
    await vi.waitFor(() => expect(statuses).toEqual([{ itemId: TALK, status: 'active' }]))
  })

  it('has the record of changes over it, and goes back from there', async () => {
    await openPaper()
    await page.getByRole('button', { name: '变更记录' }).click()
    await expect.element(page.getByRole('heading', { name: '变更记录' })).toBeVisible()
    await page.getByTestId('to-contents').click()
    await expect.element(page.getByRole('heading', { name: '项目配置' })).toBeVisible()
  })
})

describe('when the round cannot be read', () => {
  it('says so with a way to ask again', async () => {
    let fail = true
    await openPaper({
      itemsRead: () =>
        fail
          ? Effect.fail(apiError('INTERNAL_ERROR'))
          : Effect.succeed({ items: questions(), capabilities: { canManage: true } }),
    })
    await expect.element(page.getByRole('button', { name: '重试' })).toBeVisible()
    fail = false
    await page.getByRole('button', { name: '重试' }).click()
    await vi.waitFor(() => expect(lines()).toEqual(EVERYTHING))
  })

  it('offers no second try to a reader refused the questions', async () => {
    await openPaper({ itemsRead: () => Effect.fail(apiError('ACCESS_DENIED')) })
    await vi.waitFor(() =>
      expect(document.querySelector('[data-slot="resource-state"]')).toHaveAttribute(
        'data-state',
        'denied',
      ),
    )
    await expect.element(page.getByRole('button', { name: '重试' })).not.toBeInTheDocument()
  })

  it('stands in outline until it is here', async () => {
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    await openPaper({
      itemsRead: () =>
        Effect.promise(() => held).pipe(
          Effect.as({ items: questions(), capabilities: { canManage: true } }),
        ),
    })
    await vi.waitFor(() => expect(document.querySelector('[data-slot="outline"]')).not.toBeNull())
    // the heads of the table are there already, and stay where they are
    await expect.element(page.getByText('计分上限').first()).toBeVisible()
    release()
    await vi.waitFor(() => expect(lines()).toEqual(EVERYTHING))
    expect(document.querySelector('[data-slot="outline"]')).toBeNull()
  })
})
