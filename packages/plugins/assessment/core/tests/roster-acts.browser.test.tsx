import { Effect, Stream } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { DEFAULT_VIEWPORT } from './support/claims-pages.tsx'
import {
  changeOf,
  CLASS_2,
  managedBatch,
  movedOf,
  numberOf,
  openRoster,
  participantId,
  peopleOf,
  removedOf,
  type RosterScene,
  SOFTWARE,
} from './support/roster-scene.tsx'
import { addressNow, apiError } from './support/screen.tsx'

// What is done to the roster from its page: taking people off and letting them
// back, following the organization or leaving somebody where the round has
// them, the record of all of it, and a copy taken away as a file.

afterEach(() => page.viewport(DEFAULT_VIEWPORT.width, DEFAULT_VIEWPORT.height))

const said = () => new URL(addressNow(), 'http://here').searchParams
const table = (name: string) => page.getByRole('table', { name })
const people = () => page.getByTestId('claims-table').getByRole('row')

/** the bar at the foot, once some of the list is taken */
const foot = (label: string) => page.getByRole('group', { name: label })

type Payload = { readonly payload: Record<string, unknown> }

const open = async (at = '', scene: RosterScene = {}, width = 1440, height = 900) => {
  await page.viewport(width, height)
  const rendered = await openRoster({ ...scene, at })
  await expect.element(page.getByText('参评名单').first()).toBeVisible()
  return rendered
}

describe('taking people off the roster', () => {
  it('says what it ends and what it leaves, and is about whoever it was confirmed about', async () => {
    const removeParticipants = vi.fn((_: Payload) => Effect.succeed({ removed: 3 }))
    const previewRemoval = vi.fn((_: Payload) =>
      Effect.succeed({ people: 3, stamp: 'as-seen', drafts: 4, held: 1, decided: 2 }),
    )
    await open('', { stubs: { removeParticipants, previewRemoval } })
    await expect.poll(() => people().elements().length).toBe(9)
    for (const n of [1, 2, 3]) await people().nth(n).getByRole('checkbox').click()
    await page.getByRole('button', { name: '移出名单' }).click()
    const dialog = page.getByRole('dialog', { name: '将 3 人移出参评名单' })
    await expect.element(dialog.getByTestId('deed-people')).toMatchTextContent(/孙成.*李心靖.*王航/)
    await expect.element(dialog).toMatchTextContent('尚未审结的 4 条申报终止审核，恢复为草稿。')
    await expect.element(dialog).toMatchTextContent('申诉或复查中的 1 条申报终止审核，维持原结论。')
    await expect.element(dialog).toMatchTextContent('已审结的 2 条申报和得分保留')
    await dialog.getByRole('textbox', { name: '移出原因（可选）' }).fill('  不再参评 ')
    await dialog.getByRole('button', { name: '移出 3 人' }).click()
    await expect.poll(() => removeParticipants.mock.calls.length).toBe(1)
    expect(removeParticipants.mock.calls[0]![0].payload).toEqual({
      whom: { participantIds: [1, 2, 3].map(participantId) },
      stamp: 'as-seen',
      reason: '不再参评',
    })
    await expect.element(dialog).not.toBeInTheDocument()
  })

  it('names everybody a list finds by what finds them, less the ones let go of', async () => {
    const removeParticipants = vi.fn((_: Payload) => Effect.succeed({ removed: 19 }))
    await open(`?unit=${SOFTWARE}`, {
      people: peopleOf(90),
      stubs: {
        removeParticipants,
        previewRemoval: () =>
          Effect.succeed({ people: 59, stamp: 'as-seen', drafts: 0, held: 0, decided: 0 }),
      },
    })
    await expect.poll(() => people().elements().length).toBe(51)
    await page.getByRole('checkbox', { name: '选择本页全部' }).click()
    await page.getByRole('button', { name: '选择全部 60 人' }).click()
    await people().nth(1).getByRole('checkbox').click()
    await page.getByRole('button', { name: '移出名单' }).click()
    const dialog = page.getByRole('dialog', { name: '将 59 人移出参评名单' })
    await expect.element(dialog.getByTestId('deed-people')).toMatchTextContent('另有 54 人')
    await dialog.getByRole('button', { name: '移出 59 人' }).click()
    await expect.poll(() => removeParticipants.mock.calls.length).toBe(1)
    expect(removeParticipants.mock.calls[0]![0].payload).toEqual({
      whom: { matching: { unitId: SOFTWARE }, except: [participantId(1)] },
      stamp: 'as-seen',
    })
  })

  it('is asked about again where the list finds somebody else by then', async () => {
    let asked = 0
    await open('', {
      stubs: {
        previewRemoval: () => {
          asked += 1
          return Effect.succeed({
            people: asked > 2 ? 2 : 1,
            stamp: `seen-${String(asked)}`,
            drafts: 0,
            held: 0,
            decided: 0,
          })
        },
        removeParticipants: () => Effect.fail(apiError('ASSESSMENT_ROSTER_SELECTION_CHANGED')),
      },
    })
    await expect.poll(() => people().elements().length).toBe(9)
    await people().nth(1).getByRole('checkbox').click()
    await page.getByRole('button', { name: '移出名单' }).click()
    const before = asked
    await page.getByRole('dialog').getByRole('button', { name: /^移出/ }).click()
    await expect.element(page.getByText('名单已变化，请核对后重新确认')).toBeVisible()
    await expect.poll(() => asked).toBeGreaterThan(before)
  })
})

describe('the people the organization has elsewhere', () => {
  const moved = [
    movedOf(1),
    movedOf(2, { closedBySync: 1 }),
    movedOf(3, { kind: 'beyond', current: null, canSync: false, closedBySync: null }),
    movedOf(4, {
      kind: 'off',
      current: null,
      canSync: false,
      closedBySync: null,
      unavailable: 'disabled',
    }),
  ]

  it('are listed with where from and where to, each with what may be done about it', async () => {
    await open('?tab=moved', { moved })
    const list = table('组织变更')
    await expect.poll(() => list.getByRole('row').elements().length).toBe(5)
    await expect.element(page.getByRole('tab', { name: /组织变更/ })).toMatchTextContent('4')
    const row = (n: number) => list.getByRole('row').nth(n)
    await expect.element(row(1)).toMatchTextContent(/孙成.*软件 1 班.*软件 2 班/)
    await expect.element(row(2)).toMatchTextContent('同步后不能申报 1 个项目')
    await expect.element(row(3)).toMatchTextContent('管理范围外的单位')
    expect(row(3).getByRole('button', { name: '同步' }).elements()).toHaveLength(0)
    await expect.element(row(4)).toMatchTextContent('账号已停用')
    await expect.element(row(4).getByRole('button', { name: '移出名单' })).toBeVisible()
    // narrowed by what became of them
    await page
      .getByRole('group', { name: '按变化筛选' })
      .getByRole('button', { name: /单位调整/ })
      .click()
    await expect.poll(() => said().get('kind')).toBe('unit')
    await expect.poll(() => list.getByRole('row').elements().length).toBe(3)
  })

  it('are taken over together, only those who can be, by what was shown of each', async () => {
    const reconcileParticipantPlacements = vi.fn((_: Payload) =>
      Effect.succeed({ synced: 2, kept: 0 }),
    )
    await open('?tab=moved', { moved, stubs: { reconcileParticipantPlacements } })
    await page.getByRole('checkbox', { name: '选择本页全部' }).click()
    await page.getByRole('button', { name: '同步 2' }).click()
    const dialog = page.getByRole('dialog', { name: '同步 2 人的组织信息' })
    await expect.element(dialog).toMatchTextContent('其中 1 人同步后不能申报部分项目。')
    await dialog.getByRole('textbox').fill('岗位调整')
    await dialog.getByRole('button', { name: '同步 2 人' }).click()
    await expect.poll(() => reconcileParticipantPlacements.mock.calls.length).toBe(1)
    expect(reconcileParticipantPlacements.mock.calls[0]![0].payload).toEqual({
      decisions: [1, 2].map((n) => ({
        participantId: participantId(n),
        observedFingerprint: `seen-${String(n)}`,
        decision: 'sync',
      })),
      reason: '岗位调整',
    })
  })

  it('may be left as the round has them, also somebody who is nowhere any more', async () => {
    const reconcileParticipantPlacements = vi.fn((_: Payload) =>
      Effect.succeed({ synced: 0, kept: 1 }),
    )
    await open('?tab=moved', { moved, stubs: { reconcileParticipantPlacements } })
    await table('组织变更').getByRole('row').nth(4).getByRole('button', { name: '保留' }).click()
    const dialog = page.getByRole('dialog', { name: '保留本批次信息' })
    await expect.element(dialog).toMatchTextContent('组织信息再次变化时重新提示。')
    await dialog.getByRole('button', { name: '保留' }).click()
    await expect.poll(() => reconcileParticipantPlacements.mock.calls.length).toBe(1)
    expect(reconcileParticipantPlacements.mock.calls[0]![0].payload).toEqual({
      decisions: [
        { participantId: participantId(4), observedFingerprint: 'seen-4', decision: 'keep' },
      ],
    })
  })

  it('are nobody where the round and the organization agree', async () => {
    await open('?tab=moved')
    await expect
      .element(page.getByTestId('desk-empty'))
      .toMatchTextContent('参评名单与组织信息一致')
  })
})

describe('the people taken off', () => {
  it('are told with when, by whom and why, and let back in, those who can be', async () => {
    const readmitParticipants = vi.fn((_: Payload) =>
      Effect.succeed({
        readmitted: 1,
        refused: [{ participantId: participantId(12), why: 'user-not-eligible' }],
      }),
    )
    await open('?tab=removed', {
      removed: [removedOf(11), removedOf(12, { reason: null, claims: 0 })],
      stubs: { readmitParticipants },
    })
    const list = table('已移出')
    await expect.poll(() => list.getByRole('row').elements().length).toBe(3)
    await expect.element(list.getByRole('row').nth(1)).toMatchTextContent(/本次不参评.*蔡昕.*3 条/)
    await expect.element(list.getByRole('row').nth(2)).toMatchTextContent('未填写原因')
    await page.getByRole('checkbox', { name: '选择本页全部' }).click()
    await foot('已选 2 人').getByRole('button', { name: '重新加入' }).click()
    const dialog = page.getByRole('dialog', { name: '将 2 人重新加入参评名单' })
    await dialog.getByRole('button', { name: '加入 2 人' }).click()
    await expect.poll(() => readmitParticipants.mock.calls.length).toBe(1)
    // the ones who could not come back are named, and why
    const left = page.getByRole('dialog', { name: '已加入 1 人，1 人未加入' })
    await expect.element(left.getByTestId('not-done')).toMatchTextContent('参评人12')
    await expect.element(left.getByTestId('not-done')).toMatchTextContent('账号已停用或未分配单位')
  })
})

describe('the record of the roster', () => {
  const changes = [
    changeOf(1, {
      kind: 'excluded',
      reason: '本次不参评',
      many: 8,
      people: [1, 2].map((n) => ({
        participantId: participantId(n),
        name: ['孙成', '李心靖'][n - 1]!,
        businessNo: numberOf(n),
        unitName: '软件 1 班',
        onRoster: n === 2,
      })),
    }),
    changeOf(2, {
      kind: 'placement-synced',
      move: { what: 'unit', from: '软件 1 班', to: '软件 2 班' },
    }),
    changeOf(3, { units: ['软件工程', '网络工程'], many: 72 }),
  ]

  it('has a line for every act, which opens to the people it was about', async () => {
    await open('', { changes })
    await page.getByRole('button', { name: '变更记录' }).click()
    await expect.poll(() => said().get('tab')).toBe('changes')
    const list = page.getByTestId('roster-changes')
    const line = (n: number) => list.getByTestId('roster-change').nth(n)
    await expect.element(line(0)).toMatchTextContent(/移出 8 人.*本次不参评.*孙成、李心靖等 8 人/)
    await expect.element(line(1)).toMatchTextContent('软件 1 班 改为 软件 2 班')
    await expect.element(line(2)).toMatchTextContent('按单位添加，软件工程、网络工程')
    await line(0).getByRole('button').first().click()
    await expect.element(line(0)).toMatchTextContent(numberOf(1))
    await expect.element(line(0)).toMatchTextContent('仅列出前 2 人，共 8 人')
    // whoever is on the roster still can be looked at there
    await line(0).getByRole('button', { name: '在名单中查看' }).click()
    await expect.poll(() => said().get('no')).toBe(numberOf(2))
    expect(said().get('tab')).toBeNull()
  })

  it('goes back as far as somebody asks', async () => {
    const listRosterChanges = vi.fn(({ query }: { query: { cursor?: string } }) =>
      Effect.succeed(
        query.cursor === undefined
          ? { items: [changes[0]!], nextCursor: 'older' }
          : { items: [changes[2]!], nextCursor: null },
      ),
    )
    await open('?tab=changes', { stubs: { listRosterChanges } })
    const list = page.getByTestId('roster-changes')
    await list.getByRole('button', { name: '查看更早的记录' }).click()
    await expect.poll(() => list.getByTestId('roster-change').elements().length).toBe(2)
    expect(list.getByRole('button', { name: '查看更早的记录' }).elements()).toHaveLength(0)
  })
})

describe('a copy of the roster', () => {
  const file = () => Effect.succeed(Stream.make(new Uint8Array([80, 75])))

  it('is of the people chosen, with as much beside each as is ticked', async () => {
    const exportRoster = vi.fn((_: Payload) => file())
    await open('', { stubs: { exportRoster } })
    await expect.poll(() => people().elements().length).toBe(9)
    await people().nth(2).getByRole('checkbox').click()
    await foot('已选 1 人').getByRole('button', { name: '导出' }).click()
    const dialog = page.getByRole('dialog', { name: '导出参评名单' })
    await expect.element(dialog).toMatchTextContent(/^导出参评名单成绩截至/)
    await dialog.getByRole('checkbox', { name: /各项目得分/ }).click()
    await dialog.getByRole('checkbox', { name: /申报和进度/ }).click()
    await dialog.getByRole('radio', { name: '按总分由高到低' }).click({ force: true })
    await dialog.getByRole('button', { name: '导出 1 人' }).click()
    await expect.poll(() => exportRoster.mock.calls.length).toBe(1)
    expect(exportRoster.mock.calls[0]![0].payload).toEqual({
      whom: { participantIds: [participantId(2)] },
      points: true,
      items: true,
      claims: false,
      split: 'one',
      order: 'total',
    })
    await expect.element(dialog).not.toBeInTheDocument()
  })

  it('is of whole units where those are ticked, a branch at once', async () => {
    const exportRoster = vi.fn((_: Payload) => file())
    await open('', { stubs: { exportRoster } })
    await expect.poll(() => people().elements().length).toBe(9)
    await page.getByRole('button', { name: '导出', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '导出参评名单' })
    // everybody until somebody says otherwise
    await expect.element(dialog.getByRole('button', { name: '导出 8 人' })).toBeEnabled()
    await dialog.getByRole('radio', { name: /选择单位/ }).click({ force: true })
    await expect.element(dialog.getByRole('button', { name: '导出', exact: true })).toBeDisabled()
    const units = dialog.getByRole('group', { name: '选择单位' })
    await units.getByRole('checkbox', { name: /软件工程/ }).click()
    await expect.element(dialog.getByRole('button', { name: '导出 6 人' })).toBeEnabled()
    // one class let go of leaves the other by itself
    await units.getByRole('checkbox', { name: /软件 1 班/ }).click()
    await dialog.getByRole('radio', { name: '按单位分文件' }).click({ force: true })
    await dialog.getByRole('button', { name: '导出 3 人' }).click()
    await expect.poll(() => exportRoster.mock.calls.length).toBe(1)
    expect(exportRoster.mock.calls[0]![0].payload).toMatchObject({
      whom: { unitIds: [CLASS_2] },
      split: 'files',
    })
  })

  it('is of what the list finds, and says what is too much for one file', async () => {
    await open('?q=王', {
      stubs: {
        exportRoster: () =>
          Effect.fail(apiError('ASSESSMENT_EXPORT_TOO_LARGE', { many: 84_917, most: 50_000 })),
      },
    })
    await expect.poll(() => people().elements().length).toBe(3)
    await page.getByRole('button', { name: '导出', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '导出参评名单' })
    await expect.element(dialog.getByRole('radio', { name: /符合条件/ })).toBeChecked()
    await dialog.getByRole('button', { name: '导出 2 人' }).click()
    await expect.element(dialog).toMatchTextContent('共 84,917 人，超过单次导出上限 50,000 人')
  })
})

describe('the same in the hand', () => {
  it('has the people who moved and the record under tabs of their own', async () => {
    await open('', { moved: [movedOf(1)], changes: [changeOf(1)] }, 390, 844)
    await page.getByRole('tab', { name: /组织变更/ }).click()
    const list = page.getByTestId('moved-list')
    await expect.element(list).toMatchTextContent(/孙成.*软件 1 班.*软件 2 班/)
    await list.getByRole('button', { name: '同步' }).click()
    await expect.element(page.getByRole('dialog', { name: '同步组织信息' })).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: '取消' }).click()
    await page.getByRole('tab', { name: '变更记录' }).click()
    await expect.element(page.getByTestId('roster-changes')).toMatchTextContent('添加 1 人')
    expect(document.documentElement.scrollWidth).toBe(390)
  })
})

describe('a round that is over', () => {
  it('shows all of it, and offers nothing that would change it', async () => {
    await open('?tab=moved', {
      batch: managedBatch({ status: 'archived' }),
      moved: [movedOf(1)],
      removed: [removedOf(11)],
    })
    await expect.poll(() => table('组织变更').getByRole('row').elements().length).toBe(2)
    expect(page.getByRole('button', { name: '同步' }).elements()).toHaveLength(0)
    await page.getByRole('tab', { name: /已移出/ }).click()
    await expect.poll(() => table('已移出').getByRole('row').elements().length).toBe(2)
    expect(page.getByRole('button', { name: '重新加入' }).elements()).toHaveLength(0)
  })
})
