import { describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { Effect } from 'effect'
import { apiError } from './support/screen.tsx'
import { ITEM_ID, ORG_TYPE_ID, ROLE_ID, officerItem, open } from './support/question-page.tsx'

describe('composing the two routes', () => {
  const stageOf = (id: string, label: string, quorum: 'any' | 'all' = 'any') => ({
    id,
    label,
    selector: { kind: 'roleAt', nodeTypeId: ORG_TYPE_ID, roleIds: [ROLE_ID] },
    quorum: { type: quorum },
  })
  /** the officer question with these two routes */
  const routed = (normal: readonly unknown[], escalation: readonly unknown[] = []) => {
    const item = officerItem()
    item.currentRevision.reviewPolicy = {
      normal: { stages: normal as never },
      escalation: { stages: escalation as never },
    }
    return item
  }
  const steps = (chain: 'normal' | 'escalation') =>
    [
      ...document.querySelectorAll<HTMLElement>(
        `[data-testid="chain-${chain}"] [data-testid="chain-step"]`,
      ),
    ].map((node) => node.textContent ?? '')
  const sheet = () => page.getByTestId('stage-sheet')
  /** a name and a reviewer, which is all a step needs to be whole */
  const compose = async (name: string) => {
    await sheet().getByRole('textbox', { name: '步骤名称' }).fill(name)
    await sheet().getByRole('checkbox', { name: '审核员' }).click()
  }
  const quorumsSaved = (saved: { config?: unknown }[]) => {
    const config = saved.at(-1)!.config as {
      reviewPolicy: { escalation: { stages: { quorum: { type: string } }[] } }
    }
    return config.reviewPolicy.escalation.stages.map((one) => one.quorum.type)
  }

  it('inserts a step between two others from the place between them, and focuses it', async () => {
    await open({
      items: [routed([stageOf('s-first', '班委初审'), stageOf('s-second', '专业复审')])],
      question: ITEM_ID,
    })
    await vi.waitFor(() => expect(steps('normal')).toHaveLength(2))

    // what goes before the first step takes its place in its own panel: the
    // line above the first step is the card's, not a place between two
    expect(page.getByTestId('chain-insert').elements()).toHaveLength(1)
    await page.getByRole('button', { name: '在第 2 步「专业复审」之前插入审核步骤' }).click()
    await expect
      .element(sheet().getByRole('combobox', { name: '位置' }))
      .toHaveTextContent('第 2 步')
    // the ordinary route has no panels, so it asks nothing about handling
    expect(document.querySelector('[data-testid="stage-participation"]')).toBeNull()
    await compose('辅导员审核')
    await sheet().getByTestId('stage-apply').click()

    await vi.waitFor(() => {
      const now = steps('normal')
      expect(now).toHaveLength(3)
      expect(now[0]).toContain('班委初审')
      expect(now[1]).toContain('辅导员审核')
      expect(now[2]).toContain('专业复审')
    })
    // the card of the step just added holds the focus, not the place it filled
    await vi.waitFor(() =>
      expect((document.activeElement as HTMLElement | null)?.textContent ?? '').toContain(
        '辅导员审核',
      ),
    )
  })

  // The place between two steps takes no room of its own: it stands on the
  // line between them, unseen until a pointer rests there or the keyboard
  // lands on it, so pointing at a route moves nothing in it.
  it('shows the place between two steps where it is reached, and moves nothing for it', async () => {
    await open({
      items: [routed([stageOf('s-first', '班委初审'), stageOf('s-second', '专业复审')])],
      question: ITEM_ID,
    })
    await vi.waitFor(() => expect(steps('normal')).toHaveLength(2))
    const place = page
      .getByRole('button', { name: '在第 2 步「专业复审」之前插入审核步骤' })
      .element() as HTMLElement
    const [first, second] = page.getByTestId('chain-step').elements() as HTMLElement[]
    expect(getComputedStyle(place).opacity).toBe('0')
    // no gap between the steps, and the mark over the line they share
    const gap = () => second!.getBoundingClientRect().top - first!.getBoundingClientRect().bottom
    const before = gap()
    expect(before).toBeLessThanOrEqual(1)

    await userEvent.keyboard('{Shift}')
    place.focus()
    await vi.waitFor(() => expect(getComputedStyle(place).opacity).toBe('1'))
    const mark = place.getBoundingClientRect()
    const line = second!.getBoundingClientRect().top
    expect(mark.top).toBeLessThan(line)
    expect(mark.bottom).toBeGreaterThan(line)
    expect(gap()).toBe(before)
  })

  it("moves a step by its position in the step's own panel, and cancel takes the move back", async () => {
    await open({
      items: [routed([stageOf('s-first', '班委初审'), stageOf('s-second', '专业复审')])],
      question: ITEM_ID,
    })
    await vi.waitFor(() => expect(steps('normal')).toHaveLength(2))
    const place = async (name: RegExp) => {
      await sheet().getByRole('combobox', { name: '位置' }).click()
      await page.getByRole('option', { name }).click()
    }

    await page.getByTestId('chain-step').first().click()
    await place(/第 2 步/)
    await sheet().getByRole('button', { name: '取消' }).click()
    await new Promise((settle) => setTimeout(settle, 250))
    expect(steps('normal')[0]).toContain('班委初审')

    await page.getByTestId('chain-step').first().click()
    await place(/第 2 步/)
    await sheet().getByTestId('stage-apply').click()
    await vi.waitFor(() => expect(steps('normal')[0]).toContain('专业复审'))

    await page.getByTestId('chain-step').first().click()
    await sheet().getByRole('button', { name: '删除步骤' }).click()
    await vi.waitFor(() => expect(steps('normal')).toHaveLength(1))
    // the ordinary route keeps one step: the last cannot be taken out
    await page.getByTestId('chain-step').first().click()
    await expect.element(sheet().getByRole('button', { name: '删除步骤' })).toBeDisabled()
  })

  // A new step was always the last one, where a panel is refused, so the
  // choice between the two ways never showed while a step was being made.
  it('offers both ways on a new escalation step, and holds the save while a panel ends the route', async () => {
    const saved: { config?: unknown }[] = []
    await open({
      items: [routed([stageOf('s-first', '班委初审')], [stageOf('s-appeal', '学院复核')])],
      question: ITEM_ID,
      saved,
    })
    await vi.waitFor(() => expect(steps('escalation')).toHaveLength(1))

    await page.getByTestId('chain-escalation').getByTestId('chain-add').click()
    await expect.element(sheet().getByTestId('stage-participation')).toBeVisible()
    await compose('学院复核小组')
    await sheet()
      .getByRole('radio', { name: /全员共同审核/ })
      .click()
    // chosen at the end of the route, it says what it still needs, and is taken
    await expect.element(sheet().getByTestId('stage-owed')).toBeVisible()
    await sheet().getByTestId('stage-apply').click()

    const panel = page.getByTestId('chain-escalation').getByTestId('chain-step').last()
    await expect.element(panel).toHaveAttribute('data-problem', 'stage-panel-last')
    await expect.element(panel).toHaveAttribute('data-tone', 'pending')

    // a save walks to it instead of sending, and it is settled from there
    await page.getByTestId('item-save').click()
    await expect.element(sheet().getByTestId('stage-owed')).toBeVisible()
    expect(saved).toHaveLength(0)
    await sheet().getByTestId('stage-add-after').click()
    await expect
      .element(sheet().getByRole('combobox', { name: '位置' }))
      .toHaveTextContent('第 3 步')
    await compose('学院终审')
    await sheet().getByTestId('stage-apply').click()

    await vi.waitFor(() => expect(steps('escalation')).toHaveLength(3))
    expect(document.querySelector('[data-problem="stage-panel-last"]')).toBeNull()
    await page.getByTestId('item-save').click()
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    expect(quorumsSaved(saved)).toEqual(['any', 'all', 'any'])
  })

  // Written as "any one" on save, a panel left last by a removal changed a
  // choice nobody had taken back, while the chain still said the other thing.
  it('keeps a panel a removal left last as it was chosen, and waits for the step after it', async () => {
    const saved: { config?: unknown }[] = []
    await open({
      items: [
        routed(
          [stageOf('s-first', '班委初审')],
          [stageOf('s-panel', '学院复核小组', 'all'), stageOf('s-final', '学院终审')],
        ),
      ],
      question: ITEM_ID,
      saved,
    })
    await vi.waitFor(() => expect(steps('escalation')).toHaveLength(2))

    await page.getByTestId('chain-escalation').getByTestId('chain-step').last().click()
    await sheet().getByRole('button', { name: '删除步骤' }).click()
    const panel = page.getByTestId('chain-escalation').getByTestId('chain-step').first()
    await expect.element(panel).toHaveAttribute('data-participation', 'all')
    await expect.element(panel).toHaveAttribute('data-problem', 'stage-panel-last')

    await page.getByTestId('item-save').click()
    await expect.element(sheet()).toBeVisible()
    await new Promise((settle) => setTimeout(settle, 300))
    expect(saved).toHaveLength(0)
  })

  it('stops offering a step once a route holds ten, and says a refusal about a route on that route', async () => {
    const ten = Array.from({ length: 10 }, (_unused, index) =>
      stageOf(`s-step-${index}`, `第${index + 1}审`),
    )
    await open({
      items: [routed(ten, [stageOf('s-appeal', '学院复核'), stageOf('s-final', '学院终审')])],
      question: ITEM_ID,
      check: () => [{ path: 'reviewPolicy.escalation.stages', reason: 'policy-stages-too-many' }],
    })
    const normal = page.getByTestId('chain-normal')
    await expect.element(normal).toHaveAttribute('data-full', 'true')
    await expect.element(normal.getByTestId('chain-add')).toBeDisabled()
    expect(normal.getByTestId('chain-insert').elements()).toHaveLength(0)
    // the other route still has room, and places to use it
    expect(
      page.getByTestId('chain-escalation').getByTestId('chain-insert').elements(),
    ).toHaveLength(1)

    await vi.waitFor(() =>
      expect(
        document.querySelector('[data-testid="escalation-chain"] [data-tone="error"]'),
      ).not.toBeNull(),
    )
    expect(document.querySelector('[data-testid="review-chain"] [data-tone="error"]')).toBeNull()
    // under the steps of the route it is about, in words
    await expect
      .element(page.getByTestId('chain-escalation').getByTestId('block-problem'))
      .toHaveAttribute('data-code', 'stages-too-many')
  })
})

// A route every step of which asks for a kind of unit some people sit under
// none of finds them nowhere: they cannot submit, or cannot appeal, and no
// appointment mends it (§32.93). The editor says so under the route while
// it is composed, and never holds the save for it.

describe('a route that finds some of the roster nowhere', () => {
  const person = (index: number) => ({
    participantId: `p-${index}`,
    userId: `u-${index}`,
    displayName: `参评人${index}`,
    businessNo: `2023${String(index).padStart(4, '0')}`,
    unitPath: ['示例大学', '管理学院'],
  })
  const everyone = Array.from({ length: 12 }, (_unused, index) => person(index + 1))
  const answering =
    (asked: { nodeTypeIds?: unknown; page?: string }[]) =>
    (query: { nodeTypeIds?: unknown; page?: string }) => {
      asked.push(query)
      const page = Number(query.page ?? '1')
      return Effect.succeed({
        items: everyone.slice((page - 1) * 10, page * 10),
        total: everyone.length,
        page,
        pageSize: 10,
      })
    }

  it('says how many under the route, lists them a page at a time, and leaves the save alone', async () => {
    const asked: { nodeTypeIds?: unknown; page?: string }[] = []
    await open({
      items: [officerItem()],
      question: ITEM_ID,
      unreachable: answering(asked),
    })
    const normal = page.getByTestId('review-chain').getByTestId('route-reach')
    await expect.element(normal).toHaveAttribute('data-count', '12')
    await expect.element(normal).toHaveAttribute('data-route', 'normal')
    // asked by the unit kinds the route being composed asks for
    expect(asked[0]!.nodeTypeIds).toEqual([ORG_TYPE_ID])
    // the escalation route is empty, so nobody is asked about it
    expect(page.getByTestId('escalation-chain').getByTestId('route-reach').elements()).toHaveLength(
      0,
    )
    await expect.element(page.getByTestId('item-save')).toHaveAttribute('data-blocked', 'false')

    await normal.getByRole('button', { name: '查看人员' }).click()
    const dialog = page.getByTestId('route-reach-dialog')
    await expect.element(dialog).toBeVisible()
    await vi.waitFor(() =>
      expect(dialog.getByTestId('unreachable-person').elements()).toHaveLength(10),
    )
    // the list the roster shows them in, its first page the one the count
    // was read with
    expect(asked.every((one) => one.page === '1')).toBe(true)
    expect(dialog.getByTestId('unreachable-people').element().getAttribute('data-total')).toBe('12')
    // read, not pressed: there is nobody here to open
    expect(dialog.element().querySelector('button[data-testid="unreachable-person"]')).toBeNull()
    await dialog.getByRole('button', { name: '2', exact: true }).click()
    await vi.waitFor(() =>
      expect(dialog.getByTestId('unreachable-person').elements()).toHaveLength(2),
    )
    expect(
      dialog
        .getByTestId('unreachable-person')
        .elements()
        .map((row) => row.getAttribute('data-participant')),
    ).toEqual(['p-11', 'p-12'])
    expect(asked.at(-1)?.page).toBe('2')
    await dialog.getByRole('button', { name: '关闭' }).click()
    await vi.waitFor(() =>
      expect(document.querySelector('[data-testid="route-reach-dialog"]')).toBeNull(),
    )
  })

  it('asks nothing of a route with a step that finds its person wherever they sit', async () => {
    const asked: { nodeTypeIds?: unknown; page?: string }[] = []
    const item = officerItem()
    item.currentRevision.reviewPolicy = {
      normal: {
        stages: [
          {
            id: 's-first',
            label: '辅导员审核',
            selector: { kind: 'nearestRole', roleId: ROLE_ID } as never,
            quorum: { type: 'any' },
          },
        ],
      },
      escalation: { stages: [] },
    }
    await open({ items: [item], question: ITEM_ID, unreachable: answering(asked) })
    await vi.waitFor(() => expect(page.getByTestId('chain-step').elements()).toHaveLength(1))
    await new Promise((settle) => setTimeout(settle, 300))
    expect(asked).toHaveLength(0)
    expect(document.querySelector('[data-testid="route-reach"]')).toBeNull()
  })

  it('says nothing to a reader who may not read the roster', async () => {
    await open({
      items: [officerItem()],
      question: ITEM_ID,
      unreachable: () => Effect.fail(apiError('ACCESS_DENIED')),
    })
    await vi.waitFor(() => expect(page.getByTestId('chain-step').elements()).toHaveLength(1))
    await new Promise((settle) => setTimeout(settle, 300))
    expect(document.querySelector('[data-testid="route-reach"]')).toBeNull()
  })
})
