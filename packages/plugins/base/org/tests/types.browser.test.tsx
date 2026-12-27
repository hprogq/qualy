import TypesPage from '../src/client/TypesPage.tsx'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { Effect } from 'effect'
import { later, standing } from '@qualy/testkit/browser'
import { addressNow, apiError } from './support/screen.tsx'
import { open, TYPES, UNITS, units, write } from './support/world.tsx'

// The kinds of units and the rules between them: ticks that are turned and
// saved together, the same ones on the page of a kind as in the table of all.

const at = (route: string, options?: Parameters<typeof open>[2]) =>
  open(<TypesPage />, route, options)
const button = (name: string | RegExp) => page.getByRole('button', { name })
const tick = (parent: string, child: string) =>
  page.getByRole('button', { name: `${parent}，${child}`, exact: true })
const dialog = () => page.getByRole('dialog')
const asked = (call: ReturnType<typeof write>) =>
  vi.waitFor(() => {
    expect(call).toHaveBeenCalledOnce()
    return call.mock.calls[0]![0]
  })

describe('what may stand under what', () => {
  beforeEach(() => page.viewport(1440, 900))

  it('turns ticks, and saves what was added and taken away together', async () => {
    const change = write()
    await at('/', { org: { changeRules: change } })
    await expect.element(tick('学院', '部门')).toHaveAttribute('aria-pressed', 'true')
    await tick('学院', '部门').click()
    await tick('年级', '部门').click()
    // turned and turned back is no change
    await tick('学校', '年级').click()
    await tick('学校', '年级').click()
    await expect.element(page.getByRole('status')).toMatchTextContent('2 处修改未保存')
    await expect.element(page.getByText('新增 1 项、取消 1 项')).toBeVisible()
    await button('保存').click()
    expect(await asked(change)).toEqual({
      payload: {
        allow: [{ parentTypeId: TYPES.grade, childTypeId: TYPES.office }],
        forbid: [{ parentTypeId: TYPES.college, childTypeId: TYPES.office }],
      },
    })
    await expect.poll(() => button('保存').elements().length).toBe(0)
  })

  it('stands in its own shape while it is read', async () => {
    const tree = later({ roots: [UNITS.root], nodes: units() })
    await at('/', { org: { getTree: tree.read } })
    await expect.element(page.getByRole('status', { name: '加载中' })).toBeInTheDocument()
    const parts = [
      page.getByRole('heading', { level: 2, name: '全部类型' }),
      page.getByRole('heading', { level: 3, name: '层级关系' }),
    ]
    const before = standing(...parts)
    tree.come()
    await expect.element(tick('学院', '部门')).toBeVisible()
    expect(standing(...parts)).toEqual(before)
  })

  it('offers no pair that would close a circle, by the ticks as they are turned', async () => {
    await at('/')
    await expect.element(tick('部门', '班级')).toBeVisible()
    // a year stands under a college already, and nothing under itself
    expect(tick('年级', '学院').elements()).toHaveLength(0)
    expect(tick('班级', '班级').elements()).toHaveLength(0)
    await expect.element(tick('班级', '部门')).toBeVisible()
    await tick('部门', '班级').click()
    expect(tick('班级', '部门').elements()).toHaveLength(0)
    await button('放弃修改').click()
    await expect.element(tick('班级', '部门')).toBeVisible()
  })

  it('is one stop for the tab key, and the arrows pass over what cannot be', async () => {
    await at('/')
    await expect.element(tick('学校', '学院')).toBeVisible()
    const table = page.getByRole('table', { name: '允许的下级类型' }).element()
    expect(table.querySelectorAll('[data-tick][tabindex="0"]')).toHaveLength(1)
    ;(tick('学院', '年级').element() as HTMLElement).focus()
    await userEvent.keyboard('{ArrowDown}')
    // under a year there is no year: the next one down where there can be is an office
    expect(document.activeElement?.getAttribute('aria-label')).toBe('部门，年级')
  })

  it('takes away nothing that units stand on, and shows which', async () => {
    await at('/')
    await tick('年级', '班级').click()
    const question = page.getByRole('alertdialog')
    await expect.element(question).toMatchTextContent('年级下已有 3 个班级')
    await question.getByRole('button', { name: '查看这些单位' }).click()
    await expect.poll(addressNow).toContain(`type=${TYPES.klass}`)
    await expect
      .element(page.getByRole('table', { name: '该类型的单位' }))
      .toMatchTextContent('2023级1班')
    expect(page.getByRole('status').elements()).toHaveLength(0)
  })

  it('changes nothing for a reader who may not', async () => {
    await at('/', {
      org: { getTree: { roots: [UNITS.root], nodes: units({ manageable: false }) } },
    })
    await expect.element(page.getByRole('table', { name: '允许的下级类型' })).toBeVisible()
    expect(page.getByRole('button', { name: /，/ }).elements()).toHaveLength(0)
    expect(button('新建组织类型').elements()).toHaveLength(0)
    await expect.element(page.getByRole('img', { name: '学院，年级' })).toBeVisible()
  })
})

describe('one kind of unit', () => {
  beforeEach(() => page.viewport(1440, 900))

  it('is made with where it may stand, and opened', async () => {
    const make = write({
      type: {
        id: TYPES.klass,
        name: '实验室',
        sortOrder: 0,
        createdAt: '2026-12-27T00:00:00.000Z',
      },
    })
    await at('/', { org: { createType: make } })
    await button('新建组织类型').click()
    const form = page.getByRole('dialog', { name: '新建组织类型' })
    await form.getByRole('textbox', { name: '类型名称' }).fill(' 实验室 ')
    await form.getByRole('button', { name: '学院' }).click()
    await form.getByRole('button', { name: '新建', exact: true }).click()
    expect(await asked(make)).toEqual({
      payload: { name: '实验室', parentTypeIds: [TYPES.college] },
    })
    await expect.poll(addressNow).toContain(`type=${TYPES.klass}`)
  })

  it('has the same changes on its own page as in the table', async () => {
    await at(`/?type=${TYPES.office}`)
    const above = page.getByRole('group', { name: '允许的上级类型' })
    await expect
      .element(above.getByRole('button', { name: '学院' }))
      .toHaveAttribute('aria-pressed', 'true')
    await above.getByRole('button', { name: '年级' }).click()
    await expect.element(page.getByRole('status')).toMatchTextContent('1 处修改未保存')
    await button(/^全部类型/).click()
    await expect.element(tick('年级', '部门')).toHaveAttribute('aria-pressed', 'true')
    await expect.element(page.getByRole('status')).toMatchTextContent('1 处修改未保存')
  })

  it('says where else it is named, as far as the reader may read that', async () => {
    await at(`/?type=${TYPES.klass}`, {
      org: {
        getTypeUsage: {
          units: { standing: 3, binned: 0 },
          usage: [
            {
              kind: 'roles',
              label: '可授予的角色',
              held: 1,
              blocking: '1 个角色可授予该类型的单位',
              items: [{ id: 'r', name: '班级审核员', holds: true }],
              target: { pageId: 'rbac/roles', params: {}, search: {} },
            },
            {
              kind: 'user-types',
              label: '可归属的用户类型',
              held: 1,
              blocking: '1 种用户类型可归属于该类型的单位',
              items: null,
              target: null,
            },
          ],
        },
      },
    })
    const aside = page.getByRole('complementary', { name: '类型信息' })
    await expect.element(aside).toMatchTextContent('班级审核员')
    await expect
      .element(aside.getByRole('link', { name: '设置' }))
      .toHaveAttribute('href', '/offices')
    expect(aside.element().textContent).not.toContain('可归属的用户类型')
  })

  it('is deleted once nothing names it, its rules with it', async () => {
    let standing = 2
    const remove = write()
    await at(`/?type=${TYPES.office}`, {
      org: {
        deleteType: remove,
        getTypeUsage: () =>
          Effect.succeed({
            units: { standing, binned: standing === 0 ? 0 : 1 },
            usage: [
              {
                kind: 'user-types',
                label: '可归属的用户类型',
                held: standing === 0 ? 0 : 1,
                blocking: '1 种用户类型可归属于该类型的单位',
                items: [],
                target: null,
              },
            ],
          }),
      },
    })
    await button('「部门」的更多操作').click()
    await page.getByRole('menuitem', { name: '删除' }).click()
    const held = page.getByTestId('type-held')
    await expect.element(held).toMatchTextContent('2 个单位使用该类型')
    await expect.element(held).toMatchTextContent('回收站中有 1 个该类型的单位')
    await expect.element(held).toMatchTextContent('1 种用户类型可归属于该类型的单位')
    standing = 0
    await dialog().getByRole('button', { name: '重新检查' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '删除' }).click()
    expect(await asked(remove)).toEqual({ params: { typeId: TYPES.office } })
    await expect.poll(addressNow).not.toContain('type=')
  })

  it('keeps the kind of the root: it stands under nothing and is not deleted', async () => {
    await at(`/?type=${TYPES.school}`)
    await expect.element(page.getByText('根单位使用该类型，没有上级类型')).toBeVisible()
    await button('「学校」的更多操作').click()
    await expect.element(page.getByRole('menuitem', { name: '重命名' })).toBeVisible()
    expect(page.getByRole('menuitem', { name: '删除' }).elements()).toHaveLength(0)
  })

  it('says under the name that another kind has it', async () => {
    const rename = vi.fn(() => Effect.fail(apiError('ORG_TYPE_CONFLICT')))
    await at(`/?type=${TYPES.office}`, { org: { updateType: rename } })
    await button('「部门」的更多操作').click()
    await page.getByRole('menuitem', { name: '重命名' }).click()
    await dialog().getByRole('textbox', { name: '类型名称' }).fill('学院')
    await dialog().getByRole('button', { name: '保存' }).click()
    await expect.element(dialog().getByText(/已有同名的组织类型/)).toBeVisible()
  })
})

describe('the kinds in the hand', () => {
  beforeEach(() => page.viewport(390, 844))

  it('are lines that say what may stand under each, and open', async () => {
    await at('/')
    const lines = page.getByTestId('types-lines')
    await expect.element(lines).toMatchTextContent('允许的下级：年级、部门')
    expect(page.getByRole('table').elements()).toHaveLength(0)
    await lines.getByRole('button', { name: /^年级/ }).click()
    await expect.poll(addressNow).toContain(`type=${TYPES.grade}`)
    await page
      .getByRole('group', { name: '允许的下级类型' })
      .getByRole('button', { name: '部门' })
      .click()
    await expect.element(page.getByRole('status')).toMatchTextContent('1 处修改未保存')
  })
})
