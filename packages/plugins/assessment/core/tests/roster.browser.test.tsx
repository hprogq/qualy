import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { DEFAULT_VIEWPORT } from './support/claims-pages.tsx'
import {
  type Asked,
  CLASS_1,
  CLASS_3,
  filed,
  managedBatch,
  numberOf,
  openRoster,
  participantId,
  peopleOf,
  peoplePageOf,
  personOf,
  type RosterScene,
  SOFTWARE,
  STAFF,
  STUDENT,
} from './support/roster-scene.tsx'
import { addressNow, apiError } from './support/screen.tsx'

// The people of a round: who they are and how far each has got, unit by unit;
// how they are found, narrowed and put in order; and taking several of them at
// once. One of them opened, and what is done to the roster, are in suites of
// their own.

afterEach(() => page.viewport(DEFAULT_VIEWPORT.width, DEFAULT_VIEWPORT.height))

const table = () => page.getByTestId('claims-table')
const rows = () => table().getByRole('row')
const line = (n: number) =>
  table()
    .element()
    .querySelector(`[data-row="${participantId(n)}"]`)
const unit = (id: string) => document.querySelector<HTMLElement>(`[data-line="${id}"]`)!
const find = () => page.getByRole('searchbox', { name: '搜索参评人' })
const keys = () => page.getByRole('group', { name: '按进度筛选' })
const said = () => new URL(addressNow(), 'http://here').searchParams
const heads = () =>
  table()
    .getByRole('columnheader')
    .elements()
    .map((head) => head.getAttribute('data-column'))

const open = async (at = '', scene: RosterScene = {}, width = 1440, height = 900) => {
  await page.viewport(width, height)
  const rendered = await openRoster({ ...scene, at })
  await expect.element(page.getByText('参评名单').first()).toBeVisible()
  return rendered
}

/** what the list was asked for, one read after another */
const listening = (people = peopleOf(8)) => {
  const asked: Asked[] = []
  return {
    asked,
    people,
    stubs: {
      listRoster: ({ query }: { query: Asked }) => {
        asked.push(query)
        return Effect.succeed(peoplePageOf(people, query))
      },
    },
  }
}

describe('the people of a round', () => {
  it('are told with where they stand, how far each has got and what they come to', async () => {
    await open()
    await expect.poll(() => rows().elements().length).toBe(9)
    await expect.element(rows().nth(1)).toMatchTextContent(`孙成${numberOf(1)}`)
    await expect.element(rows().nth(1)).toMatchTextContent('未申报')
    await expect.element(rows().nth(2)).toMatchTextContent(/审核中.*最长 4 天/)
    await expect.element(rows().nth(3)).toMatchTextContent('已审结')
    await expect.element(rows().nth(4)).toMatchTextContent(/待处理.*剩余 2 天/)
    await expect.element(rows().nth(5)).toMatchTextContent(/无人可审.*2 条/)
    await expect.element(rows().nth(5)).toMatchTextContent('61.25')
    // the groups of the round are columns of their own, and the total stays last
    expect(heads().slice(0, 4)).toEqual(['person', 'unit', 'filed', 'state'])
    expect(heads().at(-1)).toBe('total')
    // only the table scrolls: the window has what it has room for
    expect(document.documentElement.scrollWidth).toBe(1440)
    expect(document.documentElement.scrollHeight).toBe(900)
  })

  it('are counted beside their units, and by how many are left once something narrows them', async () => {
    await open()
    await expect.poll(() => unit(SOFTWARE).textContent).toContain('6')
    // everybody is under the college, which is no choice and is not offered
    expect(page.getByText('信息学院').elements()).toHaveLength(0)
    await keys()
      .getByRole('button', { name: /^未申报/ })
      .click()
    await expect.poll(() => rows().elements().length).toBe(3)
    // two of the eight have filed nothing: one in the first class and one in the third
    await expect.poll(() => unit(CLASS_1).textContent).toBe('软件 1 班13')
    await expect.poll(() => unit(CLASS_3).textContent).toBe('网工 3 班12')
    await expect.element(page.getByTestId('narrowed')).toMatchTextContent('符合条件 2 人')
    await page.getByRole('button', { name: '清除筛选' }).click()
    await expect.poll(() => rows().elements().length).toBe(9)
  })

  it('are those of one unit once it is chosen, and the title says which', async () => {
    const { asked, stubs } = listening()
    await open('?q=2023', { stubs })
    await page.getByRole('button', { name: '软件工程', exact: true }).click()
    await expect.poll(() => said().get('unit')).toBe(SOFTWARE)
    // whatever else they are looked for by stays
    await expect
      .poll(() => asked.at(-1))
      .toMatchObject({ unitId: SOFTWARE, search: '2023', page: '1' })
    await expect.element(page.getByRole('heading', { name: '软件工程' })).toBeVisible()
    await expect.poll(() => rows().elements().length).toBe(7)
    // folded away, a unit still says how many it holds
    await page.getByRole('button', { name: '收起软件工程' }).click()
    await expect.poll(() => document.querySelector(`[data-line="${CLASS_1}"]`)).toBeNull()
    expect(unit(SOFTWARE).textContent).toContain('6')
  })

  it('says so where the unit an address names has nobody in the round', async () => {
    await open(`?unit=${STAFF}`)
    await expect.element(page.getByRole('heading', { name: '所选单位' })).toBeVisible()
    await expect.element(page.getByTestId('desk-empty')).toMatchTextContent('该单位没有参评人')
  })

  it('are narrowed and put in order through the server, from the first page', async () => {
    const { asked, stubs } = listening(peopleOf(60))
    await open('?page=2', { people: peopleOf(60), stubs })
    await expect.poll(() => rows().elements().length).toBe(11)
    await table().getByRole('button', { name: '总分' }).click()
    await page.getByRole('button', { name: '降序' }).click()
    await expect.poll(() => said().get('sort')).toBe('-total')
    expect(said().get('page')).toBeNull()
    await expect.poll(() => asked.at(-1)).toMatchObject({ sort: '-total', page: '1' })
    await expect.element(rows().nth(1)).toMatchTextContent('参评人60')
    // to a stretch of what everybody comes to, by typing where it begins
    await table().getByRole('button', { name: '总分' }).click()
    await page.getByRole('textbox', { name: '最小值' }).fill('74')
    await userEvent.keyboard('{Enter}')
    await expect.poll(() => said().get('f')).toBe(JSON.stringify({ total: { from: 74, to: null } }))
    await userEvent.keyboard('{Escape}')
    await expect.poll(() => rows().elements().length).toBe(6)
  })

  it('have only their unit and since when, before anybody could file anything', async () => {
    await open('', { roster: { begun: false } })
    await expect.poll(() => rows().elements().length).toBe(9)
    expect(heads()).toEqual(['person', 'unit', 'joined'])
    expect(keys().elements()).toHaveLength(0)
  })

  it('are told by their kind where there is more than one', async () => {
    await open('', {
      people: [personOf(1), personOf(2, { userTypeId: STAFF })],
      roster: {
        types: [
          { id: STUDENT, name: '学生', many: 1 },
          { id: STAFF, name: '教职工', many: 1 },
        ],
      },
    })
    await expect.element(rows().nth(2)).toMatchTextContent('教职工')
    expect(heads()).toContain('type')
  })

  it('says as of when the points hold, and reads again while newer ones are worked out', async () => {
    let ready = false
    await open('', {
      stubs: {
        listRoster: ({ query }: { query: Asked }) =>
          Effect.succeed(
            peoplePageOf(peopleOf(3), query, ready ? {} : { scoredAt: null, scoring: true }),
          ),
      },
    })
    await expect.element(page.getByText('正在计算成绩')).toBeVisible()
    ready = true
    // on its own, and soon: nobody has to press anything
    await expect.element(page.getByText(/^成绩截至/)).toBeVisible()
  })

  it('says that the list could not be read, and reads it again on a press', async () => {
    let down = true
    await open('', {
      stubs: {
        listRoster: ({ query }: { query: Asked }) =>
          down
            ? Effect.fail(apiError('BAD_REQUEST'))
            : Effect.succeed(peoplePageOf(peopleOf(3), query)),
      },
    })
    const again = page.getByRole('button', { name: '重试' })
    await expect.element(again).toBeVisible()
    down = false
    await again.click()
    await expect.poll(() => rows().elements().length).toBe(4)
  })
})

describe('a reader who only answers for some of them', () => {
  const reader = managedBatch({
    manageable: false,
    capabilities: {
      personal: false,
      review: false,
      record: false,
      manage: false,
      redetermine: false,
      readAll: true,
      statistics: false,
    },
  })

  it('sees them, and is offered nothing that changes the roster', async () => {
    const people = [1, 4, 7].map((n) => personOf(n))
    await open('', { batch: reader, people })
    await expect.poll(() => rows().elements().length).toBe(4)
    // the one unit they are of is what the list is called
    await expect.element(page.getByRole('heading', { name: '软件 1 班' })).toBeVisible()
    expect(page.getByRole('button', { name: '添加参评人' }).elements()).toHaveLength(0)
    expect(page.getByRole('tab', { name: /组织变更/ }).elements()).toHaveLength(0)
    await rows().nth(1).getByRole('checkbox').click()
    await expect.element(page.getByText('已选 1 人')).toBeVisible()
    expect(page.getByRole('button', { name: '移出名单' }).elements()).toHaveLength(0)
    await expect.element(page.getByRole('button', { name: '查看申报记录' })).toBeEnabled()
  })
})

describe('a round with nobody on it', () => {
  it('says so and offers to add somebody, to whoever may', async () => {
    await open('', { people: [] })
    const none = page.getByTestId('desk-empty')
    await expect.element(none).toMatchTextContent('尚未添加参评人')
    await expect.element(none).toMatchTextContent('学工号')
    await expect.element(none.getByRole('button', { name: '添加参评人' })).toBeEnabled()
  })

  it('takes no more once it is archived', async () => {
    await open('', { people: [], batch: managedBatch({ status: 'archived' }) })
    await expect.element(page.getByTestId('desk-empty')).toMatchTextContent('尚未添加参评人')
    expect(page.getByRole('button', { name: '添加参评人' }).elements()).toHaveLength(0)
  })
})

describe('finding somebody', () => {
  it('opens the first of them on Enter, once the list is of what was typed', async () => {
    await open()
    await expect.poll(() => rows().elements().length).toBe(9)
    await find().fill('王诗昊')
    await userEvent.keyboard('{Enter}')
    await expect.poll(() => said().get('participant')).toBe(participantId(5))
    expect(said().get('q')).toBe('王诗昊')
  })

  it('opens nobody for words somebody has typed on from', async () => {
    let answer: (() => void) | null = null
    await open('', {
      stubs: {
        listRoster: ({ query }: { query: Asked }) =>
          query.search === '王'
            ? Effect.promise(
                () =>
                  new Promise((resolve) => {
                    answer = () => resolve(peoplePageOf(peopleOf(8), query))
                  }),
              )
            : Effect.succeed(peoplePageOf(peopleOf(8), query)),
      },
    })
    await expect.poll(() => rows().elements().length).toBe(9)
    await find().fill('王')
    await userEvent.keyboard('{Enter}')
    await expect.poll(() => answer).not.toBeNull()
    await find().fill('王航')
    answer!()
    await expect.poll(() => rows().elements().length).toBe(2)
    expect(said().get('participant')).toBeNull()
  })

  it('leaves only the people whose numbers were pasted, and says of the others what is known', async () => {
    const people = peopleOf(8)
    await open('', {
      people,
      stubs: {
        listRoster: ({ query }: { query: Asked }) =>
          Effect.succeed(
            peoplePageOf(people, query, {
              ...(query.numbers === undefined
                ? {}
                : {
                    missing: [
                      { number: '2023149901', name: null, removedAt: null, unitName: null },
                      {
                        number: '2023140136',
                        name: '许知行',
                        removedAt: null,
                        unitName: '软件 2 班',
                      },
                    ],
                  }),
            }),
          ),
      },
    })
    await expect.poll(() => rows().elements().length).toBe(9)
    await find().click()
    await paste(find().element(), `孙成\t${numberOf(1)}\n王航\t${numberOf(3)}\n\t2023149901`)
    await expect.poll(() => said().get('no')).toBe(`${numberOf(1)},${numberOf(3)},2023149901`)
    await expect.element(page.getByTestId('chosen-numbers')).toMatchTextContent('3 个学工号')
    await expect.element(find()).toHaveValue('')
    await expect.poll(() => rows().elements().length).toBe(3)
    await page.getByTestId('missing-numbers').click()
    const window = page.getByRole('dialog', { name: '未找到的学工号' })
    await expect.element(window).toMatchTextContent('没有此学工号，或不在你的管理范围内')
    await expect.element(window).toMatchTextContent('许知行')
    await expect.element(window).toMatchTextContent('软件 2 班，未在名单中')
    await expect.element(window.getByRole('button', { name: '添加到名单' })).toBeVisible()
    await userEvent.keyboard('{Escape}')
    // and a press of backspace in the empty field gives them back
    await find().click()
    await userEvent.keyboard('{Backspace}')
    await expect.poll(() => said().get('no')).toBeNull()
  })

  it('looks for a single number as it looks for any other words', async () => {
    await open()
    await expect.poll(() => rows().elements().length).toBe(9)
    await find().click()
    await paste(find().element(), numberOf(2))
    await find().fill(numberOf(2))
    await expect.poll(() => said().get('q')).toBe(numberOf(2))
    expect(said().get('no')).toBeNull()
  })
})

/** a paste as a browser hands it to a field */
const paste = async (field: Element, text: string) => {
  const data = new DataTransfer()
  data.setData('text/plain', text)
  field.dispatchEvent(
    new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
  )
}

describe('several of them', () => {
  it('are kept from page to page, and are everybody the list finds on a press', async () => {
    await open('', { people: peopleOf(60) })
    await expect.poll(() => rows().elements().length).toBe(51)
    await rows().nth(1).getByRole('checkbox').click()
    await expect.element(page.getByText('已选 1 人')).toBeVisible()
    await page.getByRole('button', { name: '下一页' }).click()
    await expect.poll(() => rows().elements().length).toBe(11)
    await rows().nth(1).getByRole('checkbox').click()
    await expect.element(page.getByText('已选 2 人')).toBeVisible()
    // a whole page taken, there is more to take
    await page.getByRole('checkbox', { name: '选择本页全部' }).click()
    await expect.element(page.getByText('已选 11 人')).toBeVisible()
    await page.getByRole('button', { name: '选择全部 60 人' }).click()
    await expect.element(page.getByText('已选 60 人')).toBeVisible()
    await rows().nth(1).getByRole('checkbox').click()
    await expect.element(page.getByText('已选 59 人')).toBeVisible()
    await page.getByRole('button', { name: '取消选择' }).click()
    await expect.element(page.getByText(/第 51 至 60 人/)).toBeVisible()
  })

  it('are nobody any more once the list is of somebody else', async () => {
    await open('', { people: peopleOf(60) })
    await expect.poll(() => rows().elements().length).toBe(51)
    await page.getByRole('checkbox', { name: '选择本页全部' }).click()
    await page.getByRole('button', { name: '选择全部 60 人' }).click()
    await keys()
      .getByRole('button', { name: /^未申报/ })
      .click()
    await expect.poll(() => rows().elements().length).toBe(13)
    expect(page.getByText(/^已选/).elements()).toHaveLength(0)
  })

  it('go to the page of claims with the way back to this list as it was', async () => {
    await open(`?unit=${SOFTWARE}&sort=-total`)
    await expect.poll(() => rows().elements().length).toBe(7)
    await rows().nth(1).getByRole('checkbox').click()
    await rows().nth(2).getByRole('checkbox').click()
    await page.getByRole('button', { name: '查看申报记录' }).click()
    await expect.poll(addressNow).toContain('/claims?')
    expect(said().get('who')!.split(',')).toHaveLength(2)
    expect(said().get('from')).toBe('roster')
    const back = new URLSearchParams(said().get('back')!)
    expect([back.get('unit'), back.get('sort')]).toEqual([SOFTWARE, '-total'])
  })

  it('are copied by name or by number, also the ones no page has shown', async () => {
    const written: string[] = []
    vi.spyOn(navigator.clipboard, 'write').mockImplementation(async ([item]) => {
      written.push(await (await item!.getType('text/plain')).text())
    })
    await open('', { people: peopleOf(60) })
    await expect.poll(() => rows().elements().length).toBe(51)
    await rows().nth(1).getByRole('checkbox').click()
    await page.getByRole('button', { name: '复制' }).click()
    await page.getByRole('menuitem', { name: '姓名' }).click()
    await expect.poll(() => written).toEqual(['孙成'])
    await page.getByRole('checkbox', { name: '选择本页全部' }).click()
    await page.getByRole('button', { name: '选择全部 60 人' }).click()
    await rows().nth(1).getByRole('checkbox').click()
    await page.getByRole('button', { name: '复制' }).click()
    await page.getByRole('menuitem', { name: '学工号' }).click()
    await expect.poll(() => written.length).toBe(2)
    expect(written[1]!.split('\n')).toHaveLength(59)
    expect(written[1]).not.toContain(numberOf(1))
    vi.restoreAllMocks()
  })
})

describe('the people in the hand', () => {
  it('come first, with the units and what narrows them from below', async () => {
    await open('', {}, 390, 844)
    const list = page.getByTestId('people-list')
    await expect.poll(() => list.getByRole('button').elements().length).toBe(8)
    await expect.element(list.getByRole('button').nth(1)).toMatchTextContent('李心靖')
    await expect.element(list.getByRole('button').nth(1)).toMatchTextContent('审核中')
    expect(document.documentElement.scrollWidth).toBe(390)
    await page.getByTestId('choose-unit').click()
    const rise = page.getByRole('dialog', { name: '单位' })
    await expect.element(rise).toBeVisible()
    // told with the units it is under, which take no lines of their own
    await rise.getByRole('button', { name: /^网工 3 班/ }).click()
    await expect.poll(() => said().get('unit')).toBe(CLASS_3)
    await expect.element(rise).not.toBeInTheDocument()
    await expect.element(page.getByTestId('choose-unit')).toMatchTextContent('网工 3 班')
    await expect.poll(() => list.getByRole('button').elements().length).toBe(2)
    await page.getByRole('button', { name: '筛选', exact: true }).click()
    const filters = page.getByRole('dialog', { name: '筛选' })
    await filters.getByRole('button', { name: /进度/ }).click()
    const progress = page.getByRole('dialog', { name: /进度/ })
    await progress.getByRole('checkbox', { name: /未申报/ }).click()
    await expect.poll(() => said().get('f')).toBe(JSON.stringify({ state: ['none'] }))
    await progress.getByRole('button', { name: /^显示/ }).click()
    await expect.poll(() => list.getByRole('button').elements().length).toBe(1)
  })
})

describe('the pieces somebody’s claims are drawn in', () => {
  it('are one to a claim while there is room, in the ink of how each stands', async () => {
    await open('', {
      people: [personOf(1, { claims: filed({ owner: 1, review: 1, refused: 1, settled: 1 }) })],
    })
    await expect.poll(() => line(1)?.querySelectorAll('[aria-hidden] > span').length).toBe(4)
  })
})
