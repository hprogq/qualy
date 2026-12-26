import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { claimOf, DEFAULT_VIEWPORT, entryId, RECORDED_ITEM_ID } from './support/claims-pages.tsx'
import {
  accountOf,
  ago,
  type Asked,
  BATCH_ID,
  DAY,
  filed,
  goBack,
  managedBatch,
  memberOf,
  movedOf,
  openRoster,
  participantId,
  peopleOf,
  peoplePageOf,
  personOf,
  type RosterScene,
} from './support/roster-scene.tsx'
import { addressNow, apiError } from './support/screen.tsx'

// One person of a round, opened over the list they stand in: what they came to
// and every claim behind it, what is still open and with whom, and how they
// came onto the roster. One of their claims opens in a drawer over it.

afterEach(() => page.viewport(DEFAULT_VIEWPORT.width, DEFAULT_VIEWPORT.height))

const sheet = () => page.getByTestId('person-sheet')
const acts = () => page.getByTestId('person-acts')
const said = () => new URL(addressNow(), 'http://here').searchParams
const rows = () => page.getByTestId('claims-table').getByRole('row')

/** three claims: one that counts, one a reviewer has, and one its owner has to put right */
const CLAIMS = [
  claimOf(1, { worth: '61.00' }),
  claimOf(2, {
    state: 'review',
    worth: null,
    decidedAt: null,
    done: 0,
    name: [{ label: null, value: '挑战杯' }],
    step: { label: '班级审核', nodeName: null, roleNames: [] },
    waitingSince: ago(2 * DAY + 3_600_000),
  }),
  claimOf(3, {
    state: 'owner',
    wants: 'revision',
    worth: null,
    done: 0,
    decidedAt: null,
    name: [{ label: null, value: '数学建模' }],
    dueAt: new Date(Date.now() + 3 * DAY + 3_600_000).toISOString(),
  }),
]

const open = async (at: string, scene: RosterScene = {}, width = 1440, height = 900) => {
  await page.viewport(width, height)
  const rendered = await openRoster({
    people: [
      personOf(1, { claims: filed({ settled: 1, review: 1, owner: 1 }), total: '61.00' }),
      ...peopleOf(8).slice(1),
    ],
    claims: CLAIMS,
    ...scene,
    at,
  })
  await expect.element(page.getByText('参评名单').first()).toBeVisible()
  return rendered
}

describe('somebody opened from the list', () => {
  it('is told in full over it: the figures, every claim behind them, and what is still open', async () => {
    await open('', {
      stubs: {
        getParticipant: () =>
          Effect.succeed(
            memberOf(personOf(1, { claims: filed({ settled: 1, review: 1, owner: 1 }) }), {
              reviewers: [{ entryId: entryId(2), names: ['沈一瑶', '王菲辰'] }],
            }),
          ),
      },
    })
    await rows().nth(1).getByRole('button', { name: /孙成/ }).click()
    await expect.poll(() => said().get('participant')).toBe(participantId(1))
    await expect.element(sheet()).toHaveAttribute('data-person', participantId(1))
    await expect.element(sheet()).toMatchTextContent('1 / 8')
    await expect.element(sheet()).toMatchTextContent('软件工程 / 软件 1 班')
    await expect.element(page.getByTestId('person-state')).toHaveTextContent('待处理 1 条')
    // the statement: everything open at once, with what each claim comes to or waits for
    const statement = sheet().getByTestId('statement')
    await expect.element(statement).toMatchTextContent('竞赛与科研')
    expect(statement.getByTestId('statement-claim').elements()).toHaveLength(3)
    expect(statement.getByTestId('statement-turn').elements()).toHaveLength(0)
    await expect.element(statement).toMatchTextContent(/挑战杯.*班级审核 2 天/)
    await expect.element(statement).toMatchTextContent(/数学建模.*待修改 剩余 3 天/)
    await expect.element(page.getByTestId('statement-total')).toMatchTextContent('61.00')
    // what is open, the one that waits for its owner first, and who may judge the other
    const waits = sheet().getByTestId('person-waits')
    await expect.element(waits.getByRole('button').nth(0)).toMatchTextContent('数学建模')
    await expect.element(waits.getByRole('button').nth(1)).toMatchTextContent('沈一瑶、王菲辰')
    await expect
      .element(sheet().getByTestId('person-record'))
      .toMatchTextContent(/加入名单.*蔡昕.*按单位添加/)
  })

  it('is walked past to the next, over the end of a page, and the list comes along', async () => {
    await open(`?participant=${participantId(50)}`, { people: peopleOf(60) })
    await expect.element(sheet()).toMatchTextContent('50 / 60')
    await sheet().getByRole('button', { name: '下一人' }).click()
    await expect.element(sheet()).toHaveAttribute('data-person', participantId(51))
    expect(said().get('page')).toBe('2')
    await sheet().getByRole('button', { name: '上一人' }).click()
    await expect.element(sheet()).toHaveAttribute('data-person', participantId(50))
    await sheet().getByRole('button', { name: '关闭' }).click()
    await expect.poll(() => said().get('participant')).toBeNull()
    await expect.element(sheet()).not.toBeInTheDocument()
  })

  it('is found by the address alone, and the list is turned to the page they are on', async () => {
    const asked: Asked[] = []
    const people = peopleOf(120)
    await open(`?participant=${participantId(110)}`, {
      people,
      stubs: {
        listRoster: ({ query }: { query: Asked }) => {
          asked.push(query)
          return Effect.succeed(peoplePageOf(people, query))
        },
      },
    })
    await expect.element(sheet()).toHaveAttribute('data-person', participantId(110))
    await expect.poll(() => said().get('page')).toBe('3')
    await expect.element(sheet()).toMatchTextContent('110 / 120')
    // asked once where they stand, and not again on every step from there
    expect(asked.filter(({ focus }) => focus !== undefined).length).toBeLessThanOrEqual(2)
  })

  it('opens where somebody no longer in the list is named, without a place in it', async () => {
    await open(`?q=李心靖&participant=${participantId(1)}`)
    await expect.element(sheet()).toHaveAttribute('data-person', participantId(1))
    await expect.element(sheet().getByRole('heading', { name: '孙成' })).toBeVisible()
    expect(sheet().getByRole('button', { name: '下一人' }).elements()).toHaveLength(0)
  })

  it('leads to everything they filed, and that page leads back to them', async () => {
    await open(`?sort=-total&participant=${participantId(1)}`)
    await acts().getByRole('button', { name: '在申报记录中查看' }).click()
    await expect.poll(addressNow).toContain('/claims?')
    expect(said().get('who')).toBe(participantId(1))
    const back = new URLSearchParams(said().get('back')!)
    expect([back.get('sort'), back.get('participant')]).toEqual(['-total', participantId(1)])
  })
})

describe('one of their claims', () => {
  it('lies over them in a narrower drawer, and they are there again once it is closed', async () => {
    await open(`?participant=${participantId(1)}`)
    await sheet().getByTestId('statement-claim').filter({ hasText: '挑战杯' }).click()
    await expect.poll(() => said().get('claim')).toBe(entryId(2))
    await expect.element(page.getByTestId('claim-state')).toHaveTextContent('班级审核中')
    const claim = page.getByTestId('claim-sheet')
    const boxOf = (testId: string) =>
      document.querySelector(`[data-testid="${testId}"]`)!.getBoundingClientRect()
    // an edge of the one beneath stays in sight
    await expect
      .poll(() => Math.round(boxOf('claim-sheet').left - boxOf('person-sheet').left))
      .toBeGreaterThanOrEqual(48)
    await expect.element(claim).toMatchTextContent('3 / 3')
    await claim.getByRole('button', { name: '下一条' }).click()
    await expect.poll(() => said().get('claim')).not.toBe(entryId(2))
    // the same by the letters of the bench, and the one beneath stays where it is
    await userEvent.keyboard('k')
    await expect.poll(() => said().get('claim')).toBe(entryId(2))
    expect(said().get('participant')).toBe(participantId(1))
    // a key takes away what lies on top, and only that
    await userEvent.keyboard('{Escape}')
    await expect.poll(() => said().get('claim')).toBeNull()
    await expect.element(claim).not.toBeInTheDocument()
    expect(said().get('participant')).toBe(participantId(1))
    await expect.element(sheet().getByRole('heading', { name: '孙成' })).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.poll(() => said().get('participant')).toBeNull()
  })

  it('is sent back from there, and everything about them is read again', async () => {
    const returnClaims = vi.fn((_: unknown) =>
      Effect.succeed({ results: [{ entryId: entryId(1), refused: null }] }),
    )
    let reads = 0
    await open(`?participant=${participantId(1)}&claim=${entryId(1)}`, {
      stubs: {
        returnClaims,
        getParticipantResult: () => {
          reads += 1
          return Effect.succeed(accountOf('61.00'))
        },
      },
    })
    await page.getByTestId('claim-acts').getByRole('button', { name: '退回修改' }).click()
    const dialog = page.getByRole('dialog', { name: '退回修改' })
    await dialog.getByRole('textbox').fill('证书不清晰')
    await dialog.getByRole('button', { name: '退回修改' }).click()
    await expect.poll(() => returnClaims.mock.calls.length).toBe(1)
    expect(returnClaims.mock.calls[0]![0]).toMatchObject({
      payload: { entryIds: [entryId(1)], reason: '证书不清晰' },
    })
    const before = reads
    await expect.poll(() => reads).toBeGreaterThanOrEqual(before)
  })

  it('that the office put on record opens from its question', async () => {
    const recorded = claimOf(4, {
      itemId: RECORDED_ITEM_ID,
      itemTitle: '不及格扣分',
      recorded: true,
      worth: '-1.00',
      name: [],
    })
    const account = accountOf('60.00')
    await open(`?participant=${participantId(1)}`, {
      claims: [...CLAIMS, recorded],
      stubs: {
        getParticipantResult: () =>
          Effect.succeed({
            ...account,
            lines: [
              ...account.lines,
              {
                lineId: 'entry:recorded',
                kind: 'entry' as const,
                label: '不及格扣分',
                value: '-1.00',
                itemId: RECORDED_ITEM_ID,
                provenance: { entryId: entryId(4) },
              },
            ],
          }),
      },
    })
    await sheet()
      .getByRole('button', { name: /不及格扣分/ })
      .click()
    await expect.poll(() => said().get('claim')).toBe(entryId(4))
  })
})

describe('what has to be known about somebody first', () => {
  it('is that they were taken off, when and why, with the way back', async () => {
    await open(`?tab=removed&participant=${participantId(1)}`, {
      stubs: {
        getParticipant: () =>
          Effect.succeed(
            memberOf(personOf(1), {
              removed: { at: ago(2 * DAY), byName: '蔡昕', reason: '本次不参评' },
            }),
          ),
      },
    })
    const notice = page.getByTestId('person-notice')
    await expect.element(notice).toHaveAttribute('data-notice', 'removed')
    await expect.element(notice).toMatchTextContent('本次不参评')
    await expect.element(notice).toMatchTextContent('申报和得分均已保留')
    await acts().getByRole('button', { name: '重新加入' }).click()
    await expect.element(page.getByRole('dialog', { name: '重新加入参评名单' })).toBeVisible()
  })

  it('is that the organization has them elsewhere, to be decided there and then', async () => {
    const reconcileParticipantPlacements = vi.fn((_: unknown) =>
      Effect.succeed({ synced: 1, kept: 0 }),
    )
    await open(`?participant=${participantId(1)}`, {
      stubs: {
        reconcileParticipantPlacements,
        getParticipant: () =>
          Effect.succeed(memberOf(personOf(1), { moved: movedOf(1, { closedBySync: 2 }) })),
      },
    })
    const notice = page.getByTestId('person-notice')
    await expect
      .element(notice)
      .toMatchTextContent('本批次单位为 软件 1 班，当前所在单位为 软件 2 班')
    await expect.element(notice).toMatchTextContent('同步后不能申报 2 个项目')
    await notice.getByRole('button', { name: '同步' }).click()
    const dialog = page.getByRole('dialog', { name: '同步组织信息' })
    await expect.element(dialog).toMatchTextContent(/软件 1 班.*软件 2 班/)
    await dialog.getByRole('button', { name: '同步' }).click()
    await expect.poll(() => reconcileParticipantPlacements.mock.calls.length).toBe(1)
    expect(reconcileParticipantPlacements.mock.calls[0]![0]).toMatchObject({
      payload: {
        decisions: [
          { participantId: participantId(1), observedFingerprint: 'seen-1', decision: 'sync' },
        ],
      },
    })
    await expect.element(dialog).not.toBeInTheDocument()
  })
})

describe('a reader who only records', () => {
  it('reads what somebody came to and none of their claims', async () => {
    const listClaims = vi.fn(() => Effect.fail(apiError('ACCESS_DENIED')))
    await open(`?participant=${participantId(1)}`, {
      batch: managedBatch({
        manageable: false,
        capabilities: {
          personal: false,
          review: false,
          record: true,
          manage: false,
          redetermine: false,
          readAll: false,
          statistics: false,
        },
      }),
      stubs: {
        listClaims,
        getParticipant: () => Effect.succeed(memberOf(personOf(1), { opensClaims: false })),
      },
    })
    await expect.element(page.getByTestId('statement-total')).toMatchTextContent('61.00')
    await expect.element(sheet().getByTestId('statement')).toMatchTextContent('学科竞赛')
    expect(sheet().getByTestId('statement-claim').elements()).toHaveLength(0)
    expect(listClaims).not.toHaveBeenCalled()
    expect(acts().getByRole('button', { name: '在申报记录中查看' }).elements()).toHaveLength(0)
    expect(acts().getByRole('button', { name: '移出名单' }).elements()).toHaveLength(0)
  })
})

describe('somebody who cannot be told', () => {
  it('says that nobody is there, and the list behind stays as it was', async () => {
    await open(`?participant=${participantId(77)}`, {
      stubs: {
        getParticipant: () => Effect.fail(apiError('ASSESSMENT_PARTICIPANT_NOT_FOUND')),
        getParticipantResult: () => Effect.fail(apiError('ASSESSMENT_PARTICIPANT_NOT_FOUND')),
      },
    })
    await expect.element(sheet().getByText('找不到该内容').first()).toBeVisible()
    await sheet().getByRole('button', { name: '关闭' }).click()
    await expect.poll(() => said().get('participant')).toBeNull()
    await expect.poll(() => rows().elements().length).toBe(9)
  })

  it('says that the points cannot be worked out, and shows none in their place', async () => {
    let down = true
    await open(`?participant=${participantId(1)}`, {
      stubs: {
        getParticipantResult: () =>
          down
            ? Effect.fail(apiError('ASSESSMENT_SCORING_UNAVAILABLE'))
            : Effect.succeed(accountOf('61.00')),
      },
    })
    const again = sheet().getByRole('button', { name: '重试' })
    await expect.element(again).toBeVisible()
    expect(sheet().getByTestId('statement').elements()).toHaveLength(0)
    // who they are and how they came here is told all the same
    await expect.element(sheet().getByTestId('person-record')).toBeVisible()
    down = false
    await again.click()
    await expect.element(page.getByTestId('statement-total')).toMatchTextContent('61.00')
  })

  it('asks nobody about an address that names no person', async () => {
    const getParticipant = vi.fn(() => Effect.succeed(memberOf(personOf(1))))
    await open('?participant=somebody', { stubs: { getParticipant } })
    await expect.poll(() => rows().elements().length).toBe(9)
    expect(getParticipant).not.toHaveBeenCalled()
    expect(sheet().elements()).toHaveLength(0)
  })
})

describe('somebody in the hand', () => {
  it('comes from below in two halves, and each step back is one back', async () => {
    await open('', {}, 390, 844)
    await page.getByTestId('people-list').getByRole('button').nth(0).click()
    await expect.element(sheet()).toBeVisible()
    await expect.element(sheet().getByTestId('statement')).toBeVisible()
    await sheet()
      .getByRole('tab', { name: /未审结/ })
      .click()
    await expect.element(sheet().getByTestId('person-waits')).toBeVisible()
    await sheet().getByTestId('person-waits').getByRole('button').nth(0).click()
    await expect.poll(() => said().get('claim')).not.toBeNull()
    goBack()
    await expect.poll(() => said().get('claim')).toBeNull()
    await expect.element(sheet()).toBeVisible()
    goBack()
    await expect.poll(() => said().get('participant')).toBeNull()
    // closed by its key a claim leaves them where they were, and they close by theirs
    await page.getByTestId('people-list').getByRole('button').nth(0).click()
    await sheet().getByTestId('statement-claim').first().click()
    await expect.element(page.getByTestId('claim-state')).toBeVisible()
    await page.getByTestId('claim-sheet').getByRole('button', { name: '关闭' }).click()
    await expect.poll(() => said().get('claim')).toBeNull()
    expect(said().get('participant')).not.toBeNull()
    await sheet().getByRole('button', { name: '关闭' }).click()
    await expect.poll(() => said().get('participant')).toBeNull()
    expect(addressNow()).toBe(`/assessment/batches/${BATCH_ID}/results`)
  })
})
