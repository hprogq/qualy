import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { Effect } from 'effect'
import ItemSettingsPage from '../src/client/items/ItemSettingsPage.tsx'
import type { QuestionMakingContext } from '../src/surfaces.ts'
import { atRest } from './support/motion.tsx'
import { addressNow, apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'
import {
  BATCH_ID,
  BOTH_CALCULATORS,
  CALCULATOR_SURFACES,
  ITEM_ID,
  NOBODY_UNREACHABLE,
  PAGES,
  PAPER_ID,
  ROLE_ID,
  batch,
  editor,
  formulaItem,
  officerItem,
  officerWithAppeals,
  open,
  paper,
} from './support/question-page.tsx'

describe('the structure', () => {
  const MORAL = '88888888-8888-4888-8888-8888888888c1'
  const CLASSWORK = '88888888-8888-4888-8888-8888888888c2'
  const section = (id: string, parent: string, name: string, sortOrder: number) => ({
    id,
    parentGroupId: parent,
    name,
    cap: '20',
    floor: null,
    sortOrder,
    itemCount: 0,
  })
  const question = (id: string, title: string, scoreGroupId: string, over: object = {}) => ({
    ...officerItem(),
    id,
    title,
    scoreGroupId,
    ...over,
  })
  const shown = () =>
    [...document.querySelectorAll<HTMLElement>('[data-testid="structure-row"]')].map((row) => ({
      name: row.textContent ?? '',
      kind: row.getAttribute('data-kind'),
      context: row.getAttribute('data-context'),
    }))
  const withSections = (items: readonly unknown[]) =>
    open({
      groups: [
        paper,
        section(MORAL, PAPER_ID, '德育素质', 0),
        section(CLASSWORK, MORAL, '班级与社团工作', 0),
      ],
      items,
    })

  // A fact that went on to the next line took the hairline before it along,
  // and that line began with a mark and stood further in than the first.
  it('begins every line of facts at the same edge on a phone, with no mark before it', async () => {
    await page.viewport(320, 800)
    await withSections([
      { ...officerWithAppeals(), title: '学生干部任职', scoreGroupId: CLASSWORK, maxEntries: null },
    ])
    const facts = page.getByTestId('structure-row').getByTestId('structure-facts').last()
    await expect.element(facts).toBeVisible()
    const run = facts.element()
    const starts = new Map<number, number>()
    for (const fact of run.children) {
      const words = document.createRange()
      words.selectNodeContents(fact)
      const { top, left } = words.getBoundingClientRect()
      starts.set(top, Math.min(left, starts.get(top) ?? Infinity))
    }
    expect(starts.size).toBeGreaterThan(1)
    expect(new Set(starts.values()).size).toBe(1)
    // what stands before that edge is cut off
    const edge = [...starts.values()][0]! - run.getBoundingClientRect().left
    expect(getComputedStyle(run).clipPath).toBe(`inset(0px 0px 0px ${edge}px)`)
    await page.viewport(1280, 800)
  })

  // A step further in brings its own gap with it, which the facts left out:
  // under every row but the outermost they stood a little to the left.
  it('stands the facts of a row under its own words on a phone, at every depth', async () => {
    await page.viewport(390, 844)
    await withSections([
      question('66666666-6666-4666-8666-6666666666d2', '学生干部任职', MORAL),
      question('66666666-6666-4666-8666-6666666666d3', '班级活动组织', CLASSWORK),
    ])
    await vi.waitFor(() => expect(shown()).toHaveLength(4))
    const leftOf = (node: Node) => {
      const words = document.createRange()
      words.selectNodeContents(node)
      return Math.round(words.getBoundingClientRect().left)
    }
    for (const row of document.querySelectorAll('[data-testid="structure-row"]')) {
      const name = row.querySelector('[data-testid="structure-open"]')!
      // a section's words begin with its number
      const first = row.getAttribute('data-kind') === 'group' ? name.previousElementSibling! : name
      const facts = [...row.querySelectorAll('[data-testid="structure-facts"]')].at(-1)!
      expect(leftOf(facts.firstElementChild!), name.textContent).toBe(leftOf(first))
    }
    await page.viewport(1280, 800)
  })

  // In English between 768 and 1024 the head could not hold the paper's
  // name, its limits and the tools on one line: the limits were cut short
  // and the way to add something dropped under the search field.
  for (const width of [834, 1024]) {
    it(`keeps the paper's limits whole and its tools on one line, in English at ${width}`, async () => {
      await page.viewport(width, 900)
      try {
        await open({
          groups: [paper, section(MORAL, PAPER_ID, '德育素质', 0)],
          items: [question('66666666-6666-4666-8666-6666666666d1', '学生干部任职', MORAL)],
          locale: 'en-US',
          inShell: width >= 1024,
        })
        await vi.waitFor(() => expect(shown()).toHaveLength(2))
        const search = page.getByRole('searchbox').element().getBoundingClientRect()
        const add = page
          .getByRole('button', { name: 'New', exact: true })
          .element()
          .getBoundingClientRect()
        const status = page.getByRole('combobox', { name: 'Status' }).element()
        expect(Math.abs(add.top - search.top)).toBeLessThanOrEqual(4)
        expect(Math.abs(status.getBoundingClientRect().top - search.top)).toBeLessThanOrEqual(4)
        expect(add.right).toBeLessThanOrEqual(width)
        // the paper's limits, whole
        const name = [...document.querySelectorAll('h2')].find(
          (one) => one.textContent === '综合素质测评',
        )!
        const limits = name.nextElementSibling as HTMLElement
        expect(limits.scrollWidth).toBeLessThanOrEqual(limits.clientWidth + 1)
        // and every column's name on the strip's one line
        for (const name of ['Score per entry', 'Entry limit', 'Review workflow']) {
          const cell = [...document.querySelectorAll<HTMLElement>('span')].find(
            (one) => one.textContent === name && one.checkVisibility(),
          )
          if (cell === undefined) continue
          expect(cell.getBoundingClientRect().height).toBeLessThan(20)
        }
      } finally {
        await page.viewport(1280, 900)
      }
    })
  }

  it('folds a section away with everything in it, and back', async () => {
    await withSections([
      question('66666666-6666-4666-8666-6666666666d1', '学生干部任职', CLASSWORK),
      question('66666666-6666-4666-8666-6666666666d2', '社会实践', MORAL),
    ])
    await vi.waitFor(() => expect(shown()).toHaveLength(4))
    const fold = page.getByRole('button', { name: '收起或展开「德育素质」' })
    await expect.element(fold).toHaveAttribute('aria-expanded', 'true')
    await fold.click()
    await vi.waitFor(() => expect(shown().map((row) => row.kind)).toEqual(['group']))
    await expect.element(fold).toHaveAttribute('aria-expanded', 'false')
    await fold.click()
    await vi.waitFor(() => expect(shown()).toHaveLength(4))
  })

  // A match lifted out of its section was a name with nothing to say where
  // it counts; the sections above it stay, quieter than the match.
  it('finds a question where it lives, with the sections it sits in', async () => {
    await withSections([
      question('66666666-6666-4666-8666-6666666666d1', '学生干部任职', CLASSWORK),
      question('66666666-6666-4666-8666-6666666666d2', '社会实践', MORAL),
    ])
    await vi.waitFor(() => expect(shown()).toHaveLength(4))
    await page.getByRole('searchbox', { name: '搜索分组或项目' }).fill('干部')
    await vi.waitFor(() =>
      expect(shown().map((row) => [row.kind, row.context])).toEqual([
        ['group', 'true'],
        ['group', 'true'],
        ['item', null],
      ]),
    )
    expect(shown()[2]!.name).toContain('学生干部任职')
  })

  it('says how many questions there are, and how many answer what was asked', async () => {
    await withSections([
      question('66666666-6666-4666-8666-6666666666d1', '学生干部任职', CLASSWORK),
      question('66666666-6666-4666-8666-6666666666d2', '社会实践', MORAL, { status: 'draft' }),
      question('66666666-6666-4666-8666-6666666666d3', '学生社团', MORAL),
    ])
    const count = page.getByTestId('structure-count')
    await expect.element(count).toHaveTextContent('共 3 个项目')
    await page.getByRole('searchbox', { name: '搜索分组或项目' }).fill('学生')
    // the sections they sit in are shown for context and are not counted
    await expect.element(count).toHaveTextContent('符合条件 2 个项目')
    await page.getByRole('searchbox', { name: '搜索分组或项目' }).fill('没有的')
    await expect.element(count).toHaveTextContent('符合条件 0 个项目')
  })

  // Every one of these used to be on offer in a round that is closed, and
  // the server refused each of them.
  it('offers nothing to change in a round that is closed, and still shows all of it', async () => {
    await open({
      status: 'archived',
      groups: [{ ...paper, cap: '100' }, section(MORAL, PAPER_ID, '德育素质', 0)],
      items: [question('66666666-6666-4666-8666-6666666666d1', '学生干部任职', MORAL)],
    })
    await vi.waitFor(() => expect(shown()).toHaveLength(2))
    expect(page.getByRole('button', { name: '新建', exact: true }).elements()).toHaveLength(0)
    expect(page.getByRole('button', { name: '编辑「综合素质测评」' }).elements()).toHaveLength(0)
    expect(page.getByRole('button', { name: /「德育素质」中新建/ }).elements()).toHaveLength(0)
    for (const row of page.getByTestId('structure-row').elements()) {
      expect((row as HTMLElement).draggable).toBe(false)
    }
    await page.getByRole('button', { name: '德育素质', exact: true }).click()
    const panel = page.getByRole('dialog', { name: '分组设置' })
    await expect.element(panel.getByRole('textbox', { name: '名称' })).toBeDisabled()
    await expect.element(panel.getByRole('textbox', { name: '上限' })).toHaveValue('20')
    expect(panel.getByRole('button', { name: '保存' }).elements()).toHaveLength(0)
    expect(panel.getByRole('button', { name: '删除' }).elements()).toHaveLength(0)
  })

  // A row used to be a link with the row's own buttons inside it: a control
  // holding controls, whose spoken name ran every button's name together.
  it("opens a row from its name, a button of its own beside the row's other buttons", async () => {
    await withSections([
      question('66666666-6666-4666-8666-6666666666d1', '学生干部任职', CLASSWORK),
    ])
    await vi.waitFor(() => expect(shown()).toHaveLength(3))
    for (const row of document.querySelectorAll('[data-testid="structure-row"]')) {
      expect(row.getAttribute('role')).toBeNull()
      expect(row.hasAttribute('tabindex')).toBe(false)
      expect(row.querySelectorAll('button button, button a, a button').length).toBe(0)
      expect(row.querySelectorAll('[data-testid="structure-open"]')).toHaveLength(1)
    }
    const open = page.getByRole('button', { name: '学生干部任职', exact: true })
    ;(open.element() as HTMLElement).focus()
    await userEvent.keyboard('{Enter}')
    await expect.element(editor()).toBeVisible()
    expect(addressNow()).toContain('question=66666666-6666-4666-8666-6666666666d1')
  })

  // Found by its own name, a section came alone: its questions out of reach,
  // and no way to unfold it while the search stood.
  it('finds a section by its name with everything in it, still held to the state chosen', async () => {
    await withSections([
      question('66666666-6666-4666-8666-6666666666d1', '学生干部任职', CLASSWORK),
      question('66666666-6666-4666-8666-6666666666d2', '社会实践', MORAL, { status: 'draft' }),
    ])
    await vi.waitFor(() => expect(shown()).toHaveLength(4))
    await page.getByRole('searchbox', { name: '搜索分组或项目' }).fill('德育')
    await vi.waitFor(() =>
      expect(shown().map((row) => [row.kind, row.context])).toEqual([
        ['group', 'false'],
        ['item', null],
        ['group', 'false'],
        ['item', null],
      ]),
    )
    // what the state filter keeps out stays out, and the section stays as
    // the place the rest is found in
    await page.getByRole('combobox', { name: '状态' }).click()
    await page.getByRole('option', { name: '未发布' }).click()
    await vi.waitFor(() =>
      expect(shown().map((row) => [row.kind, row.context])).toEqual([
        ['group', 'true'],
        ['item', null],
      ]),
    )
    expect(shown()[1]!.name).toContain('社会实践')
  })

  // The questions whose route finds some of the roster nowhere are marked
  // where the paper is read, not only inside each question: an
  // administrator sees which to open before anybody files (§32.93).
  it('marks a question whose route finds some of the roster nowhere, by how many', async () => {
    const OTHER = '66666666-6666-4666-8666-6666666666d9'
    const at = { itemTitle: '学生干部任职', levelNames: ['班级'] }
    await open({
      items: [
        { ...officerItem(), scoreGroupId: PAPER_ID },
        { ...officerItem(), id: OTHER, title: '志愿服务', scoreGroupId: PAPER_ID },
      ],
      reach: [
        { ...at, itemId: ITEM_ID, route: 'escalation', participants: 3 },
        { ...at, itemId: ITEM_ID, route: 'normal', participants: 12 },
      ],
    })
    await vi.waitFor(() =>
      expect(document.querySelectorAll('[data-testid="structure-review"]')).toHaveLength(2),
    )
    const cells = [...document.querySelectorAll('[data-testid="structure-review"]')]
    // a submission refused is said before an appeal refused
    const marked = cells[0]!.querySelector('[data-testid="structure-reach"]')!
    expect(marked.getAttribute('data-route')).toBe('normal')
    expect(marked.getAttribute('data-count')).toBe('12')
    expect(cells[1]!.querySelector('[data-testid="structure-reach"]')).toBeNull()
  })

  // The column read a single list off the stored policy, which has held two
  // routes for a long time, so it said nothing on every row.
  it('says how each question is reviewed from both of its routes, and when it is scored by a rule', async () => {
    const direct = question('66666666-6666-4666-8666-6666666666d3', '志愿服务', PAPER_ID, {
      currentRevision: { ...officerItem().currentRevision, reviewPolicy: { mode: 'none' } },
    })
    const formula = {
      ...formulaItem(),
      id: '66666666-6666-4666-8666-6666666666d4',
      scoreGroupId: PAPER_ID,
    }
    const granted = question('66666666-6666-4666-8666-6666666666d5', '基础分', PAPER_ID, {
      itemType: 'constant',
      maxEntries: null,
    })
    await open({
      items: [{ ...officerWithAppeals(), scoreGroupId: PAPER_ID }, direct, formula, granted],
      surfaces: BOTH_CALCULATORS,
    })
    await vi.waitFor(() =>
      expect(document.querySelectorAll('[data-testid="structure-review"]')).toHaveLength(4),
    )
    const said = (test: string, attribute: string) =>
      [...document.querySelectorAll(`[data-testid="${test}"]`)].map((cell) =>
        cell.getAttribute(attribute),
      )
    expect(said('structure-review', 'data-review')).toEqual(['1+1', 'direct', '1+0', 'automatic'])
    expect(said('structure-each', 'data-each')).toEqual(['2.00', '2.00', 'formula@1', '2.00'])
    // nobody files what everybody is given, so how often says nothing there
    const often = page.getByTestId('structure-most').elements()
    expect(often.map((cell) => cell.textContent !== '')).toEqual([true, true, true, false])
    // no amount to say, so what works it out is named as it is where it is chosen
    const offered = BOTH_CALCULATORS.collections['assessment/calculator-authoring-options']
    await expect
      .element(page.getByTestId('structure-each').nth(2))
      .toHaveTextContent(offered.at(-1)!.label)
  })

  // A table's amounts can all be read off it, so a question scored by one
  // says what a record is worth instead of that some rule decides.
  it('says the range of a table, and counts what a group can come to by the most in it', async () => {
    const tabled = (amounts: string[][], id: string, title: string) =>
      question(id, title, PAPER_ID, {
        maxEntries: 2,
        currentRevision: {
          ...officerItem().currentRevision,
          scoringConfig: {
            version: 1,
            calculator: {
              ref: 'lookup@1',
              config: {
                axes: [
                  {
                    key: 'post',
                    title: '职务',
                    options: amounts.map((_, at) => ({ value: `o${at}`, label: `职务${at}` })),
                  },
                ],
                amounts,
              },
            },
            aggregator: { ref: 'sum@1', config: {} },
            recognitions: {},
            bindings: { post: { kind: 'constant', value: 'o0' } },
          },
        },
      })
    await open({
      items: [
        tabled([['8'], ['-1.5'], ['5']], '66666666-6666-4666-8666-6666666666c1', '任职'),
        tabled([['3'], ['3.00']], '66666666-6666-4666-8666-6666666666c2', '值班'),
      ],
    })
    const each = page.getByTestId('structure-each')
    await expect.element(each.nth(0)).toMatchTextContent('-1.5 到 8')
    await expect.element(each.nth(1)).toMatchTextContent('3')
    await expect.element(each.nth(1)).not.toMatchTextContent('到')
  })
})

// A way of making questions that another plugin brings stands where the
// page's own ways are, drawn like them, and only where something can be made.
describe('a way to make questions that another plugin brings', () => {
  const asked: unknown[] = []
  const Way = ({ context: { batch: round, draw } }: { context: QuestionMakingContext }) =>
    draw({
      action: '导入旧项目',
      title: '从上一批次开始',
      hint: '沿用上一批次的分组和项目。',
      run: () => asked.push(round),
    })
  const key = () => page.getByRole('button', { name: '导入旧项目' })
  afterEach(() => {
    asked.length = 0
  })

  it('stands on the line beside the key that makes one by hand', async () => {
    await open({ items: [officerItem()], making: Way })
    const head = page.getByTestId('structure-head')
    await expect.element(head.getByRole('button', { name: '新建' })).toBeVisible()
    await expect.element(head.getByRole('button', { name: '导入旧项目' })).toBeVisible()
    await expect.element(page.getByText('从上一批次开始')).not.toBeInTheDocument()
    await key().click()
    expect(asked).toEqual([{ id: BATCH_ID, name: batch().name }])
  })

  it('is one more way to begin where nothing is set up yet', async () => {
    await open({ groups: [], making: Way })
    await expect.element(page.getByRole('button', { name: '开始设置' })).toBeVisible()
    await expect.element(page.getByText('从上一批次开始')).toBeVisible()
    await expect.element(page.getByText('沿用上一批次的分组和项目。')).toBeVisible()
    await key().click()
    expect(asked).toEqual([{ id: BATCH_ID, name: batch().name }])
  })

  it('leaves the words of the others whole, in the longer language too', async () => {
    await page.viewport(900, 800)
    try {
      await open({ groups: [], making: Way, locale: 'en-US' })
      const mark = page.getByText('Recommended', { exact: true })
      await expect.element(mark).toBeVisible()
      const { scrollWidth, clientWidth } = mark.element()
      expect(scrollWidth).toBeLessThanOrEqual(clientWidth)
    } finally {
      await page.viewport(1280, 800)
    }
  })

  it.each([
    ['with everything it had', [paper], [officerItem()]],
    ['that never had anything', [], []],
  ])('is not offered in a closed round %s', async (_, groups, items) => {
    await open({ status: 'archived', groups, items, making: Way })
    const head = page.getByTestId('structure-head')
    await expect.element(head).toBeVisible()
    if (items.length === 0) {
      await expect.element(page.getByText('没有分组或项目', { exact: true })).toBeVisible()
      await expect.element(page.getByRole('button', { name: '开始设置' })).not.toBeInTheDocument()
    }
    await expect.element(key()).not.toBeInTheDocument()
    // and the line keeps no room for keys it does not have
    for (const one of head.element().children) expect(one.childNodes.length).toBeGreaterThan(0)
  })
})

describe('rearranging the structure', () => {
  /** one row dragged onto another, the way a pointer does it: its top edge, or its middle */
  const dragOnto = (from: string, onto: string, where: 'top' | 'middle' = 'top') => {
    const rowOf = (title: string) =>
      [...document.querySelectorAll<HTMLElement>('[draggable="true"]')].find(
        (one) => (one.textContent ?? '').includes(title) && one.checkVisibility(),
      )!
    const source = rowOf(from)
    const target = rowOf(onto)
    const carried = new DataTransfer()
    const box = target.getBoundingClientRect()
    const at = { clientY: where === 'top' ? box.top + 1 : box.top + box.height / 2 }
    source.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: carried }))
    target.dispatchEvent(
      new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: carried, ...at }),
    )
    target.dispatchEvent(
      new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: carried, ...at }),
    )
  }

  it('leaves a voided question where it stands when its neighbours are reordered', async () => {
    const FIRST = '66666666-6666-4666-8666-6666666666a1'
    const VOIDED = '66666666-6666-4666-8666-6666666666a2'
    const LAST = '66666666-6666-4666-8666-6666666666a3'
    const touched: string[] = []
    const question = (id: string, title: string, sortOrder: number, voided = false) => ({
      ...officerItem(),
      id,
      title,
      scoreGroupId: PAPER_ID,
      sortOrder,
      ...(voided ? { status: 'voided', voidReason: '重复设置' } : {}),
    })
    await open({
      items: [
        question(FIRST, '志愿服务', 5),
        question(VOIDED, '社会实践', 6, true),
        question(LAST, '文艺演出', 7),
      ],
      touched,
    })
    await vi.waitFor(() =>
      expect(document.querySelectorAll('[draggable="true"]').length).toBeGreaterThanOrEqual(3),
    )

    dragOnto('文艺演出', '志愿服务')

    // the two live questions are renumbered; the voided one is never asked to move
    await vi.waitFor(() => expect(touched).toEqual([LAST, FIRST]))
    await new Promise((settle) => setTimeout(settle, 300))
    expect(touched).not.toContain(VOIDED)
  })

  // Numbered by position, a question dropped right before a voided one took
  // the voided one's own value, and the list reads ties by age - so the
  // older voided question stayed first and the drop did not take.
  it('puts a question dropped beside a voided one where it was dropped', async () => {
    const FIRST = '66666666-6666-4666-8666-6666666666b1'
    const VOIDED = '66666666-6666-4666-8666-6666666666b2'
    const LAST = '66666666-6666-4666-8666-6666666666b3'
    const touched: string[] = []
    const saved: { sortOrder?: number }[] = []
    const question = (id: string, title: string, sortOrder: number, createdAt: string) => ({
      ...officerItem(),
      id,
      title,
      scoreGroupId: PAPER_ID,
      sortOrder,
      createdAt,
      ...(id === VOIDED ? { status: 'voided', voidReason: '重复设置' } : {}),
    })
    const items = [
      question(FIRST, '志愿服务', 0, '2026-02-01T00:00:00.000Z'),
      question(VOIDED, '社会实践', 1, '2026-01-01T00:00:00.000Z'),
      question(LAST, '文艺演出', 2, '2026-03-01T00:00:00.000Z'),
    ]
    await open({ items, touched, saved: saved as never })
    await vi.waitFor(() =>
      expect(document.querySelectorAll('[draggable="true"]').length).toBeGreaterThanOrEqual(3),
    )

    dragOnto('文艺演出', '社会实践')
    await vi.waitFor(() => expect(touched).toContain(LAST))
    await new Promise((settle) => setTimeout(settle, 300))

    // the order the list will read back: by sort order, ties by age
    const now = new Map(items.map((one) => [one.id, one.sortOrder]))
    touched.forEach((id, index) => {
      const written = saved[index]?.sortOrder
      if (written !== undefined) now.set(id, written)
    })
    const read = [...items]
      .sort((a, b) => now.get(a.id)! - now.get(b.id)! || a.createdAt.localeCompare(b.createdAt))
      .map((one) => one.id)
    expect(read).toEqual([FIRST, LAST, VOIDED])
    expect(touched).not.toContain(VOIDED)
  })

  it('reorders a section among its siblings, and offers no way to drop one inside another', async () => {
    const section = (id: string, name: string, sortOrder: number) => ({
      id,
      parentGroupId: PAPER_ID,
      name,
      cap: null,
      floor: null,
      sortOrder,
      itemCount: 0,
    })
    const regrouped: unknown[] = []
    await open({
      groups: [
        paper,
        section('88888888-8888-4888-8888-8888888888b1', '德育素质', 0),
        section('88888888-8888-4888-8888-8888888888b2', '文体素质', 1),
      ],
      regrouped,
    })
    await vi.waitFor(() =>
      expect(document.querySelectorAll('[draggable="true"]').length).toBeGreaterThanOrEqual(2),
    )

    // into another section: the drop is not taken, so nothing is saved
    dragOnto('文体素质', '德育素质', 'middle')
    await new Promise((settle) => setTimeout(settle, 300))
    expect(regrouped).toHaveLength(0)

    // beside it, among its siblings: that is a reorder, and it is saved
    dragOnto('文体素质', '德育素质', 'top')
    await vi.waitFor(() => expect(regrouped).toHaveLength(1))
  })
})

describe('review waiting for a reviewer', () => {
  const gaps = [
    {
      nodeId: 'n-major',
      nodeName: '大数据管理与应用',
      unitPath: ['示例大学', '管理学院', '大数据管理与应用'],
      roleIds: [ROLE_ID],
      roleNames: ['推免专业负责人'],
      reason: 'no-assignee' as const,
      waiting: 1,
    },
    {
      nodeId: 'n-class',
      nodeName: '1班',
      unitPath: ['示例大学', '管理学院', '1班'],
      roleIds: [ROLE_ID],
      roleNames: ['班长', '学习委员'],
      reason: 'no-independent-reviewer' as const,
      waiting: 4,
    },
    {
      nodeId: 'n-class-2',
      nodeName: '1班',
      unitPath: ['示例大学', '信息学院', '1班'],
      roleIds: [ROLE_ID],
      roleNames: ['班长'],
      reason: 'no-assignee' as const,
      waiting: 3,
    },
    {
      nodeId: null,
      nodeName: null,
      unitPath: [],
      roleIds: [ROLE_ID],
      roleNames: ['辅导员'],
      reason: 'no-assignee' as const,
      waiting: 2,
    },
  ]

  it('shows waiting reviews in the common dock and opens their units only when asked', async () => {
    await open({ alerts: gaps })
    const notice = page.getByTestId('review-gap-notice')
    await expect.element(notice).toHaveAttribute('data-waiting', '10')
    // a step that stopped at no unit is not one more unit
    await expect.element(notice).toHaveAttribute('data-units', '3')
    // the rows wait behind a press: the page under this is the paper
    expect(page.getByTestId('review-gap-row').elements()).toHaveLength(0)
    expect(page.getByTestId('structure-head').element().contains(notice.element())).toBe(false)
    const dock = page.getByTestId('page-notices').element()
    expect(dock.contains(notice.element())).toBe(true)
    expect(getComputedStyle(dock.parentElement!).position).toBe('sticky')
    expect(notice.element().hasAttribute('title')).toBe(false)
    expect(notice.element().querySelector('[title]')).toBeNull()
    const headHeight = page.getByTestId('structure-head').element().getBoundingClientRect().height
    await notice.click()
    const details = page.getByTestId('review-gap-details')
    await expect
      .element(details.getByRole('link', { name: '去任命' }))
      .toHaveAttribute('href', `/assessment/batches/${BATCH_ID}/access?tab=duties&state=vacant`)
    expect(page.getByTestId('structure-head').element().getBoundingClientRect().height).toBe(
      headHeight,
    )
    await vi.waitFor(() => expect(page.getByTestId('review-gap-row').elements()).toHaveLength(4))
    // two classes called 1 are told apart by where they sit
    expect(
      page
        .getByTestId('review-gap-row')
        .elements()
        .map((row) => [
          row.getAttribute('data-place'),
          row.getAttribute('data-reason'),
          row.getAttribute('data-count'),
        ]),
    ).toEqual([
      ['管理学院/大数据管理与应用', 'no-assignee', '1'],
      ['管理学院/1班', 'no-independent-reviewer', '4'],
      ['信息学院/1班', 'no-assignee', '3'],
      ['', 'no-assignee', '2'],
    ])
    await details.getByRole('button', { name: '收起' }).click()
    await vi.waitFor(() => expect(page.getByTestId('review-gap-row').elements()).toHaveLength(0))
  })

  // Read again every minute, it stands on the page for as long as review
  // waits: as a live region it cut into a screen reader each time a count
  // moved, and read the opened rows out in one breath. And its way to
  // appoint is a button, not a link in running prose: inside the notice's
  // title it was underlined like one.
  it('stands quietly on the page, with its way to appoint drawn as a button', async () => {
    await open({ alerts: gaps })
    const notice = page.getByTestId('review-gap-notice')
    await expect.element(notice).toBeVisible()
    const quiet = (element: Element | null) =>
      element === null ||
      (!['alert', 'status', 'log'].includes(element.getAttribute('role') ?? '') &&
        element.getAttribute('aria-live') === null)
    const inside = [notice.element(), ...notice.element().querySelectorAll('*')]
    expect(inside.every(quiet)).toBe(true)
    await notice.click()
    const appoint = page
      .getByTestId('review-gap-details')
      .getByRole('link', { name: '去任命' })
      .element()
    expect(getComputedStyle(appoint).textDecorationLine).toBe('none')
  })

  it('offers no way to appoint to a reader who cannot give out the roles', async () => {
    await open({ alerts: gaps, manage: false })
    const notice = page.getByTestId('review-gap-notice')
    await expect.element(notice).toBeVisible()
    expect(notice.element().tagName).toBe('BUTTON')
    await notice.click()
    expect(page.getByTestId('review-gap-details').getByRole('link').elements()).toHaveLength(0)
  })

  it('pages blocked groups while keeping the complete waiting count', async () => {
    const alerts = Array.from({ length: 21 }, (_, i) => ({
      ...gaps[0]!,
      nodeId: `unit-${i + 1}`,
      nodeName: `组织 ${i + 1}`,
      unitPath: ['示例大学', `组织 ${i + 1}`],
    }))
    await open({ alerts })
    const notice = page.getByTestId('review-gap-notice')
    await expect.element(notice).toHaveAttribute('data-waiting', '21')
    await notice.click()
    await expect
      .element(page.getByTestId('review-gap-row').last())
      .toHaveAttribute('data-node', 'unit-20')
    const pager = page.getByTestId('review-gap-pager')
    await pager.getByRole('button', { name: '2', exact: true }).click()
    await expect
      .element(page.getByTestId('review-gap-row').first())
      .toHaveAttribute('data-node', 'unit-21')
    expect(page.getByTestId('review-gap-row').all()).toHaveLength(1)
  })

  it('says nothing where no review is waiting', async () => {
    await open({ items: [{ ...officerItem(), scoreGroupId: PAPER_ID }] })
    await vi.waitFor(() =>
      expect(page.getByText('学生干部任职').elements().length).toBeGreaterThan(0),
    )
    expect(document.querySelector('[data-testid="review-gap-notice"]')).toBeNull()
  })

  it('opens unreachable project details from the common warning dock without reviewer gaps', async () => {
    await open({
      cannotSubmit: 2,
      reach: [
        {
          itemId: ITEM_ID,
          itemTitle: '志愿服务活动',
          route: 'normal',
          participants: 2,
          levelNames: ['专业方向'],
        },
      ],
    })
    const notice = page.getByTestId('items-unreachable-notice')
    await expect.element(notice).toBeVisible()
    expect(notice.element().tagName).toBe('BUTTON')
    expect(notice.element().hasAttribute('title')).toBe(false)
    expect(notice.element().querySelector('[title]')).toBeNull()
    expect(page.getByTestId('review-gap-notice').elements()).toHaveLength(0)
    const dock = page.getByTestId('page-notices').element()
    expect(getComputedStyle(dock.parentElement!).position).toBe('sticky')
    expect(dock.contains(notice.element())).toBe(true)
    await notice.click()
    const dialog = page.getByTestId('unreachable-dialog')
    await expect.element(dialog).toBeVisible()
    await expect.element(dialog.getByRole('heading', { name: '无法申报的项目' })).toBeVisible()
    const question = dialog.getByTestId('unreachable-question')
    await expect.element(question.getByText('志愿服务活动', { exact: true })).toBeVisible()
    await expect.element(question).toHaveAttribute('data-chosen', 'true')
    await expect.element(dialog.getByTestId('unreachable-people')).toBeVisible()
  })

  it('keeps unresolvable project warnings off an archived batch', async () => {
    await open({
      status: 'archived',
      alerts: gaps,
      cannotSubmit: 2,
      cannotAppeal: 3,
      items: [{ ...officerItem(), scoreGroupId: PAPER_ID }],
    })
    await expect.element(page.getByTestId('structure-table')).toBeVisible()
    expect(page.getByTestId('review-gap-notice').elements()).toHaveLength(0)
    expect(page.getByTestId('items-unreachable-notice').elements()).toHaveLength(0)
    expect(page.getByTestId('items-unappealable-notice').elements()).toHaveLength(0)
    expect(page.getByTestId('page-notices').elements()).toHaveLength(0)
  })

  for (const locale of ['zh-CN', 'en-US'] as const) {
    it(`does not move the paper when the gap summary arrives on a phone in ${locale}`, async () => {
      await page.viewport(390, 844)
      let reply: () => void = () => {}
      const answer = new Promise<void>((resolve) => {
        reply = resolve
      })
      await open({ alerts: gaps, locale, alertsAfter: answer, inShell: true })
      await expect.element(page.getByTestId('structure-table')).toBeVisible()
      // the batch body arrives with a short rise; measure where it comes to rest,
      // or a slow machine reads the rise itself as the paper moving
      const table = page.getByTestId('structure-table').element()
      await expect.poll(() => atRest(table)).toBe(true)
      const top = table.getBoundingClientRect().top
      reply()
      await expect.element(page.getByTestId('review-gap-notice')).toBeVisible()
      expect(page.getByTestId('structure-table').element().getBoundingClientRect().top).toBe(top)
      const dock = page.getByTestId('page-notices').element()
      const viewport = document.querySelector('[data-slot="batch-notice-viewport"]')!
      expect(getComputedStyle(viewport).position).toBe('fixed')
      expect(dock.contains(page.getByTestId('review-gap-notice').element())).toBe(true)
      expect(dock.getBoundingClientRect().bottom).toBeCloseTo(window.innerHeight - 56 - 64, 0)
      expect(page.getByTestId('structure-head').element().contains(dock)).toBe(false)
      await page.viewport(1280, 800)
    })

    it(`keeps review-gap details reachable on a phone in ${locale}`, async () => {
      await page.viewport(390, 844)
      await open({ alerts: gaps, locale, inShell: true })
      const notice = page.getByTestId('review-gap-notice')
      await expect.element(notice).toBeVisible()
      const bounds = notice.element().getBoundingClientRect()
      expect(bounds.left).toBeGreaterThanOrEqual(0)
      expect(bounds.right).toBeLessThanOrEqual(390)
      const main = document.querySelector('main')!
      const content = main.getBoundingClientRect()
      expect(bounds.top).toBeGreaterThanOrEqual(content.top)
      expect(bounds.bottom).toBeLessThanOrEqual(
        content.bottom - (parseFloat(getComputedStyle(main).paddingBottom) || 0),
      )
      await notice.click()
      const dialog = page.getByTestId('review-gap-details')
      await expect.element(dialog).toBeVisible()
      expect(page.getByTestId('review-gap-row').elements()).toHaveLength(4)
      const action = page.getByTestId('review-gap-appoint').element().getBoundingClientRect()
      expect(action.left).toBeGreaterThanOrEqual(0)
      expect(action.right).toBeLessThanOrEqual(390)
      await page.viewport(1280, 800)
    })
  }
})

describe('when the round cannot be read', () => {
  it('says the questions could not be read, on a card of its own, with a way to ask again', async () => {
    let fail = true
    const onPaper = { ...officerItem(), scoreGroupId: PAPER_ID }
    await open({
      itemsRead: () =>
        fail
          ? Effect.fail(apiError('INTERNAL_ERROR'))
          : Effect.succeed({ items: [onPaper], capabilities: { canManage: true } }),
    })
    await vi.waitFor(() =>
      expect(document.querySelector('[data-slot="resource-state"]')).not.toBeNull(),
    )
    const failure = document.querySelector<HTMLElement>('[data-slot="resource-state"]')!
    expect(failure.getAttribute('data-state')).toBe('failed')
    // on the page's bare ground: a heading under the page's own, not a line
    expect(failure.querySelector('h2')).not.toBeNull()
    // and off both edges of it alike
    const card = failure.getBoundingClientRect()
    expect(card.left).toBe(24)
    expect(document.documentElement.clientWidth - card.right).toBe(24)
    fail = false
    await page.getByRole('button', { name: '重试' }).click()
    await vi.waitFor(() =>
      expect(page.getByText('学生干部任职').elements().length).toBeGreaterThan(0),
    )
  })

  it('offers no second try to a reader refused the questions', async () => {
    await open({ itemsRead: () => Effect.fail(apiError('ACCESS_DENIED')) })
    await vi.waitFor(() =>
      expect(document.querySelector('[data-slot="resource-state"]')).not.toBeNull(),
    )
    const failure = document.querySelector<HTMLElement>('[data-slot="resource-state"]')!
    expect(failure.getAttribute('data-state')).toBe('denied')
    expect(page.getByRole('button', { name: '重试' }).elements()).toHaveLength(0)
  })

  // What a question may be set to failed alone, and an opened question was
  // a blank pane with nothing said.
  it('says so when what a question may be set to cannot be read', async () => {
    await open({
      items: [officerItem()],
      question: ITEM_ID,
      optionsRead: () => Effect.fail(apiError('INTERNAL_ERROR')),
    })
    await vi.waitFor(() =>
      expect(document.querySelector('[data-slot="resource-state"]')).not.toBeNull(),
    )
    expect(document.querySelector('[data-slot="resource-state"]')!.getAttribute('data-state')).toBe(
      'failed',
    )
    await expect.element(page.getByRole('button', { name: '重试' })).toBeVisible()
  })
})

describe('while the page loads', () => {
  it('outlines the page it is about to be, rather than one slab', async () => {
    let release: (() => void) | undefined
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    await renderScreen({
      client: fakeClient({
        app: {
          getManifest: () =>
            Effect.succeed({ ...emptyManifest(), pages: PAGES, ...CALCULATOR_SURFACES }),
        },
        assessment: {
          getBatch: () => Effect.succeed({ batch: batch() }),
          listScoreGroups: () =>
            Effect.promise(() => held).pipe(
              Effect.as({ groups: [paper], version: 1, capabilities: { canManage: true } }),
            ),
          listItems: () => Effect.succeed({ items: [], capabilities: { canManage: true } }),
          itemOptions: () => Effect.succeed({ orgTypes: [], roles: [] }),
          reviewAlerts: () =>
            Effect.succeed({
              groups: [],
              blocked: { groupPage: 1, groupTotal: 0, pageSize: 20, waiting: 0, units: 0 },
              unreachable: NOBODY_UNREACHABLE,
            }),
        },
      }),
      routes: [
        { path: '/assessment/batches/:batchId/items', element: <ItemSettingsPage /> },
      ] as never,
      route: `/assessment/batches/${BATCH_ID}/items`,
    })
    const outline = page.getByTestId('structure-skeleton')
    await expect.element(outline).toBeVisible()
    // a heading and a card of rows, not a single block
    expect(outline.element().querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(6)
    release?.()
    await vi.waitFor(() =>
      expect(document.querySelector('[data-testid="structure-skeleton"]')).toBeNull(),
    )
  })
})
