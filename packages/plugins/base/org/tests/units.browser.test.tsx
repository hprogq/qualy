import OrgPage from '../src/client/OrgPage.tsx'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { Effect } from 'effect'
import { later, standing } from '@qualy/testkit/browser'
import { addressNow, apiError } from './support/screen.tsx'
import { open, TYPES, UNITS, units, write } from './support/world.tsx'

// The structure as somebody keeps it: the whole of it at once, one unit with
// what stands under it, and everything that is done to units by the dozen.

// The page fetches them once it stands. Made from their sources that can take longer
// than a test waits, and only for the first of them.
beforeAll(() => import('../src/client/structure/UnitDialogs.tsx'))

const at = (route: string, options?: Parameters<typeof open>[2]) =>
  open(<OrgPage />, route, options)
const button = (name: string | RegExp) => page.getByRole('button', { name })
const dialog = () => page.getByRole('dialog')
const asked = (call: ReturnType<typeof write>) =>
  vi.waitFor(() => {
    expect(call).toHaveBeenCalledOnce()
    return call.mock.calls[0]![0]
  })
const act = async (unit: string, name: string) => {
  await button(`「${unit}」的更多操作`).click()
  await page.getByRole('menuitem', { name, exact: true }).click()
}

describe('the whole organization', () => {
  beforeEach(() => page.viewport(1440, 900))

  it('draws every unit with how many people are in it, and opens the one that is pressed', async () => {
    await at('/')
    const chart = page.getByRole('group', { name: '组织结构图' })
    const block = (name: string) => chart.getByRole('button', { name: new RegExp(`^${name}`) })
    // what is under a unit counts towards it
    await expect.element(block('软件学院')).toMatchTextContent('软件学院60')
    await expect.element(block('2023级10班')).toMatchTextContent('2023级10班0')
    // the same height for as many people, and more for more
    const tall = (name: string) => block(name).element().getBoundingClientRect().height
    expect(tall('软件学院')).toBeGreaterThan(tall('外语学院') * 1.5)
    await block('软件学院').click()
    await expect.poll(addressNow).toContain(`node=${UNITS.software}`)
  })

  it('goes from unit to unit with the arrow keys, in one stop', async () => {
    await at('/')
    const chart = page.getByRole('group', { name: '组织结构图' })
    await expect.element(chart).toBeVisible()
    expect(chart.element().querySelectorAll('[tabindex="0"]')).toHaveLength(1)
    chart.element().querySelector<HTMLElement>('[tabindex="0"]')!.focus()
    await userEvent.keyboard('{ArrowRight}')
    expect(document.activeElement?.textContent).toContain('教务处')
    await userEvent.keyboard('{ArrowDown}{ArrowRight}')
    expect(document.activeElement?.textContent).toContain('2023级')
  })

  it('lists them all, narrowed and ordered by any of its columns without asking again', async () => {
    const getTree = vi.fn(() => Effect.succeed({ roots: [UNITS.root], nodes: units() }))
    await at('/?tab=list', { org: { getTree } })
    const rows = () =>
      [...document.querySelectorAll('tbody [data-row] a')].map((one) => one.textContent)
    // the order it is read in: a unit, and what is under it by number and not by letter
    await expect
      .poll(rows)
      .toEqual([
        '示例大学',
        '教务处',
        '软件学院',
        '2023级',
        '2023级1班',
        '2023级2班',
        '2023级10班',
        '外语学院',
      ])
    const reads = getTree.mock.calls.length
    await page.getByRole('searchbox', { name: '单位名称' }).fill('班')
    await expect.poll(rows).toEqual(['2023级1班', '2023级2班', '2023级10班'])
    await page.getByRole('table').getByRole('button', { name: '单位', exact: true }).click()
    await page.getByRole('button', { name: '降序' }).click()
    await expect.poll(rows).toEqual(['2023级10班', '2023级2班', '2023级1班'])
    expect(getTree.mock.calls.length).toBe(reads)
  })

  it('moves what is taken in the list all at once, and says first what that changes', async () => {
    const move = write({ nodes: [] })
    const preview = write({
      effects: [
        {
          kind: 'grants',
          label: '角色授权',
          lines: [{ said: '不再适用', names: ['软件学院的综测负责人'] }],
        },
      ],
    })
    const other = '22222222-2222-4222-8222-222222222210'
    await at('/?tab=list', {
      org: {
        setNodePlacements: move,
        previewMove: preview,
        getTree: {
          roots: [UNITS.root],
          nodes: [
            ...units(),
            { ...units()[3]!, id: other, name: '2024级', parentId: UNITS.letters },
          ],
        },
      },
    })
    await page.getByRole('checkbox', { name: '选择2023级1班' }).click()
    await page.getByRole('checkbox', { name: '选择2023级2班' }).click()
    await expect.element(page.getByRole('status')).toMatchTextContent('已选 2 个单位')
    await button('移动').click()
    const tree = dialog().getByRole('tree')
    // the one they stand under, a kind that takes no class and their own kind are barred
    await expect
      .element(tree.getByRole('treeitem', { name: '2023级，年级' }))
      .toHaveAttribute('aria-disabled', 'true')
    await expect
      .element(tree.getByRole('treeitem', { name: '外语学院，学院' }))
      .toHaveAttribute('aria-disabled', 'true')
    await expect.element(dialog().getByRole('button', { name: '移动' })).toBeDisabled()
    await tree.getByRole('treeitem', { name: '2024级，年级' }).click()
    await expect
      .element(dialog().getByTestId('move-effects'))
      .toMatchTextContent('软件学院的综测负责人')
    await dialog().getByRole('button', { name: '移动' }).click()
    const wanted = { payload: { nodeIds: [UNITS.one, UNITS.two], parentId: other } }
    expect(await asked(move)).toEqual(wanted)
    expect(preview.mock.calls.at(-1)?.[0]).toEqual(wanted)
  })

  it('says what is known of it while the units are on their way, and moves none of that when they come', async () => {
    const tree = later({ roots: [UNITS.root], nodes: units() })
    await at('/', { org: { getTree: tree.read } })
    await expect.element(page.getByRole('status', { name: '加载中' })).toBeInTheDocument()
    const title = page.getByRole('heading', { level: 2, name: '全部单位' })
    const chart = page.getByRole('tab', { name: '结构图' })
    const before = standing(title, chart)
    tree.come()
    await expect.element(page.getByRole('group', { name: '组织结构图' })).toBeVisible()
    expect(standing(title, chart)).toEqual(before)
  })

  it('says that it cannot be read now, with a way to ask again', async () => {
    let fail = true
    await at('/', {
      org: {
        getTree: () =>
          fail
            ? Effect.fail(apiError('INTERNAL'))
            : Effect.succeed({ roots: [UNITS.root], nodes: units() }),
      },
    })
    await expect.element(button('重试')).toBeVisible()
    fail = false
    await button('重试').click()
    await expect.element(page.getByRole('group', { name: '组织结构图' })).toBeVisible()
  })
})

describe('one unit', () => {
  beforeEach(() => page.viewport(1440, 900))

  it('lists the units right under it and nobody in it, and leads to its people', async () => {
    await at(`/?node=${UNITS.grade}`)
    const table = page.getByRole('table', { name: '下级单位' })
    await expect.element(table).toBeVisible()
    const names = [...table.element().querySelectorAll('tbody a')].map((one) => one.textContent)
    expect(names).toEqual(['2023级1班', '2023级2班', '2023级10班'])
    await expect
      .element(page.getByTestId('unit-facts'))
      .toMatchTextContent('60 人，其中本单位 2 人')
    await expect
      .element(page.getByRole('link', { name: '查看人员' }))
      .toHaveAttribute('href', `/people?unit=${UNITS.grade}`)
  })

  it('says of a unit that can hold no others only that, and leads to its people', async () => {
    await at(`/?node=${UNITS.one}`)
    await expect.element(page.getByText('班级下不设置下级单位')).toBeVisible()
    expect(page.getByRole('link', { name: '查看人员' }).elements()).toHaveLength(1)
    expect(button('新建下级单位').elements()).toHaveLength(0)
  })

  it('offers nothing to a reader who may change nothing, and no figures to one who may read nobody', async () => {
    await at(`/?node=${UNITS.grade}`, {
      people: null,
      org: {
        getTree: {
          roots: [UNITS.root],
          nodes: units({ manageable: false, subtreeManageable: false }),
        },
      },
    })
    await expect.element(page.getByRole('table', { name: '下级单位' })).toBeVisible()
    expect(button(/新建|更多操作|调整/).elements()).toHaveLength(0)
    expect(page.getByRole('checkbox').elements()).toHaveLength(0)
    expect(page.getByRole('link', { name: '查看人员' }).elements()).toHaveLength(0)
    expect(page.getByText('人员', { exact: true }).elements()).toHaveLength(0)
    // and there is no bin to be read either
    expect(button(/回收站/).elements()).toHaveLength(0)
  })

  it('makes as many units as are written down, a run of numbers in one line', async () => {
    const make = write({ nodes: units().slice(4, 7) })
    await at(`/?node=${UNITS.grade}`, { org: { createNodes: make } })
    await button('新建下级单位').click()
    const names = page.getByRole('textbox', { name: '单位名称' })
    await names.fill('2023级{1-3}班')
    // two of them are there already
    await expect
      .element(page.getByText(/以下名称重复或已被使用/))
      .toMatchTextContent('2023级1班、2023级2班')
    await expect.element(button('新建 3 个')).toBeDisabled()
    await names.fill('2023级{03-05}班\n\n  实验班 ')
    await expect.element(page.getByText(/将新建 4 个单位/)).toBeVisible()
    await button('新建 4 个').click()
    expect(await asked(make)).toEqual({
      payload: {
        parentId: UNITS.grade,
        orgTypeId: TYPES.klass,
        names: ['2023级03班', '2023级04班', '2023级05班', '实验班'],
      },
    })
  })

  it('puts a unit in another place among the others, and back by name', async () => {
    const order = write()
    await at(`/?node=${UNITS.grade}`, { org: { orderChildren: order } })
    const grip = button('调整「2023级10班」的顺序')
    await expect.element(grip).toBeVisible()
    ;(grip.element() as HTMLElement).focus()
    await userEvent.keyboard('{ArrowUp}')
    expect(await asked(order)).toEqual({
      params: { nodeId: UNITS.grade },
      payload: { childIds: [UNITS.one, UNITS.ten, UNITS.two] },
    })
  })

  it('offers the way back to the order of the names only where there is another', async () => {
    const order = write()
    await at(`/?node=${UNITS.grade}`, {
      org: {
        orderChildren: order,
        getTree: {
          roots: [UNITS.root],
          nodes: units().map((one) => (one.id === UNITS.ten ? { ...one, sortOrder: 1 } : one)),
        },
      },
    })
    await act('2023级', '按名称排列下级单位')
    expect(await asked(order)).toMatchObject({ payload: { childIds: null } })
  })

  it('copies it for another year, without the ones that are left out', async () => {
    const copy = write({ nodes: [] })
    await at(`/?node=${UNITS.grade}`, { org: { copyNodes: copy } })
    await act('2023级', '复制结构')
    const work = page.getByTestId('units-copy')
    // the year it is after is the next one
    await expect.element(work.getByRole('textbox', { name: '替换为' })).toHaveValue('2024')
    await expect.element(work.getByRole('checkbox', { name: '2024级10班' })).toBeChecked()
    await work.getByRole('checkbox', { name: '2024级10班' }).click()
    await expect
      .element(work.getByTestId('work-says'))
      .toMatchTextContent('将在软件学院下新建 3 个单位')
    // a name that is there already stands in the way until it is mended
    await work.getByRole('textbox', { name: '替换为' }).fill('2023')
    await expect.element(work.getByTestId('work-says')).toMatchTextContent('有 1 个名称重复')
    await expect.element(work.getByRole('button', { name: '新建' })).toBeDisabled()
    await work.getByRole('textbox', { name: '替换为' }).fill('2024')
    await work.getByRole('button', { name: '新建' }).click()
    expect(await asked(copy)).toEqual({
      payload: {
        parentId: UNITS.software,
        units: [
          { sourceId: UNITS.grade, name: '2024级' },
          { sourceId: UNITS.one, name: '2024级1班' },
          { sourceId: UNITS.two, name: '2024级2班' },
        ],
      },
    })
  })

  it('lets a unit be of another kind only where that fits what is over and under it', async () => {
    const retype = write({ nodes: [] })
    await at(`/?node=${UNITS.letters}`, { org: { setNodeTypes: retype } })
    await act('外语学院', '更改组织类型')
    const kind = (name: string) => dialog().getByRole('radio', { name, exact: true })
    await expect.element(kind('学院')).toBeChecked()
    await expect.element(kind('年级')).toBeDisabled()
    await kind('部门').click()
    await dialog().getByRole('button', { name: '保存' }).click()
    expect(await asked(retype)).toEqual({
      payload: { nodeIds: [UNITS.letters], orgTypeId: TYPES.office },
    })
  })

  it('says under the name that a unit beside it already has it', async () => {
    const rename = vi.fn(() => Effect.fail({ ...apiError('ORG_NODE_CONFLICT'), names: [] }))
    await at(`/?node=${UNITS.letters}`, { org: { renameNode: rename } })
    await act('外语学院', '重命名')
    await dialog().getByRole('textbox', { name: '单位名称' }).fill('软件学院')
    await dialog().getByRole('button', { name: '保存' }).click()
    await expect.element(dialog().getByText(/同一上级单位下已有同名单位/)).toBeVisible()
    // it goes with the name it was said of
    await dialog().getByRole('textbox', { name: '单位名称' }).fill('外国语学院')
    expect(
      dialog()
        .getByText(/同一上级单位下已有同名单位/)
        .elements(),
    ).toHaveLength(0)
  })
})

describe('taking units away', () => {
  beforeEach(() => page.viewport(1440, 900))

  it('says what stands in the way with the way there, and asks again', async () => {
    let people = 30
    const check = vi.fn(({ payload }: { payload: { nodeIds: readonly string[] } }) =>
      Effect.succeed({
        units: payload.nodeIds.map((id) => ({
          id,
          name: '2023级1班',
          isRoot: false,
          children: 0,
          usage: [
            {
              kind: 'people',
              label: '归属于该单位的用户',
              count: people,
              clearable: true,
              examples: ['邓瑶可'],
              target: { pageId: 'auth/users', params: {}, search: { unit: id } },
            },
            // it only remembers the unit, and keeps nothing in place
            {
              kind: 'history',
              label: '已撤销的角色授权记录',
              count: 4,
              clearable: false,
              examples: [],
              target: null,
            },
          ].filter((one) => one.count > 0),
        })),
      }),
    )
    const remove = write()
    await at(`/?node=${UNITS.one}`, { org: { checkDeletion: check, deleteNodes: remove } })
    await act('2023级1班', '删除')
    const held = page.getByTestId('units-held')
    await expect.element(held).toMatchTextContent('归属于该单位的用户：30')
    expect(held.element().textContent).not.toContain('已撤销')
    await expect
      .element(held.getByRole('link', { name: '查看' }))
      .toHaveAttribute('href', `/people?unit=${UNITS.one}`)
    people = 0
    await button('重新检查').click()
    const question = page.getByRole('alertdialog')
    await expect.element(question).toMatchTextContent('删除「2023级1班」？')
    await question.getByRole('button', { name: '删除' }).click()
    expect(await asked(remove)).toEqual({ payload: { nodeIds: [UNITS.one] } })
    // the page of what is gone gives way to the one it stood under
    await expect.poll(addressNow).toContain(`node=${UNITS.grade}`)
  })

  it('takes everything under a unit along once that is asked for', async () => {
    const remove = write()
    await at(`/?node=${UNITS.grade}`, { org: { deleteNodes: remove } })
    await act('2023级', '删除')
    await expect.element(page.getByTestId('units-held')).toMatchTextContent('3 个下级单位')
    await button('一并删除').click()
    const question = page.getByRole('alertdialog')
    await expect.element(question).toMatchTextContent('删除 4 个单位？')
    await question.getByRole('button', { name: '删除' }).click()
    const { payload } = (await asked(remove)) as unknown as { payload: { nodeIds: string[] } }
    expect(payload.nodeIds.toSorted()).toEqual(
      [UNITS.grade, UNITS.one, UNITS.two, UNITS.ten].toSorted(),
    )
  })

  it('keeps them in the bin, and puts one back once the one over it is there', async () => {
    const restore = write()
    const gone = (id: string, name: string, over: Record<string, unknown> = {}) => ({
      id,
      name,
      orgTypeId: TYPES.klass,
      above: ['示例大学', '软件学院', '2022级'],
      parentDeleted: false,
      deletedAt: '2026-12-24T01:42:00.000Z',
      ...over,
    })
    await at('/?view=bin', {
      org: {
        restoreNode: restore,
        listDeletedNodes: {
          items: [
            gone('33333333-3333-4333-8333-333333333301', '2022级', {
              orgTypeId: TYPES.grade,
              above: ['示例大学', '软件学院'],
            }),
            gone('33333333-3333-4333-8333-333333333302', '2022级1班', { parentDeleted: true }),
          ],
          total: 2,
          page: 1,
          pageSize: 50,
        },
      },
    })
    const bin = page.getByRole('table', { name: '回收站' })
    await expect.element(bin).toMatchTextContent('请先恢复上级单位')
    expect(button(/^恢复「/).elements()).toHaveLength(1)
    await button('恢复「2022级」').click()
    expect(await asked(restore)).toEqual({
      params: { nodeId: '33333333-3333-4333-8333-333333333301' },
      payload: { status: 'active' },
    })
  })
})

describe('the organization in the hand', () => {
  beforeEach(() => page.viewport(390, 844))

  const line = (name: string) => button(new RegExp(`^${name}`))
  const contents = () => page.getByTestId('structure-contents')

  it('begins with the units under the topmost, and goes down to one and back up', async () => {
    await at('/')
    // the drawing is for a wide window
    expect(page.getByRole('group', { name: '组织结构图' }).elements()).toHaveLength(0)
    await expect.element(line('全部单位')).toMatchTextContent('全部单位8 个')
    await expect.element(line('回收站')).toMatchTextContent('回收站0 个')
    await expect.element(line('示例大学')).toMatchTextContent('2 个学院、1 个部门60')
    const college = contents().getByRole('region', { name: '软件学院' })
    await college.getByRole('button', { name: /^2023级/ }).click()
    await expect.poll(addressNow).toContain(`node=${UNITS.grade}`)
    await expect.element(page.getByRole('heading', { level: 1, name: '2023级' })).toBeVisible()
    await line('2023级1班').click()
    await expect.poll(addressNow).toContain(`node=${UNITS.one}`)
    // to the unit it is listed under, and from there to where it began
    await page.getByRole('link', { name: '返回2023级' }).click()
    await expect.poll(addressNow).toContain(`node=${UNITS.grade}`)
    await expect.element(line('2023级1班')).toMatchTextContent('30 人')
    await page.getByRole('link', { name: '返回组织结构' }).click()
    await expect.element(contents()).toBeVisible()
    expect(addressNow()).toBe('/')
  })

  it('finds a unit by its name, wherever it stands', async () => {
    await at('/')
    await page.getByRole('searchbox', { name: '单位名称' }).fill('1')
    const found = contents().getByRole('region', { name: '单位' })
    await expect.element(found.getByRole('button', { name: /^2023级1班/ })).toBeVisible()
    await expect.element(found.getByRole('button', { name: /^2023级10班/ })).toBeVisible()
    expect(found.getByRole('button').elements()).toHaveLength(2)
    // where each of them belongs
    await expect.element(line('2023级1班')).toMatchTextContent('软件学院 / 2023级')
  })

  it('opens the list of them all and what was deleted, each with a way back', async () => {
    await at('/')
    await line('全部单位').click()
    await expect.poll(addressNow).toBe('/?view=all')
    await expect.element(page.getByRole('heading', { level: 1, name: '全部单位' })).toBeVisible()
    await expect.element(line('2023级1班')).toBeVisible()
    await page.getByRole('link', { name: '返回组织结构' }).click()
    await line('回收站').click()
    await expect.poll(addressNow).toBe('/?view=bin')
    await expect.element(page.getByRole('heading', { level: 1, name: '回收站' })).toBeVisible()
  })
})
