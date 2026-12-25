import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import ReviewInboxPage from '../src/client/review/ReviewInboxPage.tsx'
import ReviewInstancePage from '../src/client/review/ReviewInstancePage.tsx'
import {
  batch,
  BATCH_ID,
  ENTRY_ID,
  INSTANCE_ID,
  ITEM2_ID,
  ITEM3_ID,
  ITEM_ID,
  PARTICIPANT_ID,
  REQUEST_ID,
  screen,
} from './support/entry-pages.tsx'
import { addressNow, apiError } from './support/screen.tsx'

// A submission judged at the review desk.

// whatever a case did to the window, the next one starts on the phone
afterEach(() => page.viewport(414, 896))

describe('judging a submission', () => {
  const review = {
    id: INSTANCE_ID,
    state: 'active' as const,
    outcome: null,
    roundNo: 1,
    entryId: ENTRY_ID,
    batchId: BATCH_ID,
    itemId: ITEM_ID,
    itemTitle: '退役复学',
    participantName: '张三',
    businessNo: '2023011042',
    unitName: '软件2023级2班',
    unitPath: ['示例大学', '软件学院', '软件2023级2班'],
    submittedAt: '2026-03-03T00:00:00.000Z',
    completedAt: null,
    revision: {
      revisionNo: 1,
      payload: { summary: '入伍经历与退役时间' },
      note: null,
      attachments: [],
    },
    form: {
      itemType: 'evidence',
      formConfig: { fields: [{ key: 'summary', type: 'text', label: '事项说明' }] },
    },
    chain: {
      route: 'normal' as const,
      stageId: 'class',
      normal: [
        {
          id: 'class',
          index: 0,
          label: null,
          nodeName: '软件2023级2班',
          roleNames: ['审核员'],
          reviewers: ['张老师'],
          skipped: null,
          opinions: null,
        },
      ],
      escalation: [],
    },
    context: {
      basis: null,
      worth: {
        each: '2.00',
        maxEntries: 1,
        groupName: '文体',
        groupCap: '10.00',
        materialRange: { start: '2026-03-01', end: '2026-09-01' },
      },
      siblings: [
        {
          entryId: ENTRY_ID,
          values: [{ label: '事项说明', value: '入伍经历与退役时间' }],
          status: 'in_review',
          current: true,
        },
      ],
      previous: null,
    },
    events: [
      {
        kind: 'submitted',
        actorId: PARTICIPANT_ID,
        actorName: '张三',
        reason: null,
        comment: null,
        suggestedPayload: null,
        at: '2026-03-03T00:00:00.000Z',
      },
    ],
    supplements: [],
    actions: {
      approve: { state: 'available' as const, reason: null },
      reject: { state: 'available' as const, reason: null },
      escalate: { state: 'blocked' as const, reason: 'no-route' },
      supplement: { state: 'available' as const, reason: null },
      // a normal-route round: a rejection here goes back to whoever filed
      rejectionReturns: true,
      approvalConcludes: true,
    },
    recognitionForm: null,
    capabilities: {
      canDecide: true,
      canCancelSupplement: false,
      canAnswerSupplement: false,
    },
  }

  const inboxRow = (over: Partial<Record<string, unknown>> = {}) => ({
    instanceId: INSTANCE_ID,
    entryId: ENTRY_ID,
    batchId: BATCH_ID,
    batchName: '2026 春季综测',
    itemId: ITEM_ID,
    itemTitle: '退役复学',
    participantName: '张三',
    businessNo: '2023011042',
    unitId: null,
    unitName: '软件2023级2班',
    roundNo: 1,
    route: 'normal' as const,
    values: [{ label: '事项说明', value: '入伍经历与退役时间', files: null }],
    attachmentCount: 0,
    submittedAt: '2026-03-03T00:00:00.000Z',
    ...over,
  })

  // What the reader's step has asked for, back or still out: the same key on
  // every row, named for what there is to do behind it - review what came
  // back, look at an ask still with the person who filed
  it('offers one key per ask, named for what waits behind it', async () => {
    const asked = (over: Record<string, unknown>) => ({
      requestId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
      instanceId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
      entryId: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
      requestNo: 1,
      status: 'open' as const,
      participantName: '张三',
      businessNo: '2023100001',
      itemTitle: '退役复学',
      asks: ['退役证明'],
      requestedAt: '2026-03-03T00:00:00.000Z',
      dueAt: null,
      answeredAt: null,
      ...over,
    })
    await screen(
      {
        // the queue itself is empty; the asks are what this view reads
        listReviewInbox: () => Effect.succeed({ items: [], nextCursor: null, handledToday: 0 }),
        listAwaitingSupplements: () =>
          Effect.succeed({
            items: [
              asked({}),
              asked({
                requestId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
                instanceId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
                status: 'answered' as const,
                participantName: '李四',
                answeredAt: '2026-03-04T00:00:00.000Z',
              }),
            ],
            nextCursor: null,
          }),
      },
      `/assessment/batches/${BATCH_ID}/reviews?view=asked`,
      [{ path: '/assessment/batches/:batchId/reviews', element: <ReviewInboxPage /> }],
    )
    const keys = page.getByTestId('awaiting-open')
    await expect.poll(() => keys.elements().length).toBe(2)
    const out = keys.elements().find((key) => key.dataset['answered'] === 'false')!
    const back = keys.elements().find((key) => key.dataset['answered'] === 'true')!
    // one key, whichever way the ask stands
    expect(out.className).toBe(back.className)
    // and each found by the name a reader finds it by
    await expect.element(page.getByRole('button', { name: '查看' })).toBeVisible()
    await expect.element(page.getByRole('button', { name: '审核' })).toBeVisible()
    expect(page.getByRole('button', { name: '查看' }).element()).toBe(out)
    expect(page.getByRole('button', { name: '审核' }).element()).toBe(back)
  })

  it('walks from the queue to one submission and approves it', async () => {
    let refreshes = 0
    let releaseRefresh: () => void = () => undefined
    const refreshing = new Promise<void>((resolve) => {
      releaseRefresh = resolve
    })
    const decided = vi.fn(() =>
      Effect.succeed({ review: { ...review, state: 'completed' as const, outcome: 'approved' } }),
    )
    await screen(
      {
        listReviewInbox: () =>
          Effect.promise(async () => {
            if (decided.mock.calls.length > 0) {
              refreshes += 1
              await refreshing
            }
            return {
              items: [
                inboxRow(),
                inboxRow({
                  instanceId: '88888888-8888-4888-8888-888888888888',
                  batchId: '99999999-9999-4999-8999-999999999999',
                  batchName: '别的批次',
                  itemTitle: '不该出现',
                  participantName: '李四',
                }),
              ],
              nextCursor: null,
              handledToday: 0,
            }
          }),
        getReviewInstance: () => Effect.succeed({ review }),
        decideReview: decided,
      },
      `/assessment/batches/${BATCH_ID}/reviews`,
      [
        { path: '/assessment/batches/:batchId/reviews', element: <ReviewInboxPage /> },
        {
          path: '/assessment/batches/:batchId/reviews/:instanceId',
          element: <ReviewInstancePage />,
        },
      ],
    )

    // the queue shows this batch's work and nobody else's, and one filing
    // is laid out whole under its question, with no list to step through
    await expect.element(page.getByRole('heading', { name: '退役复学' })).toBeVisible()
    expect(page.getByText('不该出现').elements()).toHaveLength(0)

    // the row itself opens the workbench; the filed answer stands under its
    // own label in the reading pane
    await page.getByRole('button', { name: /张三/ }).click()
    await expect.element(page.getByText('入伍经历与退役时间').first()).toBeVisible()
    // choosing is not submitting: 通过 opens the act's own panel, where the
    // opinion is optional, and only the panel's confirm stages anything -
    // then for five seconds the pill offers the way back
    await page.getByRole('button', { name: /^通过/ }).click()
    expect(decided).not.toHaveBeenCalled()
    await page.getByRole('dialog').getByRole('button', { name: /^通过/ }).click()
    await expect
      .element(page.getByTestId('decision-staged'))
      .toHaveAttribute('data-decision', 'approve')
    expect(decided).not.toHaveBeenCalled()
    // the run had one submission, so the closing screen is already up
    await expect.element(page.getByTestId('run-done')).toHaveAttribute('data-handled', '0')
    await expect.element(page.getByTestId('run-done')).toHaveAttribute('data-unconfirmed', '1')
    await expect.element(page.getByRole('heading', { name: '1 条审核结果尚未确认' })).toBeVisible()
    await expect.element(page.getByTestId('review-done-left')).toHaveAttribute('data-count', '0')
    expect(page.getByTestId('review-next-run').elements()).toHaveLength(0)
    expect(decided).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(decided).toHaveBeenCalledOnce(), { timeout: 8000 })
    await expect.element(page.getByTestId('run-done')).toHaveAttribute('data-handled', '1')
    await expect.element(page.getByTestId('run-done')).toHaveAttribute('data-unconfirmed', '0')
    await expect
      .element(page.getByRole('heading', { name: '当前分组的 1 条申报已全部审核' }))
      .toBeVisible()
    await expect.poll(() => refreshes).toBeGreaterThan(0)
    try {
      await expect.element(page.getByTestId('run-done')).toBeVisible()
      expect(page.getByTestId('act-approve').elements()).toHaveLength(0)
    } finally {
      releaseRefresh()
    }
    expect((decided.mock.calls[0] as unknown[])[0]).toMatchObject({
      payload: { decision: 'approve' },
    })
  })

  it('keeps the filters when moving from a finished run to the next group', async () => {
    await page.viewport(1440, 900)
    const other = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    const unit = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    const reads: Array<Record<string, unknown>> = []
    const rows = [
      inboxRow({ unitId: unit, roundNo: 2 }),
      inboxRow({
        instanceId: other,
        itemId: ITEM2_ID,
        itemTitle: '第二项目',
        unitId: unit,
        roundNo: 2,
      }),
      inboxRow({
        instanceId: REQUEST_ID,
        itemId: ITEM3_ID,
        itemTitle: '不匹配',
        unitId: unit,
        roundNo: 1,
      }),
    ]
    await screen(
      {
        listReviewInbox: ({ query }: { query: Record<string, unknown> }) => {
          reads.push(query)
          return Effect.succeed({ items: rows, nextCursor: null, handledToday: 0 })
        },
        getReviewInstance: () => Effect.succeed({ review }),
        decideReview: () =>
          Effect.succeed({
            review: { ...review, state: 'completed' as const, outcome: 'approved' },
          }),
      },
      `/assessment/batches/${BATCH_ID}/reviews?unit=${unit}&mark=resubmitted&q=${encodeURIComponent('张三')}`,
      [
        { path: '/assessment/batches/:batchId/reviews', element: <ReviewInboxPage /> },
        {
          path: '/assessment/batches/:batchId/reviews/:instanceId',
          element: <ReviewInstancePage />,
        },
      ],
    )
    await page.getByTestId('queue-run').first().click()
    await expect.element(page.getByTestId('run-position')).toHaveAttribute('data-total', '1')
    await page.getByRole('button', { name: /^通过/ }).click()
    await page.getByRole('dialog').getByRole('button', { name: /^通过/ }).click()
    await expect.element(page.getByTestId('run-done')).toBeVisible()
    await expect.element(page.getByTestId('review-done-left')).toHaveAttribute('data-count', '1')
    await page.getByTestId('review-next-run').click()
    await expect.poll(addressNow).toContain(other)
    // The position counts the completed work from this sitting too.
    await expect.element(page.getByTestId('run-position')).toHaveAttribute('data-total', '2')
    await expect
      .poll(() => reads.find((read) => read.focus === other))
      .toMatchObject({
        itemId: ITEM2_ID,
        unitId: unit,
        mark: 'resubmitted',
        search: '张三',
      })
  })

  it('excludes staged and confirmed decisions from filtered navigation', async () => {
    await page.viewport(1440, 900)
    const other = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    const unit = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    const reads: Array<Record<string, unknown>> = []
    const decided = vi.fn(() =>
      Effect.succeed({ review: { ...review, state: 'completed' as const, outcome: 'approved' } }),
    )
    const rows = [
      inboxRow({ unitId: unit, roundNo: 2 }),
      inboxRow({ instanceId: other, unitId: unit, roundNo: 2 }),
      inboxRow({ instanceId: REQUEST_ID, unitId: unit, roundNo: 1 }),
    ]
    await screen(
      {
        listReviewInbox: ({ query }: { query: Record<string, unknown> }) => {
          reads.push(query)
          return Effect.succeed({ items: rows, nextCursor: null, handledToday: 0 })
        },
        getReviewInstance: () => Effect.succeed({ review }),
        decideReview: decided,
      },
      `/assessment/batches/${BATCH_ID}/reviews?unit=${unit}&mark=resubmitted&q=${encodeURIComponent('张三')}`,
      [
        { path: '/assessment/batches/:batchId/reviews', element: <ReviewInboxPage /> },
        {
          path: '/assessment/batches/:batchId/reviews/:instanceId',
          element: <ReviewInstancePage />,
        },
      ],
    )
    await page.getByTestId('queue-run').first().click()
    await expect.element(page.getByTestId('run-position')).toHaveAttribute('data-total', '2')
    await page.getByRole('button', { name: /^通过/ }).click()
    await page.getByRole('dialog').getByRole('button', { name: /^通过/ }).click()
    await expect.poll(addressNow).toContain(other)
    await expect
      .poll(() =>
        reads.find(
          (read) =>
            read.focus === other &&
            Array.isArray(read.exclude) &&
            read.exclude.includes(INSTANCE_ID),
        ),
      )
      .toMatchObject({
        itemId: ITEM_ID,
        unitId: unit,
        mark: 'resubmitted',
        search: '张三',
        exclude: [INSTANCE_ID],
      })
    await userEvent.keyboard('k')
    expect(addressNow()).toContain(other)
    await userEvent.keyboard('j')
    expect(addressNow()).toContain(other)
    await vi.waitFor(() => expect(decided).toHaveBeenCalledOnce(), { timeout: 8000 })
    await userEvent.keyboard('k')
    expect(addressNow()).toContain(other)
    await userEvent.keyboard('j')
    expect(addressNow()).toContain(other)
  })

  it('sends one decision per press, however it was pressed', async () => {
    const decided = vi.fn(() =>
      Effect.succeed({ review: { ...review, state: 'completed' as const, outcome: 'rejected' } }),
    )
    await screen(
      {
        listReviewInbox: () =>
          Effect.succeed({ items: [inboxRow()], nextCursor: null, handledToday: 0 }),
        getReviewInstance: () => Effect.succeed({ review }),
        decideReview: decided,
      },
      `/assessment/batches/${BATCH_ID}/reviews/${INSTANCE_ID}`,
      [
        {
          path: '/assessment/batches/:batchId/reviews/:instanceId',
          element: <ReviewInstancePage />,
        },
      ],
    )

    // ⌘↵ inside the dialog belongs to the dialog: the page listens for the
    // same chord, and both answering it staged a decision and then told the
    // reviewer to choose one
    await page.getByRole('button', { name: /退回/ }).click()
    // the word this dialog refuses to go without says so before it is asked
    // for, and says it to a reader and not only to the eye
    await expect
      .element(page.getByLabelText('审核意见', { exact: false }))
      .toHaveAttribute('aria-required')
    await page.getByLabelText('审核意见', { exact: false }).fill('证书缺少落款。')
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /确认退回/ })
      .click()
    // and the window sends it exactly once, however many times React runs
    // the state updaters around it
    await vi.waitFor(() => expect(decided).toHaveBeenCalledOnce(), { timeout: 8000 })
    await new Promise((settle) => setTimeout(settle, 600))
    expect(decided).toHaveBeenCalledOnce()
  })

  it('refuses to send back without a word for the student', async () => {
    const decided = vi.fn(() =>
      Effect.succeed({ review: { ...review, state: 'completed' as const, outcome: 'rejected' } }),
    )
    await screen(
      {
        listReviewInbox: () =>
          Effect.succeed({ items: [inboxRow()], nextCursor: null, handledToday: 0 }),
        getReviewInstance: () => Effect.succeed({ review }),
        decideReview: decided,
      },
      `/assessment/batches/${BATCH_ID}/reviews/${INSTANCE_ID}`,
      [
        {
          path: '/assessment/batches/:batchId/reviews/:instanceId',
          element: <ReviewInstancePage />,
        },
      ],
    )

    await page.getByRole('button', { name: /退回/ }).click()
    const confirm = page.getByRole('dialog').getByRole('button', { name: /确认退回/ })
    await expect.element(confirm).toBeDisabled()
    await page.getByLabelText('审核意见', { exact: false }).fill('证明日期与填报不符，请核对。')
    await expect.element(confirm).toBeEnabled()
    await confirm.click()
    await vi.waitFor(() => expect(decided).toHaveBeenCalledOnce(), { timeout: 8000 })
    expect((decided.mock.calls[0] as unknown[])[0]).toMatchObject({
      payload: { decision: 'reject', comment: '证明日期与填报不符，请核对。' },
    })
  })

  it('puts a send-back that did not go through back in the queue, words and all', async () => {
    const decided = vi.fn(() =>
      Effect.fail(
        apiError('ASSESSMENT_ENTRY_ACTION_REFUSED', { action: 'decide', reason: 'phase-closed' }),
      ),
    )
    await screen(
      {
        listReviewInbox: () =>
          Effect.succeed({ items: [inboxRow()], nextCursor: null, handledToday: 0 }),
        getReviewInstance: () => Effect.succeed({ review }),
        decideReview: decided,
      },
      `/assessment/batches/${BATCH_ID}/reviews/${INSTANCE_ID}`,
      [
        {
          path: '/assessment/batches/:batchId/reviews/:instanceId',
          element: <ReviewInstancePage />,
        },
      ],
    )

    await page.getByRole('button', { name: /退回/ }).click()
    await page.getByLabelText('审核意见', { exact: false }).fill('证书缺少落款。')
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /确认退回/ })
      .click()
    // staged: the run is over for now, with the one send-back in it
    await expect.element(page.getByTestId('run-done')).toHaveAttribute('data-handled', '0')
    await expect.element(page.getByTestId('run-done')).toHaveAttribute('data-unconfirmed', '1')
    await vi.waitFor(() => expect(decided).toHaveBeenCalledOnce(), { timeout: 8000 })

    // it did not go through, so it was not handled: the submission is back
    // on the bench, and the send-back reopens with what was written
    await vi.waitFor(() => expect(page.getByTestId('run-done').elements()).toHaveLength(0))
    await page.getByRole('button', { name: /退回/ }).click()
    await expect
      .element(page.getByLabelText('审核意见', { exact: false }))
      .toHaveValue('证书缺少落款。')
  }, 30_000)

  it('reopens a send-back that did not go through with the advice it carried', async () => {
    const decided = vi.fn(() =>
      Effect.fail(
        apiError('ASSESSMENT_ENTRY_ACTION_REFUSED', { action: 'decide', reason: 'phase-closed' }),
      ),
    )
    await screen(
      {
        listReviewInbox: () =>
          Effect.succeed({ items: [inboxRow()], nextCursor: null, handledToday: 0 }),
        getReviewInstance: () => Effect.succeed({ review }),
        decideReview: decided,
      },
      `/assessment/batches/${BATCH_ID}/reviews/${INSTANCE_ID}`,
      [
        {
          path: '/assessment/batches/:batchId/reviews/:instanceId',
          element: <ReviewInstancePage />,
        },
      ],
    )

    await page.getByRole('button', { name: /退回/ }).click()
    await page.getByLabelText('审核意见', { exact: false }).fill('日期写错了。')
    await page.getByRole('checkbox', { name: /附加修改建议/ }).click()
    await page
      .getByRole('dialog')
      .getByRole('textbox', { name: '事项说明' })
      .fill('入伍与退役的准确日期')
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /确认退回/ })
      .click()
    await vi.waitFor(() => expect(decided).toHaveBeenCalledOnce(), { timeout: 8000 })
    expect((decided.mock.calls[0] as unknown[])[0]).toMatchObject({
      payload: { suggestedPayload: { summary: '入伍与退役的准确日期' } },
    })

    // back on the bench, and the advice comes back with the words
    await vi.waitFor(() => expect(page.getByTestId('run-done').elements()).toHaveLength(0))
    await page.getByRole('button', { name: /退回/ }).click()
    await expect.element(page.getByRole('checkbox', { name: /附加修改建议/ })).toBeChecked()
    await expect
      .element(page.getByRole('dialog').getByRole('textbox', { name: '事项说明' }))
      .toHaveValue('入伍与退役的准确日期')
  }, 30_000)

  // a field key is the administrator's word, and `constructor` is one every
  // object answers to: read plainly, the advice grid found `Object` in an
  // untouched box and fell over trying to trim it
  it('offers advice on a field keyed by a name every object answers to', async () => {
    const decided = vi.fn(() =>
      Effect.succeed({ review: { ...review, state: 'completed' as const, outcome: 'rejected' } }),
    )
    const odd = {
      ...review,
      revision: { ...review.revision, payload: { summary: '入伍经历与退役时间' } },
      form: {
        itemType: 'evidence',
        formConfig: {
          fields: [
            { key: 'summary', type: 'text', label: '事项说明' },
            { key: 'constructor', type: 'text', label: '所在部队' },
          ],
        },
      },
    }
    await screen(
      {
        listReviewInbox: () =>
          Effect.succeed({ items: [inboxRow()], nextCursor: null, handledToday: 0 }),
        getReviewInstance: () => Effect.succeed({ review: odd }),
        decideReview: decided,
      },
      `/assessment/batches/${BATCH_ID}/reviews/${INSTANCE_ID}`,
      [
        {
          path: '/assessment/batches/:batchId/reviews/:instanceId',
          element: <ReviewInstancePage />,
        },
      ],
    )

    await page.getByRole('button', { name: /退回/ }).click()
    await page.getByLabelText('审核意见', { exact: false }).fill('请补充部队名称。')
    await page.getByRole('checkbox', { name: /附加修改建议/ }).click()
    const unit = page.getByRole('dialog').getByRole('textbox', { name: '所在部队' })
    await expect.element(unit).toHaveValue('')
    await unit.fill('某部')
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /确认退回/ })
      .click()
    await vi.waitFor(() => expect(decided).toHaveBeenCalledOnce(), { timeout: 8000 })
    const sent = (
      decided.mock.calls[0] as unknown as [{ payload: { suggestedPayload: object } }]
    )[0].payload.suggestedPayload as Record<string, unknown>
    expect(Object.hasOwn(sent, 'constructor')).toBe(true)
    expect(sent['constructor']).toBe('某部')
  }, 30_000)

  it('keeps the words of two send-backs that did not go through apart', async () => {
    const OTHER_ID = '99999999-6666-4666-8666-666666666666'
    const decided = vi.fn(() =>
      Effect.fail(
        apiError('ASSESSMENT_ENTRY_ACTION_REFUSED', { action: 'decide', reason: 'phase-closed' }),
      ),
    )
    const other = { ...review, id: OTHER_ID, participantName: '李四', businessNo: '2023011043' }
    await screen(
      {
        listReviewInbox: () =>
          Effect.succeed({
            items: [
              inboxRow(),
              inboxRow({ instanceId: OTHER_ID, participantName: '李四', businessNo: '2023011043' }),
            ],
            nextCursor: null,
            handledToday: 0,
          }),
        getReviewInstance: (request: { params: { instanceId: string } }) =>
          Effect.succeed({ review: request.params.instanceId === OTHER_ID ? other : review }),
        decideReview: decided,
      },
      `/assessment/batches/${BATCH_ID}/reviews/${INSTANCE_ID}`,
      [
        {
          path: '/assessment/batches/:batchId/reviews/:instanceId',
          element: <ReviewInstancePage />,
        },
      ],
    )

    const sendBack = async (words: string) => {
      await page.getByRole('button', { name: /退回/ }).click()
      await page.getByLabelText('审核意见', { exact: false }).fill(words)
      await page
        .getByRole('dialog')
        .getByRole('button', { name: /确认退回/ })
        .click()
    }
    await sendBack('第一件缺少落款。')
    // staging one moves the bench on to the next
    await vi.waitFor(() => expect(addressNow()).toContain(OTHER_ID))
    await sendBack('第二件日期不符。')
    await vi.waitFor(() => expect(decided).toHaveBeenCalledTimes(2), { timeout: 12_000 })
    await vi.waitFor(() => expect(page.getByTestId('run-done').elements()).toHaveLength(0))

    // both came back, each with its own words: the one the bench stands on,
    // and the other one step along the queue
    const said: Record<string, string> = {
      [INSTANCE_ID]: '第一件缺少落款。',
      [OTHER_ID]: '第二件日期不符。',
    }
    const reopen = async (id: string) => {
      await vi.waitFor(() => expect(addressNow()).toContain(id))
      await page.getByRole('button', { name: /退回/ }).click()
      await expect.element(page.getByLabelText('审核意见', { exact: false })).toHaveValue(said[id])
      await page.getByRole('dialog').getByRole('button', { name: /取消/ }).click()
      await vi.waitFor(() => expect(page.getByRole('dialog').elements()).toHaveLength(0))
    }
    const second = addressNow().includes(OTHER_ID)
    await reopen(second ? OTHER_ID : INSTANCE_ID)
    await userEvent.keyboard(second ? 'k' : 'j')
    await reopen(second ? INSTANCE_ID : OTHER_ID)
  }, 45_000)

  it('does not count a round somebody else settled first as handled here', async () => {
    const decided = vi.fn(() => Effect.fail(apiError('ASSESSMENT_REVIEW_CONFLICT')))
    await screen(
      {
        listReviewInbox: () =>
          Effect.succeed({ items: [inboxRow()], nextCursor: null, handledToday: 0 }),
        getReviewInstance: () => Effect.succeed({ review }),
        decideReview: decided,
      },
      `/assessment/batches/${BATCH_ID}/reviews/${INSTANCE_ID}`,
      [
        {
          path: '/assessment/batches/:batchId/reviews/:instanceId',
          element: <ReviewInstancePage />,
        },
      ],
    )

    await page.getByRole('button', { name: /退回/ }).click()
    await page.getByLabelText('审核意见', { exact: false }).fill('证书缺少落款。')
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /确认退回/ })
      .click()
    await vi.waitFor(() => expect(decided).toHaveBeenCalledOnce(), { timeout: 8000 })
    await expect.element(page.getByTestId('run-done')).toHaveAttribute('data-handled', '0')
  }, 30_000)

  it('builds a supplement ask from the keyboard alone', async () => {
    await screen(
      {
        listReviewInbox: () =>
          Effect.succeed({ items: [inboxRow()], nextCursor: null, handledToday: 0 }),
        getReviewInstance: () => Effect.succeed({ review }),
      },
      `/assessment/batches/${BATCH_ID}/reviews/${INSTANCE_ID}`,
      [
        {
          path: '/assessment/batches/:batchId/reviews/:instanceId',
          element: <ReviewInstancePage />,
        },
      ],
    )

    await page.getByTestId('act-supplement').click()
    const panel = page.getByRole('dialog')
    await expect.element(panel).toBeVisible()

    // one requirement row to start with; ⌥T asks for a written answer and
    // hands the cursor to the new row's name
    await vi.waitFor(() => expect(document.querySelectorAll('[data-piece-slot]')).toHaveLength(1))
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'KeyT', altKey: true, bubbles: true }),
    )
    await vi.waitFor(() => expect(document.querySelectorAll('[data-piece-slot]')).toHaveLength(2))
    await vi.waitFor(() =>
      expect(document.activeElement?.getAttribute('data-piece-slot')).toBe('2'),
    )

    // ⌥1 walks back to the first row's name without the mouse
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'Digit1', altKey: true, bubbles: true }),
    )
    await vi.waitFor(() =>
      expect(document.activeElement?.getAttribute('data-piece-slot')).toBe('1'),
    )
  })

  it('picks a reason by its digit, shows it picked, and sends which one it is', async () => {
    const decided = vi.fn(() =>
      Effect.succeed({ review: { ...review, state: 'completed' as const, outcome: 'rejected' } }),
    )
    await screen(
      {
        getBatch: () =>
          Effect.succeed({
            batch: {
              ...batch(),
              reviewReasons: {
                reject: [
                  { id: 'illegible', label: '材料不清晰' },
                  { id: 'duplicate', label: '与已有申报重复' },
                ],
                escalate: [],
              },
            },
          }),
        listReviewInbox: () =>
          Effect.succeed({ items: [inboxRow()], nextCursor: null, handledToday: 0 }),
        getReviewInstance: () => Effect.succeed({ review }),
        decideReview: decided,
      },
      `/assessment/batches/${BATCH_ID}/reviews/${INSTANCE_ID}`,
      [
        {
          path: '/assessment/batches/:batchId/reviews/:instanceId',
          element: <ReviewInstancePage />,
        },
      ],
    )

    await page.getByRole('button', { name: /退回/ }).click()
    const confirm = page.getByRole('dialog').getByRole('button', { name: /确认退回/ })
    await expect
      .element(page.getByRole('dialog').getByText('材料不清晰', { exact: false }))
      .toBeVisible()

    // the focus rests on the dialog, not on the first option: a ring there
    // reads as "this one is chosen" when nothing is
    expect(document.activeElement?.closest('[data-slot="toggle-group"]')).toBeNull()

    // the second reason answers to its digit, and the pick is worn solid
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: '2', code: 'Digit2', bubbles: true }),
    )
    await vi.waitFor(() => {
      const picked = document.querySelector('[data-state="on"]')
      expect(picked?.textContent).toContain('与已有申报重复')
      expect(picked?.querySelector('svg')).not.toBeNull()
    })
    // the pick hands the cursor to the words: digits first, sentence next
    expect(document.activeElement?.tagName).toBe('TEXTAREA')

    // a reason alone does not send: the written word is still required
    await expect.element(confirm).toBeDisabled()
    await page.getByLabelText('审核意见', { exact: false }).fill('与三月的献血申报是同一件事。')
    await confirm.click()
    await vi.waitFor(() => expect(decided).toHaveBeenCalledOnce(), { timeout: 8000 })
    expect((decided.mock.calls[0] as unknown[])[0]).toMatchObject({
      payload: {
        decision: 'reject',
        reasonId: 'duplicate',
        comment: '与三月的献血申报是同一件事。',
      },
    })
  })
})
