import { afterEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import {
  CLASS_1,
  CLASS_2,
  CLASS_3,
  DAY,
  given,
  LEAD,
  NETWORK,
  person,
  R_CLASS,
  R_INSPECTOR,
  roundOf,
  staffScreen,
  taken,
} from './support/staff-scene.tsx'
import { managedBatch } from './support/claims-pages.tsx'

// The page of a round's staff: who may do what and where it comes from, what
// the organization changed, whom the round brought in, who reviews where, and
// what is done about any of it.

const REVIEW = 'assessment.review.process'
const row = (id: string) => page.getByData('row', id)
const mark = (id: string, code = REVIEW) => row(id).getByData('mark-of', code)
const tab = (name: RegExp) => page.getByRole('tab', { name })
const part = (key: string) => page.getByData('part', key)
const drawer = page.getByTestId('staff-drawer')
const dialog = page.getByRole('dialog')

afterEach(async () => {
  await page.viewport(1280, 800)
})

describe('everybody who works on a round', () => {
  it('says what each may do, in a line, and how all of them stand', async () => {
    await staffScreen(roundOf())
    await expect
      .element(row(person(3)))
      .toMatchTextContent(/王诗昊.*2023001.*班级审核员.*软件 1 班/)
    // given by the organization, given here alone, offered, and turned off
    await expect.element(mark(person(3))).toHaveAttribute('data-shows', 'held')
    await expect.element(mark(person(6))).toHaveAttribute('data-shows', 'temporary')
    await expect.element(mark(person(7))).toHaveAttribute('data-shows', 'offered')
    await expect.element(mark(person(2))).toHaveAttribute('data-shows', 'off')
    // somebody who lost all of it works here no more
    expect(row(person(8)).elements()).toHaveLength(0)
    await expect.element(part('offered')).toMatchTextContent(/待接受\s*1/)
    await expect.element(part('off')).toMatchTextContent(/停用\s*1/)
    // whoever reads is no one to be ticked
    await expect.element(row(LEAD)).toMatchTextContent(/本人/)
    expect(row(LEAD).getByRole('checkbox').elements()).toHaveLength(0)
  })

  it('narrows to a way of standing, a role, a capability, and back', async () => {
    await staffScreen(roundOf())
    await part('off').click()
    await expect.element(row(person(3))).not.toBeInTheDocument()
    await expect.element(row(person(2))).toBeVisible()
    await expect.element(page.getByTestId('narrowed')).toMatchTextContent(/符合条件\s*1\s*人/)
    await page.getByRole('button', { name: '清除筛选', exact: true }).click()
    await expect.element(row(person(3))).toBeVisible()

    await page.getByTestId('column-key').filter({ hasText: '角色与单位' }).click()
    await page.getByRole('checkbox', { name: /专业审核员/ }).click()
    await expect.element(row(person(4))).not.toBeInTheDocument()
    await expect.element(row(person(6))).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await page.getByRole('button', { name: '清除筛选', exact: true }).click()

    await page.getByData('code', 'assessment.entry.record').click()
    await expect.element(row(person(3))).not.toBeInTheDocument()
    await expect.element(row(person(2))).toBeVisible()
  })

  it('takes a list of numbers, and says how many of them nobody has', async () => {
    await staffScreen(roundOf(), { at: '?no=2023001,9999999' })
    await expect.element(row(person(3))).toBeVisible()
    expect(row(person(4)).elements()).toHaveLength(0)
    await expect.element(page.getByText('1 个未找到')).toBeVisible()
  })

  it('tells whoever is at a unit from whoever is above it', async () => {
    await staffScreen(roundOf())
    await page.getByRole('button', { name: /^软件 1 班/ }).click()
    await expect.element(page.getByText('本单位', { exact: false }).first()).toBeVisible()
    await expect.element(page.getByData('part', '上级单位')).toBeVisible()
    await expect.element(row(person(4))).toBeVisible()
    await expect.element(row(person(2))).toBeVisible()
    expect(row(person(5)).elements()).toHaveLength(0)
  })

  it('says where a mark comes from, and takes an offer from there', async () => {
    const world = roundOf()
    await staffScreen(world)
    await mark(person(6)).click()
    const window = page.getByRole('dialog', { name: /陈奕/ })
    await expect.element(window).toMatchTextContent(/临时授权.*专业审核员.*网络工程.*到期/)
    await userEvent.keyboard('{Escape}')

    await mark(person(7)).click()
    await page
      .getByRole('dialog', { name: /袁琪/ })
      .getByRole('button', { name: '接受', exact: true })
      .click()
    await expect.element(mark(person(7))).toHaveAttribute('data-shows', 'held')
    expect(world.sources.some(({ userId }) => userId === person(7))).toBe(true)
  })
})

describe('turning something off', () => {
  it('says which step nobody would be left for, and turns it on again at a press', async () => {
    const world = roundOf()
    await staffScreen(world)
    await row(person(5)).getByRole('checkbox').click()
    await page.getByRole('button', { name: '停用权限', exact: true }).click()
    await expect.element(dialog).toMatchTextContent(/冯晨/)
    await expect
      .element(page.getByTestId('lack'))
      .toMatchTextContent(/软件 2 班的班级审核将没有审核人/)
    await dialog.getByRole('textbox').fill('核实期间暂停')
    await dialog.getByRole('button', { name: '停用', exact: true }).click()
    await expect.element(mark(person(5))).toHaveAttribute('data-shows', 'off')
    expect(world.denials.at(-1)).toMatchObject({ userId: person(5), reason: '核实期间暂停' })

    await mark(person(5)).click()
    await expect
      .element(page.getByRole('dialog', { name: /冯晨/ }))
      .toMatchTextContent(/核实期间暂停/)
    await page.getByRole('button', { name: '恢复', exact: true }).click()
    await expect.element(mark(person(5))).toHaveAttribute('data-shows', 'held')
  })

  it('leads to somebody else for that step first', async () => {
    await staffScreen(roundOf())
    await mark(person(5)).click()
    await page.getByRole('button', { name: '停用', exact: true }).click()
    await page.getByRole('button', { name: '先任命其他审核人' }).click()
    const grant = page.getByTestId('grant-dialog')
    await expect.element(grant).toMatchTextContent(/任命审核人.*软件 2 班，班级审核/)
    await expect.element(grant.getByTestId('choose-role')).toMatchTextContent('班级审核员')
    await expect.element(grant.getByData('unit', CLASS_2).last()).toBeVisible()
  })
})

describe('what the organization changed', () => {
  it('puts a unit left without anybody first, and what is lost is only read', async () => {
    const world = roundOf()
    await staffScreen(world, { at: '?tab=changes' })
    const rows = page.getByTestId('changes-body').getByData('row')
    await expect.element(rows.nth(0)).toMatchTextContent(/沈一瑶.*撤销授权.*网工 3 班没有审核人/)
    await expect
      .element(rows.nth(1))
      .toMatchTextContent(/袁琪.*新增授权.*审核人将由 1 名增加为 2 名/)
    // nothing can be accepted of what has happened
    expect(rows.nth(0).getByRole('button', { name: '接受', exact: true }).elements()).toHaveLength(
      0,
    )
    await rows.nth(0).getByRole('button', { name: '已读', exact: true }).click()
    await expect.element(page.getByText('已读 1 项')).toBeVisible()
    await expect.element(tab(/组织变更/)).toMatchTextContent(/组织变更\s*1/)
  })

  it('does not take an offer, with a reason, and lets it be taken after all', async () => {
    const world = roundOf()
    await staffScreen(world, { at: '?tab=changes' })
    await page.getByRole('button', { name: '不接受', exact: true }).click()
    await expect.element(dialog).toMatchTextContent(/袁琪.*班级审核员，软件 2 班/)
    await dialog.getByRole('textbox').fill('已有审核人')
    await dialog.getByRole('button', { name: '不接受', exact: true }).click()
    await expect.element(part('refused')).toMatchTextContent(/不接受\s*1/)
    await part('refused').click()
    await expect.element(page.getByTestId('changes-body')).toMatchTextContent(/已有审核人/)
    await page.getByRole('button', { name: '接受', exact: true }).click()
    await expect.element(page.getByText('已接受 1 项变更')).toBeVisible()
    expect(world.sources.some(({ userId }) => userId === person(7))).toBe(true)
  })

  it('answers many at once, and says what that comes to', async () => {
    const world = roundOf()
    world.live.push(given(person(9), R_INSPECTOR, NETWORK), given(person(9), R_CLASS, CLASS_1))
    await staffScreen(world, { at: '?tab=changes&kind=granted' })
    await page.getByRole('checkbox', { name: '选择本页全部' }).click()
    await page.getByRole('button', { name: /^接受\s*3/ }).click()
    await expect.element(dialog).toMatchTextContent(/3 项变更/)
    await expect.element(dialog).toMatchTextContent(/个单位将增加审核人/)
    await dialog.getByRole('button', { name: '接受 3 项' }).click()
    await expect.element(page.getByText('没有符合条件的变更')).toBeVisible()
  })
})

describe('whom the round brought in', () => {
  it('lies along the stages, and is kept on or let go', async () => {
    const world = roundOf()
    await staffScreen(world, { at: '?tab=temporary' })
    const body = page.getByTestId('temporary-body')
    await expect.element(body).toMatchTextContent(/陈奕.*专业审核员.*网络工程.*到期.*剩余/)
    await expect.element(body).toMatchTextContent(/到期后网络工程没有审核人/)
    await expect.element(body.getByTestId('stage-bar')).toBeInTheDocument()

    await body.getByRole('button', { name: '调整', exact: true }).click()
    await dialog.getByRole('radio', { name: '至批次结束' }).click({ force: true })
    await dialog.getByRole('button', { name: '调整', exact: true }).click()
    await expect.element(body).toMatchTextContent(/至批次结束/)

    await body.getByRole('button', { name: '撤销', exact: true }).click()
    await expect.element(page.getByTestId('lack')).toMatchTextContent(/网络工程/)
    await dialog.getByRole('button', { name: '撤销授权', exact: true }).click()
    await expect.element(page.getByText('暂无临时授权')).toBeVisible()
  })
})

describe('who reviews where', () => {
  it('begins with the steps nobody is there for, and says so over the other lists', async () => {
    await staffScreen(roundOf())
    // in a word on the line of the tabs, and all of it a press away
    await page.getByRole('button', { name: '6 条申报无法审核' }).click()
    await expect
      .element(page.getByTestId('folio-notice-told'))
      .toMatchTextContent(/1 项审核分工缺少审核人，6 条申报无法继续审核/)
    await page.getByRole('button', { name: '查看', exact: true }).click()
    await expect
      .element(page.getByTestId('duties-body'))
      .toMatchTextContent(/网工 3 班.*缺少审核人.*任命/)
    await part('vacant').click()
    const rows = page.getByTestId('duties-body').getByData('row')
    await expect.element(rows.nth(0)).toMatchTextContent(/网工 3 班/)
    // then the one that soon has nobody, then those with one alone
    await expect.element(rows.nth(1)).toMatchTextContent(/网络工程.*陈奕.*后没有审核人/)
    await expect.element(rows.nth(2)).toMatchTextContent(/仅 1 人/)
  })

  it('opens a step with who does it, and leads to one of them and back', async () => {
    await staffScreen(roundOf(), { at: '?tab=duties' })
    await page
      .getByRole('button', { name: /^软件 1 班/ })
      .last()
      .click()
    await expect.element(drawer).toMatchTextContent(/软件 1 班.*班级审核.*待审核.*14 条/)
    await drawer.getByRole('button', { name: /王诗昊/ }).click()
    await expect.element(drawer.getByTestId('person-grants')).toBeVisible()
    await drawer.getByTestId('sheet-up').click()
    await expect.element(drawer.getByTestId('duty-reviewers')).toBeVisible()
  })
})

describe('one person in full', () => {
  it('says everything they hold and where from, and turns one of it off', async () => {
    const world = roundOf()
    await staffScreen(world)
    await row(person(3)).getByTestId('open-person').click()
    await expect.element(drawer).toMatchTextContent(/王诗昊/)
    await expect.element(drawer).toMatchTextContent(/已审核.*21 条/)
    const grants = drawer.getByTestId('person-grants')
    await expect.element(grants).toMatchTextContent(/班级审核员.*专业审核员|专业审核员.*班级审核员/)
    await expect
      .element(drawer.getByTestId('person-work'))
      .toMatchTextContent(/软件 1 班.*14 条.*另有 1 名审核人/)
    await grants.getByRole('switch', { name: '审核申报' }).click({ force: true })
    await dialog.last().getByRole('button', { name: '停用', exact: true }).click()
    await expect.element(grants.getByData('code', REVIEW)).toHaveAttribute('data-outcome', 'off')
    await drawer.getByRole('button', { name: '恢复', exact: true }).click()
    await expect.element(grants.getByData('code', REVIEW)).toHaveAttribute('data-outcome', 'on')
  })

  it('begins with what waits to be answered about them', async () => {
    await staffScreen(roundOf(), { at: `?person=${person(7)}` })
    await expect.element(drawer).toMatchTextContent(/待处理变更 1 项/)
    await expect.element(drawer.getByTestId('note-card')).toMatchTextContent(/新增授权.*审核申报/)
    await drawer.getByRole('button', { name: '接受', exact: true }).click()
    await expect.element(drawer.getByTestId('note-card')).not.toBeInTheDocument()
  })

  it('leaves whoever reads to somebody else', async () => {
    await staffScreen(roundOf(), { at: `?person=${LEAD}` })
    await expect.element(drawer).toMatchTextContent(/不能更改本人的权限/)
    for (const one of drawer.getByRole('switch').elements()) expect(one).toBeDisabled()
    expect(drawer.getByRole('button', { name: '停用权限' }).elements()).toHaveLength(0)
  })

  it('walks along the list from one to the next', async () => {
    await staffScreen(roundOf(), { at: `?person=${person(3)}` })
    await expect.element(drawer).toMatchTextContent(/\d \/ 7/)
    await drawer.getByRole('button', { name: '下一人' }).click()
    await expect.element(drawer).not.toMatchTextContent(/^.*王诗昊.*2023001.*待审核/)
  })
})

describe('the record of what was done', () => {
  it('lists the acts, and one of them with everybody in it', async () => {
    await staffScreen(roundOf(), { at: '?tab=acts' })
    await page.getByData('act', 'taken-on').click()
    await expect.element(drawer).toMatchTextContent(/接受组织授权.*5 人/)
    await expect.element(drawer.getByData('person', person(4))).toMatchTextContent(/张成辰/)
    await drawer.getByRole('button', { name: '在人员中查看' }).click()
    await expect.element(page.getByTestId('chosen-numbers')).toMatchTextContent(/5 个学工号/)
  })
})

describe('a round that is over', () => {
  it('only turns off and takes back', async () => {
    await staffScreen(roundOf(), { batch: managedBatch({ status: 'archived' }) })
    await expect.element(page.getByText('批次已结束，只能停用权限或撤销授权')).toBeVisible()
    for (const name of ['临时授权', '导入'])
      expect(page.getByRole('button', { name, exact: true }).elements()).toHaveLength(0)
    await mark(person(2)).click()
    await expect
      .element(page.getByRole('dialog', { name: /张若晓/ }))
      .toMatchTextContent(/休假一周/)
    expect(page.getByRole('button', { name: '恢复', exact: true }).elements()).toHaveLength(0)
    await userEvent.keyboard('{Escape}')
    await tab(/组织变更/).click()
    expect(page.getByRole('button', { name: '接受', exact: true }).elements()).toHaveLength(0)
  })
})

describe('in the hand', () => {
  it('lists the people first, and what narrows them comes from below', async () => {
    await page.viewport(390, 844)
    await staffScreen(roundOf())
    await expect
      .element(page.getByTestId('people-list').getByData('row', person(6)))
      .toMatchTextContent(/陈奕.*专业审核员.*临时授权/)
    await page.getByRole('button', { name: '筛选', exact: true }).click()
    await page.getByRole('checkbox', { name: /行政认定/ }).click()
    await page.getByRole('button', { name: '查看 2 人' }).click()
    await expect.element(page.getByData('row', person(6))).not.toBeInTheDocument()

    await page.getByTestId('choose-unit').click()
    await page.getByRole('button', { name: '授权记录', exact: true }).click()
    await expect.element(page.getByTestId('acts-list')).toBeVisible()
  })

  it('opens somebody from below, what they may do and what they did taking turns', async () => {
    await page.viewport(390, 844)
    await staffScreen(roundOf())
    await page.getByTestId('people-list').getByData('row', person(3)).click()
    // told what of theirs there is, and not only while that is being read
    await expect.element(drawer).toMatchTextContent(/班级审核员/)
    const may = drawer.getByRole('tab', { name: '权限' })
    const did = drawer.getByRole('tab', { name: /^审核工作/ })
    await expect.element(may).toHaveAttribute('aria-selected', 'true')
    await did.click()
    await expect.element(did).toHaveAttribute('aria-selected', 'true')
    await expect.element(drawer.getByRole('complementary', { name: '审核工作' })).toBeVisible()
  })

  it('opens somebody with nothing beside what they may do as one page', async () => {
    await page.viewport(390, 844)
    await staffScreen(roundOf(), { at: '?tab=changes' })
    await page.getByRole('button', { name: /沈一瑶/ }).click()
    await expect.element(drawer).toMatchTextContent(/待处理变更 1 项/)
    await expect.poll(() => drawer.getByRole('tab').elements().length).toBe(0)
  })
})

describe('a list that is longer than a page', () => {
  it('is taken whole, less whoever is let go of', async () => {
    const world = roundOf()
    // two pages of people, each of them already accepted
    for (let n = 0; n < 60; n += 1) {
      const one = given(person(4), R_CLASS, n % 2 === 0 ? CLASS_1 : CLASS_3, {
        granted: { at: Date.now() - (n + 1) * DAY, by: LEAD },
      })
      world.live.push(one)
      if (n < 5) world.sources.push(taken(one))
    }
    await staffScreen(world, { at: '?tab=changes' })
    await expect.element(page.getByText(/共 5\d 项/)).toBeVisible()
    await page.getByRole('checkbox', { name: '选择本页全部' }).click()
    await page.getByRole('button', { name: /^选择全部 5\d 项/ }).click()
    await expect.element(page.getByRole('status').filter({ hasText: /已选 5\d 项/ })).toBeVisible()
    await page.getByRole('checkbox', { name: /^选择沈一瑶/ }).click()
    await expect.element(page.getByRole('status').filter({ hasText: /已选 5\d 项/ })).toBeVisible()
  })
})
