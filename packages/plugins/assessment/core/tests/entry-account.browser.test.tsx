import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import zhCN from '../messages/zh-CN.json' with { type: 'json' }
import MyEntriesPage from '../src/client/entry/MyEntriesPage.tsx'
import MyResultPage from '../src/client/result/MyResultPage.tsx'
import {
  BATCH_ID,
  entry,
  ENTRY_ID,
  GROUP_ID,
  INSTANCE_ID,
  item,
  ITEM2_ID,
  ITEM3_ID,
  ITEM_ID,
  PARTICIPANT_ID,
  REQUEST_ID,
  REVISION_ID,
  screen,
} from './support/entry-pages.tsx'

// What became of a claim, told in its drawer.

// whatever a case did to the window, the next one starts on the phone
afterEach(() => page.viewport(414, 896))

describe('the account of a claim', () => {
  // Read by the claim (ruling of 2026-09-26): the question counts its claims
  // with news, the claim wears its own mark, and only opening that claim
  // reads it - opening the question it sits under reads nothing.
  it('wears the marks until its owner opens the claim itself', async () => {
    // wide, so the structure stands beside the question
    await page.viewport(1280, 800)
    const looked = vi.fn((_: { params: { entryId: string } }) =>
      Effect.succeed({ ok: true as const }),
    )
    const second = item({ id: ITEM2_ID, title: '献血加分', sortOrder: 1, maxEntries: 3 })
    const third = item({ id: ITEM3_ID, title: '志愿服务', sortOrder: 2 })
    const OTHER_ID = '33333333-3333-4333-8333-333333333334'
    const told = entry({
      itemId: ITEM2_ID,
      status: 'approved',
      currentRevision: { ...entry().currentRevision!, payload: { summary: '无偿献血 400 毫升' } },
    })
    const quiet = entry({
      id: OTHER_ID,
      itemId: ITEM2_ID,
      status: 'in_review',
      currentRevision: { ...entry().currentRevision!, payload: { summary: '成分献血一次' } },
    })
    await screen(
      {
        listItems: () =>
          Effect.succeed({ items: [item(), second, third], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [told, quiet],
            nextCursor: null,
            attention: { unreadEntryIds: [ENTRY_ID] },
          }),
        markMyEntryRead: looked,
      },
      `/assessment/batches/${BATCH_ID}/my-entries`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    await expect.element(page.getByRole('heading', { name: '退役复学' })).toBeVisible()
    // the question with news counts its claims holding it, apart from the
    // dot that says where the question stands
    const railRow = () => document.querySelector(`[data-rail-row="${ITEM2_ID}"]`)!
    const count = () => railRow().querySelector('[data-testid="unread-mark"]')
    await expect.poll(() => count()?.getAttribute('data-count')).toBe('1')
    const standing = railRow().querySelector('[data-dot]')?.getAttribute('data-dot')

    // opening the question reads nothing: the claim with news says which it is
    await userEvent.click(railRow())
    await expect.element(page.getByRole('heading', { name: '献血加分' })).toBeVisible()
    const claimRow = (id: string) =>
      document.querySelector(`[data-testid="claim-row"][data-entry="${id}"]`)
    await expect.poll(() => claimRow(ENTRY_ID)?.getAttribute('data-unread')).toBe('true')
    expect(claimRow(OTHER_ID)?.hasAttribute('data-unread')).toBe(false)
    expect(looked).not.toHaveBeenCalled()
    expect(count()?.getAttribute('data-count')).toBe('1')

    // opening the claim reads it, once, and that claim alone. Pressed by
    // what it says, not by the name its row reads out: that name follows the
    // row's shape, which the pane settles by its own width, and a press
    // aimed at the name of one shape waits forever for a row in the other
    await page.getByTestId('claim-row').filter({ hasText: '无偿献血 400 毫升' }).click()
    await vi.waitFor(() => expect(looked).toHaveBeenCalledOnce())
    expect(looked.mock.calls[0]![0].params.entryId).toBe(ENTRY_ID)
    await expect.poll(() => count()).toBeNull()
    expect(claimRow(ENTRY_ID)?.hasAttribute('data-unread')).toBe(false)
    // the question still stands where it stood
    expect(railRow().querySelector('[data-dot]')?.getAttribute('data-dot')).toBe(standing)
    await page.viewport(414, 896)
  })

  // A long field name in the account is read whole: beside its value where
  // there is room, wrapping past a limit rather than cut off with "…", and
  // over its value on a phone.
  const LONG = '前三学年平均学分绩（含辅修与第二专业课程）'
  const accountWithLongName = async () => {
    const form = {
      fields: [
        { key: 'gpa', type: 'text', label: LONG, required: true },
        { key: 'rank', type: 'text', label: '排名', required: true },
      ],
    }
    const long = item({ currentRevision: { ...item().currentRevision!, formConfig: form } })
    const filed = entry({
      status: 'approved',
      currentRevision: { ...entry().currentRevision!, payload: { gpa: '98.2', rank: '6' } },
    })
    await screen(
      {
        listItems: () => Effect.succeed({ items: [long], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [filed],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
        getEntryHistory: () =>
          Effect.succeed({
            entry: filed,
            events: [],
            revisions: [
              {
                id: REVISION_ID,
                revisionNo: 1,
                itemRevisionId: REVISION_ID,
                payload: { gpa: '98.2', rank: '6' },
                note: null,
                source: 'self',
                actorId: PARTICIPANT_ID,
                subjectId: PARTICIPANT_ID,
                attachments: [],
                createdAt: '2026-03-02T00:00:00.000Z',
                formConfig: form,
              },
            ],
            rounds: [],
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}&detail=${ENTRY_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )
    await page.getByRole('button', { name: /审核记录/ }).click()
    await vi.waitFor(() =>
      expect(
        page
          .getByText(LONG)
          .elements()
          .some((one) => one.tagName === 'DT'),
      ).toBe(true),
    )
    const term = page
      .getByText(LONG)
      .elements()
      .find((one) => one.tagName === 'DT')!
    return { term, value: term.nextElementSibling! }
  }

  it('reads a long field name in the account whole, beside its value at a desk', async () => {
    await page.viewport(1440, 900)
    const { term, value } = await accountWithLongName()
    // nothing clipped: the whole name is drawn, over more than one line
    expect(term.scrollWidth).toBeLessThanOrEqual(term.clientWidth)
    expect(getComputedStyle(term).textOverflow).not.toBe('ellipsis')
    const line = parseFloat(getComputedStyle(term).lineHeight)
    expect(term.getBoundingClientRect().height).toBeGreaterThan(line * 1.5)
    // and its value stands beside it
    expect(value.getBoundingClientRect().left).toBeGreaterThan(term.getBoundingClientRect().right)
  })

  it('stands a long field name in the account over its value on a phone', async () => {
    await page.viewport(390, 844)
    const { term, value } = await accountWithLongName()
    expect(term.scrollWidth).toBeLessThanOrEqual(term.clientWidth)
    expect(value.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      term.getBoundingClientRect().bottom - 1,
    )
  })

  it('shows the whole account, with the reviewer’s advice read-only', async () => {
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [
              entry({
                status: 'rejected',
                capabilities: {
                  edit: { state: 'available' as const, reason: null },
                  submit: { state: 'available' as const, reason: null },
                  withdraw: { state: 'hidden' as const, reason: null },
                  appeal: { state: 'hidden' as const, reason: null },
                  abandon: { state: 'hidden' as const, reason: null },
                },
              }),
            ],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
        getEntryHistory: () =>
          Effect.succeed({
            entry: entry({ status: 'rejected' }),
            events: [],
            revisions: [
              {
                id: REVISION_ID,
                revisionNo: 1,
                itemRevisionId: REVISION_ID,
                payload: { summary: '入伍经历' },
                note: null,
                source: 'self',
                actorId: PARTICIPANT_ID,
                subjectId: PARTICIPANT_ID,
                attachments: [],
                createdAt: '2026-03-02T00:00:00.000Z',
              },
            ],
            rounds: [
              {
                id: INSTANCE_ID,
                roundNo: 1,
                state: 'completed',
                outcome: 'rejected',
                revisionId: REVISION_ID,
                origin: 'initial',
                supersedesInstanceId: null,
                appealedInstanceId: null,
                submittedAt: '2026-03-03T00:00:00.000Z',
                completedAt: '2026-03-04T00:00:00.000Z',
                events: [
                  {
                    kind: 'submitted',
                    actorId: PARTICIPANT_ID,
                    comment: null,
                    suggestedPayload: null,
                    at: '2026-03-03T00:00:00.000Z',
                  },
                  {
                    kind: 'rejected',
                    actorId: null,
                    comment: '证明日期与填报不符，请核对。',
                    suggestedPayload: { summary: '建议补充退役日期' },
                    at: '2026-03-04T00:00:00.000Z',
                  },
                ],
                supplements: [],
              },
            ],
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    await page.getByRole('button', { name: /2024 年入伍/ }).click()
    await page.getByRole('button', { name: /审核记录/ }).click()
    // the reviewer's own words, which the fixture supplied
    await expect.element(page.getByText('证明日期与填报不符，请核对。')).toBeVisible()
    // the account holds the version and the decision, whatever each of them
    // is phrased as - and the advice is part of the decision's own node, not
    // a second thing that happened
    const nodes = page.getByTestId('trail-node').elements()
    const kinds = nodes.map((node) => node.getAttribute('data-kind'))
    expect(kinds).toContain('version')
    expect(kinds).toContain('act')
    const advice = page.getByTestId('trail-suggestion').elements()[0]
    expect(advice).toBeDefined()
    expect(advice!.closest('[data-testid="trail-node"]')?.getAttribute('data-kind')).toBe('act')
    // Advice is read, never applied - the frozen decision, guarded on the
    // structure rather than on a word. What the decision forbids is a
    // control that puts the advice into the claim, so what is asserted is
    // that the block carrying the advice offers nothing to press at all.
    expect(advice!.querySelectorAll('button, [role="button"], input')).toHaveLength(0)
    // and it is the advice: the reviewer's words are inside that node
    expect(advice!.textContent).toContain('建议补充退役日期')
  })

  // What one act determined is read under that act. A determination used to
  // stand as a line of its own beside the approval that made it, which read
  // as two things happening, and an administrator's correction and the
  // approval it replaced were then four lines for two acts.
  it('tells each determination under the act that made it, and one act once', async () => {
    const level = (value: string, over: Record<string, unknown>) => ({
      source: 'review',
      entryRevisionId: REVISION_ID,
      fields: [
        {
          id: 'rec-level',
          schema: {
            type: 'string',
            enum: ['school', 'province'],
            title: '认定级别',
            'x-qualy-enumLabels': { school: '校级', province: '省级' },
          },
        },
      ],
      values: { 'rec-level': value },
      actorName: '王老师',
      byPanel: false,
      reviewInstanceId: null,
      reviewEventId: null,
      ...over,
    })
    const standing = entry({ status: 'approved', currentReviewInstanceId: INSTANCE_ID })
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [standing],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
        getEntryHistory: () =>
          Effect.succeed({
            reviewersShown: true,
            entry: standing,
            revisions: [
              {
                id: REVISION_ID,
                revisionNo: 1,
                itemRevisionId: REVISION_ID,
                payload: { summary: '入伍经历' },
                note: null,
                source: 'self',
                actorId: PARTICIPANT_ID,
                subjectId: PARTICIPANT_ID,
                attachments: [],
                createdAt: '2026-03-02T00:00:00.000Z',
              },
            ],
            rounds: [
              {
                id: INSTANCE_ID,
                roundNo: 1,
                state: 'completed',
                outcome: 'approved',
                revisionId: REVISION_ID,
                origin: 'initial',
                supersedesInstanceId: null,
                appealedInstanceId: null,
                submittedAt: '2026-03-03T00:00:00.000Z',
                completedAt: '2026-03-04T00:00:00.000Z',
                events: [
                  {
                    id: 'event-submit',
                    kind: 'submitted',
                    actorId: PARTICIPANT_ID,
                    actorName: null,
                    byRound: false,
                    reason: null,
                    comment: null,
                    suggestedPayload: null,
                    at: '2026-03-03T00:00:00.000Z',
                  },
                  {
                    id: 'event-approve',
                    kind: 'approved',
                    actorId: 'teacher',
                    actorName: '王老师',
                    byRound: false,
                    reason: null,
                    comment: null,
                    suggestedPayload: null,
                    at: '2026-03-04T00:00:00.000Z',
                  },
                ],
                supplements: [],
              },
            ],
            // the administrator's correction, on the claim's own log
            events: [
              {
                kind: 'recognition-corrected',
                actorId: 'admin',
                actorName: '赵主任',
                reason: '级别认定有误',
                at: '2026-03-06T00:00:00.000Z',
              },
            ],
            recognitions: [
              level('school', {
                id: 'recognition-first',
                createdAt: '2026-03-04T00:00:00.000Z',
                reviewInstanceId: INSTANCE_ID,
                reviewEventId: 'event-approve',
              }),
              level('province', {
                id: 'recognition-corrected',
                source: 'redetermination',
                actorName: '赵主任',
                createdAt: '2026-03-06T00:00:00.000Z',
              }),
            ],
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )
    await page.getByTestId('claim-row').first().click()
    await page.getByRole('button', { name: /审核记录/ }).click()
    await expect.element(page.getByTestId('history-recognition').first()).toBeVisible()
    const determined = page.getByTestId('history-recognition').elements()
    const nodeOf = (id: string) =>
      determined
        .find((one) => one.getAttribute('data-recognition-id') === id)
        ?.closest('[data-testid="trail-node"]')
    // both are part of an act's own node, and neither has a node to itself
    expect(determined).toHaveLength(2)
    expect(nodeOf('recognition-first')?.getAttribute('data-kind')).toBe('act')
    expect(nodeOf('recognition-corrected')?.getAttribute('data-kind')).toBe('act')
    expect(nodeOf('recognition-first')).not.toBe(nodeOf('recognition-corrected'))
    // what the round's approval determined, then what the correction made it
    expect(nodeOf('recognition-first')?.textContent).toContain('王老师')
    expect(nodeOf('recognition-first')?.textContent).toContain('校级')
    expect(nodeOf('recognition-corrected')?.textContent).toContain('赵主任')
    expect(nodeOf('recognition-corrected')?.textContent).toContain('省级')
    const kinds = page
      .getByTestId('trail-node')
      .elements()
      .map((node) => node.getAttribute('data-kind'))
    expect(kinds).not.toContain('recognition')
    // the submission, the approval and the correction: three acts, three lines
    expect(kinds.filter((kind) => kind === 'act')).toHaveLength(3)
  })

  // Withdrawing writes the act twice: once as the round's closing event and
  // once on the claim's own log for the activity feed. The account is read
  // by a person, and one act is one line.
  it('tells a withdrawal once though the round and the claim both logged it', async () => {
    const withdrawn = entry({ status: 'draft', currentReviewInstanceId: INSTANCE_ID })
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [withdrawn],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
        getEntryHistory: () =>
          Effect.succeed({
            reviewersShown: true,
            entry: withdrawn,
            revisions: [],
            rounds: [
              {
                id: INSTANCE_ID,
                roundNo: 1,
                state: 'completed',
                outcome: 'cancelled',
                revisionId: REVISION_ID,
                origin: 'initial',
                supersedesInstanceId: null,
                appealedInstanceId: null,
                submittedAt: '2026-03-03T00:00:00.000Z',
                completedAt: '2026-03-04T00:00:00.000Z',
                events: [
                  {
                    id: 'event-submit',
                    kind: 'submitted',
                    actorId: PARTICIPANT_ID,
                    actorName: null,
                    byRound: false,
                    reason: null,
                    comment: null,
                    suggestedPayload: null,
                    at: '2026-03-03T00:00:00.000Z',
                  },
                  {
                    id: 'event-cancel',
                    kind: 'cancelled-by-submitter',
                    actorId: PARTICIPANT_ID,
                    actorName: null,
                    byRound: false,
                    reason: null,
                    comment: null,
                    suggestedPayload: null,
                    at: '2026-03-04T00:00:00.000Z',
                  },
                ],
                supplements: [],
              },
            ],
            events: [
              {
                kind: 'withdrawn-by-submitter',
                actorId: PARTICIPANT_ID,
                actorName: null,
                reason: null,
                at: '2026-03-04T00:00:00.000Z',
              },
            ],
            recognitions: [],
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )
    await page.getByTestId('claim-row').first().click()
    await page.getByRole('button', { name: /审核记录/ }).click()
    await expect.element(page.getByTestId('trail-round')).toBeVisible()
    const nodes = page.getByTestId('trail-node').elements()
    // the submission and the withdrawal, both inside the round they belong to
    expect(nodes).toHaveLength(2)
    expect(nodes.every((node) => node.closest('[data-testid="trail-round"]') !== null)).toBe(true)
  })

  // The head of the drawer says where the claim stands as one statement, and
  // why it is waiting is part of that statement rather than a notice beside it.
  it('says where a returned claim stands, with why inside the same card', async () => {
    const returned = entry({
      status: 'needs_revision',
      currentReviewInstanceId: INSTANCE_ID,
      reviseBy: null,
      refusal: {
        kind: 'returned',
        reason: '申报信息不完整',
        comment: '请补充退役日期。',
        suggestedPayload: null,
        actorName: '王老师',
        at: '2026-03-04T00:00:00.000Z',
      },
    })
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [returned],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
        getEntryHistory: () =>
          Effect.succeed({
            reviewersShown: true,
            entry: returned,
            revisions: [],
            events: [],
            rounds: [],
            recognitions: [],
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )
    await page.getByTestId('claim-row').first().click()
    const status = page.getByTestId('entry-status')
    await expect.element(status).toHaveAttribute('data-status', 'returned')
    // and says what that means for the score in a sentence, not just a word
    await expect.element(status.getByTestId('entry-status-detail')).toBeVisible()
    await expect.element(status.getByTestId('entry-refusal')).toMatchTextContent('请补充退役日期。')
    // nothing stands determined, and no round is open to say whose hands it is in
    await expect.element(status).toHaveAttribute('data-state', 'none')
    expect(status.getByTestId('entry-recognized').elements()).toHaveLength(0)
    expect(status.getByTestId('review-tracking').elements()).toHaveLength(0)
  })

  it('reads a claim back against the form it was filed under', async () => {
    const MOVED = '77777777-7777-4777-8777-777777777777'
    // the question was edited after this was filed: the field it asked for
    // is gone, and a different one took its place
    const moved = item({
      currentRevision: {
        id: MOVED,
        revisionNo: 2,
        entryChannels: ['participant'] as const,
        formConfig: {
          fields: [{ key: 'unit', type: 'text', label: '所在部队', required: true }],
        },
        scoringConfig: {},
        reviewPolicy: {},
        displayConfig: null,
        reason: null,
        createdAt: '2026-04-01T00:00:00.000Z',
      },
    })
    await screen(
      {
        listItems: () => Effect.succeed({ items: [moved], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [entry()],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
        getEntryHistory: () =>
          Effect.succeed({
            entry: entry(),
            events: [],
            rounds: [],
            revisions: [
              {
                id: REVISION_ID,
                revisionNo: 1,
                itemRevisionId: REVISION_ID,
                payload: { summary: '2024 年入伍，2026 年退役复学' },
                note: null,
                source: 'self',
                actorId: PARTICIPANT_ID,
                subjectId: PARTICIPANT_ID,
                attachments: [],
                createdAt: '2026-03-02T00:00:00.000Z',
                formConfig: {
                  fields: [{ key: 'summary', type: 'text', label: '事项说明', required: true }],
                },
              },
            ],
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    // by the row rather than by its words: the summary line is drawn from
    // the question as it stands today, and this question no longer asks for
    // the field the summary used to name
    await page.getByTestId('claim-row').first().click()
    const sheet = page.getByRole('dialog')
    await expect.element(sheet).toBeVisible()
    // what was actually written, under the words it was asked for
    await vi.waitFor(() => {
      const words = (sheet.element() as HTMLElement).textContent ?? ''
      if (!words.includes('事项说明')) throw new Error('not read back yet')
    })
    const words = (sheet.element() as HTMLElement).textContent ?? ''
    expect(words).toContain('2024 年入伍')
    // and nothing from the form nobody was ever asked
    expect(words).not.toContain('所在部队')
  })

  // A judge whose name the phase withholds is still a judge: the trail keeps
  // every step it walked, and says a reviewer took each one (§32.85). Reading
  // a nameless approval as a sitting's unanimous verdict invented a procedure
  // that never ran.
  it('keeps every step of a trail whose reviewers are not named', async () => {
    const round = (kind: string, at: string, byRound: boolean) => ({
      kind,
      actorId: null,
      actorName: null,
      byRound,
      reason: null,
      comment: null,
      suggestedPayload: null,
      at,
    })
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [entry({ status: 'approved' })],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
        getEntryHistory: () =>
          Effect.succeed({
            reviewersShown: false,
            entry: entry({ status: 'approved' }),
            events: [],
            revisions: [],
            rounds: [
              {
                id: 'r1',
                roundNo: 1,
                state: 'completed',
                outcome: 'approved',
                revisionId: REVISION_ID,
                origin: 'initial',
                supersedesInstanceId: null,
                appealedInstanceId: null,
                appealedRecognitionId: null,
                submittedAt: '2026-03-02T00:00:00.000Z',
                completedAt: '2026-03-04T00:00:00.000Z',
                supplements: [],
                events: [
                  round('approved', '2026-03-02T01:00:00.000Z', false),
                  round('approved', '2026-03-03T01:00:00.000Z', false),
                  round('approved', '2026-03-04T01:00:00.000Z', false),
                ],
              },
            ],
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )
    await page.getByTestId('claim-row').first().click()
    const sheet = page.getByRole('dialog')
    await expect.element(sheet).toBeVisible()
    await page.getByRole('button', { name: /审核记录/ }).click()
    await vi.waitFor(() => {
      const words = (sheet.element() as HTMLElement).textContent ?? ''
      if (!words.includes('审核人员')) throw new Error('the trail has not landed yet')
    })
    const words = (sheet.element() as HTMLElement).textContent ?? ''
    // all three steps are there, and none of them is called a sitting
    expect(words.split('审核人员').length - 1).toBeGreaterThanOrEqual(3)
    expect(words).not.toContain('一致同意')
    expect(words).not.toContain('复核环节')
  })

  // An appeal leaves the claim standing where it stood (§32.21), so its
  // status still reads `approved` all the way through one. What must not
  // happen is the card saying the argument is over while it is being had -
  // and offering to start it again. Both came from reading the standing off
  // the status alone; the open round is a separate fact and says so.
  it('says a claim is under appeal while it is, and refuses a second one', async () => {
    const appealed = entry({
      status: 'approved',
      currentReviewInstanceId: 'ri-2',
      reviseBy: null,
      openRound: { origin: 'appeal' },
      capabilities: {
        edit: { state: 'hidden' as const, reason: null },
        submit: { state: 'hidden' as const, reason: null },
        withdraw: { state: 'hidden' as const, reason: null },
        appeal: { state: 'blocked' as const, reason: 'review-already-open' },
        abandon: { state: 'hidden' as const, reason: null },
      },
    })
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [appealed],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
        getEntryHistory: () =>
          Effect.succeed({
            reviewersShown: false,
            entry: appealed,
            events: [],
            revisions: [],
            rounds: [],
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )
    // the standing itself, not the word for it
    await vi.waitFor(() => {
      const chip = document.querySelector('[data-testid="entry-standing"]')
      if (chip === null) throw new Error('the row has not landed yet')
      expect(chip.getAttribute('data-entry-standing')).toBe('contested')
      expect(chip.getAttribute('data-open-round')).toBe('appeal')
    })
    await page.getByTestId('claim-row').first().click()
    await expect.element(page.getByRole('dialog')).toBeVisible()
    // a press that would answer "still under review" is not a press
    // the press is still drawn, with its reason, and cannot be taken: a
    // vanished button reads as a broken page. Counted, so a change that
    // removes it altogether does not pass this by having nothing to check.
    const again = page.getByRole('button', { name: '申诉', exact: true }).elements()
    expect(again).toHaveLength(1)
    expect(again[0]).toBeDisabled()
  })

  // What the claim was finally recognised as, which is what the score is
  // worked out from. Whose determination it was is the phase's to open
  // (§32.85), and the server sends no name when it is shut.
  it('reads back what the claim was recognised as, without naming who unless it may', async () => {
    const withStanding = (actorName: string | null) =>
      entry({
        status: 'approved',
        recognition: {
          id: 'rec-1',
          source: 'review' as const,
          entryRevisionId: REVISION_ID,
          fields: [
            {
              id: 'rec-level',
              schema: {
                type: 'string',
                enum: ['school', 'province'],
                title: '认定级别',
                'x-qualy-enumLabels': { school: '校级', province: '省级' },
              },
            },
            { id: 'rec-hours', schema: { type: 'number', title: '认定时长' } },
          ],
          values: { 'rec-level': 'province', 'rec-hours': 12 },
          createdAt: '2026-04-02T02:30:00.000Z',
          actorName,
          byPanel: false,
        },
      })
    const show = (actorName: string | null) =>
      screen(
        {
          listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
          listMyEntries: () =>
            Effect.succeed({
              participantId: PARTICIPANT_ID,
              entries: [withStanding(actorName)],
              nextCursor: null,
              attention: { unreadEntryIds: [] },
            }),
          getEntryHistory: () =>
            Effect.succeed({
              entry: withStanding(actorName),
              events: [],
              rounds: [],
              revisions: [],
            }),
        },
        `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
        [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
      )

    await show(null)
    await page.getByTestId('claim-row').first().click()
    await expect.element(page.getByTestId('entry-recognized')).toBeVisible()
    const said = () =>
      (document.querySelector('[data-testid="entry-recognized"]') as HTMLElement).textContent ?? ''
    // the values in the words of the version that judged them, not the ids
    expect(said()).toContain('认定级别')
    expect(said()).toContain('省级')
    expect(said()).toContain('12')
    expect(said()).not.toContain('rec-level')
    expect(said()).not.toContain('李老师')
  })

  it('shows the question\u2019s routes by step name, and never who holds them', async () => {
    await screen(
      {
        listItems: () =>
          Effect.succeed({
            items: [
              item({
                currentRevision: {
                  ...item().currentRevision!,
                  reviewPolicy: {
                    normal: {
                      stages: [
                        { id: 'n1', label: '班委初审', selector: {}, quorum: { type: 'any' } },
                        { id: 'n2', label: '专业复审', selector: {}, quorum: { type: 'any' } },
                      ],
                    },
                    escalation: {
                      stages: [
                        { id: 'd1', label: '年级合议', selector: {}, quorum: { type: 'all' } },
                        { id: 'd2', selector: {}, quorum: { type: 'any' } },
                      ],
                    },
                  },
                },
              }),
            ],
            capabilities: { canManage: false },
          }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    // on a phone the question's requirements come up in a sheet
    await page.getByTestId('requirements-key').click()
    const block = page.getByTestId('question-chain')
    await expect.element(block).toBeVisible()
    // step names the administrator gave, in route order; the unnamed step
    // falls back to its number - and nothing names a level or a role
    const steps = (route: string) =>
      [...block.element().querySelectorAll(`[data-route="${route}"] li`)].map((one) =>
        one.textContent?.trim(),
      )
    expect(steps('normal')).toEqual(['班委初审', '专业复审'])
    expect(steps('escalation')).toEqual(['年级合议', zhCN['entry_flowStep'].replace('{n}', '2')])
  })

  it('tells each round as its own section, its end and beginning said out loud', async () => {
    const ROUND_4 = '88888888-8888-4888-8888-888888888884'
    const ROUND_5 = '88888888-8888-4888-8888-888888888885'
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [
              entry({
                status: 'in_review',
                capabilities: {
                  edit: { state: 'hidden' as const, reason: null },
                  submit: { state: 'hidden' as const, reason: null },
                  withdraw: { state: 'available' as const, reason: null },
                  appeal: { state: 'hidden' as const, reason: null },
                  abandon: { state: 'hidden' as const, reason: null },
                },
              }),
            ],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
        getEntryHistory: () =>
          Effect.succeed({
            entry: entry({ status: 'in_review' }),
            events: [],
            revisions: [
              {
                id: REVISION_ID,
                revisionNo: 1,
                itemRevisionId: REVISION_ID,
                payload: { summary: '入伍经历' },
                note: null,
                source: 'self',
                actorId: PARTICIPANT_ID,
                subjectId: PARTICIPANT_ID,
                attachments: [],
                createdAt: '2026-08-20T14:06:00.000Z',
              },
            ],
            rounds: [
              {
                id: ROUND_4,
                roundNo: 1,
                state: 'completed',
                outcome: 'superseded',
                revisionId: REVISION_ID,
                origin: 'initial',
                supersedesInstanceId: null,
                appealedInstanceId: null,
                submittedAt: '2026-08-20T14:06:18.000Z',
                completedAt: '2026-08-20T15:49:37.000Z',
                events: [
                  {
                    kind: 'submitted',
                    actorId: PARTICIPANT_ID,
                    actorName: null,
                    reason: null,
                    comment: null,
                    suggestedPayload: null,
                    at: '2026-08-20T14:06:18.000Z',
                  },
                  {
                    kind: 'rerouted',
                    actorId: null,
                    actorName: null,
                    reason: null,
                    comment: '改流程',
                    suggestedPayload: null,
                    at: '2026-08-20T15:49:37.000Z',
                  },
                ],
                supplements: [],
              },
              {
                id: ROUND_5,
                roundNo: 2,
                state: 'active',
                outcome: null,
                revisionId: REVISION_ID,
                origin: 'reroute',
                supersedesInstanceId: ROUND_4,
                appealedInstanceId: null,
                // the same instant the old round ended: the very tie that
                // used to draw round 4 above round 5
                submittedAt: '2026-08-20T15:49:37.000Z',
                completedAt: null,
                events: [],
                supplements: [],
              },
            ],
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    await page.getByRole('button', { name: /2024 年入伍/ }).click()
    await page.getByRole('button', { name: /审核记录/ }).click()
    await expect.element(page.getByTestId('trail-round').first()).toBeVisible()

    // rounds are sections, newest first - and the same-instant tie between
    // the round a re-route ended and the one it opened goes to the newer
    const sections = page.getByTestId('trail-round').elements()
    expect(sections.map((one) => one.getAttribute('data-round-no'))).toEqual(['2', '1'])
    expect(sections.map((one) => one.getAttribute('data-standing'))).toEqual(['ongoing', 'ended'])

    // the new round opens with the handover, marked as this round beginning
    const opener = sections[0]!.querySelector('[data-testid="trail-node"]')
    expect(opener?.getAttribute('data-kind')).toBe('transition')
    expect(opener?.querySelector('[data-testid="round-mark"]')?.getAttribute('data-mark')).toBe(
      'started',
    )

    // the old round's top says it ended; its foot says how it began
    const oldNodes = [...sections[1]!.querySelectorAll('[data-testid="trail-node"]')]
    expect(
      oldNodes[0]?.querySelector('[data-testid="round-mark"]')?.getAttribute('data-mark'),
    ).toBe('ended')
    expect(
      oldNodes[oldNodes.length - 1]
        ?.querySelector('[data-testid="round-mark"]')
        ?.getAttribute('data-mark'),
    ).toBe('started')
  })

  // What an appeal did to the result is the system's word (ruling of
  // 2026-09-25): the round's heading carries it, never the reviewer's.
  it('heads an appeal with what it did to the result', async () => {
    const DECIDED = '88888888-8888-4888-8888-888888888886'
    const APPEAL = '88888888-8888-4888-8888-888888888887'
    const round = (over: Record<string, unknown>) => ({
      state: 'completed',
      revisionId: REVISION_ID,
      supersedesInstanceId: null,
      appealedInstanceId: null,
      appealedRecognitionId: null,
      effect: null,
      submittedAt: '2026-08-20T14:06:18.000Z',
      completedAt: '2026-08-20T15:49:37.000Z',
      events: [],
      supplements: [],
      ...over,
    })
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [entry({ status: 'rejected' })],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
        getEntryHistory: () =>
          Effect.succeed({
            entry: entry({ status: 'rejected' }),
            events: [],
            revisions: [
              {
                id: REVISION_ID,
                revisionNo: 1,
                itemRevisionId: REVISION_ID,
                payload: { summary: '入伍经历' },
                note: null,
                source: 'self',
                actorId: PARTICIPANT_ID,
                subjectId: PARTICIPANT_ID,
                attachments: [],
                createdAt: '2026-08-20T14:00:00.000Z',
              },
            ],
            rounds: [
              round({ id: DECIDED, roundNo: 1, outcome: 'approved', origin: 'initial' }),
              round({
                id: APPEAL,
                roundNo: 2,
                outcome: 'rejected',
                origin: 'appeal',
                appealedInstanceId: DECIDED,
                effect: 'revoked',
                submittedAt: '2026-08-21T09:00:00.000Z',
                completedAt: '2026-08-21T10:00:00.000Z',
              }),
            ],
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    await page.getByRole('button', { name: /2024 年入伍/ }).click()
    await page.getByRole('button', { name: /审核记录/ }).click()
    await expect.element(page.getByTestId('trail-round').first()).toBeVisible()
    const sections = page.getByTestId('trail-round').elements()
    expect(sections[0]?.getAttribute('data-round-no')).toBe('2')
    expect(sections[0]?.querySelector('[data-effect]')?.getAttribute('data-effect')).toBe('revoked')
    // a first look revisited nothing, and says only that it ended
    expect(sections[1]?.querySelector('[data-effect]')).toBeNull()
  })

  it('puts the reviewer’s request on the claim, and both halves of it in the account', async () => {
    const asked = {
      requestId: REQUEST_ID,
      instanceId: INSTANCE_ID,
      requestNo: 1,
      instructions: '献血证只拍到正面，请补充盖章那一面。',
      requirements: [
        { key: 'f1', label: '献血证盖章面', kind: 'file' as const, required: true },
        { key: 'f2', label: '机构全称', kind: 'text' as const, required: true },
      ],
      requestedByName: '王敏',
      requestedAt: '2026-03-05T00:00:00.000Z',
      dueAt: null,
    }
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [
              entry({
                status: 'in_review',
                currentReviewInstanceId: INSTANCE_ID,
                reviseBy: null,
                supplement: asked,
                capabilities: {
                  edit: { state: 'hidden' as const, reason: null },
                  submit: { state: 'hidden' as const, reason: null },
                  withdraw: { state: 'hidden' as const, reason: null },
                  appeal: { state: 'hidden' as const, reason: null },
                  abandon: { state: 'hidden' as const, reason: null },
                },
              }),
            ],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
        getEntryHistory: () =>
          Effect.succeed({
            entry: entry({ status: 'in_review' }),
            events: [],
            revisions: [
              {
                id: REVISION_ID,
                revisionNo: 1,
                itemRevisionId: REVISION_ID,
                payload: { summary: '入伍经历' },
                note: null,
                source: 'self',
                actorId: PARTICIPANT_ID,
                subjectId: PARTICIPANT_ID,
                attachments: [],
                createdAt: '2026-03-02T00:00:00.000Z',
              },
            ],
            rounds: [
              {
                id: INSTANCE_ID,
                roundNo: 1,
                state: 'active',
                outcome: null,
                revisionId: REVISION_ID,
                submittedAt: '2026-03-03T00:00:00.000Z',
                completedAt: null,
                events: [],
                supplements: [
                  {
                    id: REQUEST_ID,
                    requestNo: 1,
                    status: 'answered',
                    instructions: asked.instructions,
                    requirements: asked.requirements,
                    requestedBy: PARTICIPANT_ID,
                    requestedByName: '王敏',
                    requestedAt: asked.requestedAt,
                    dueAt: null,
                    answeredAt: '2026-03-06T00:00:00.000Z',
                    cancelledAt: null,
                    response: {
                      payload: { f2: '市中心血站城东采血点' },
                      attachments: [],
                      respondedAt: '2026-03-06T00:00:00.000Z',
                    },
                  },
                ],
              },
            ],
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    // the status the row wears is the one that is waiting on the reader
    await expect
      .element(page.getByTestId('entry-standing').first())
      .toHaveAttribute('data-entry-standing', 'awaiting_supplement')

    // the ask itself, in the reviewer's own words with every piece named,
    // waits in the drawer behind the claim's own row
    await page.getByRole('button', { name: /2024 年入伍/ }).click()
    await expect.element(page.getByTestId('supplement-ask')).toBeVisible()
    await expect
      .element(page.getByText('献血证只拍到正面，请补充盖章那一面。').first())
      .toBeVisible()
    await expect.element(page.getByText('献血证盖章面').first()).toBeVisible()

    // and the account carries the ask and the answer as two moments
    await page.getByRole('button', { name: /审核记录/ }).click()
    const kinds = async () => {
      await expect.element(page.getByTestId('trail-node').first()).toBeVisible()
      return page
        .getByTestId('trail-node')
        .elements()
        .map((node) => node.getAttribute('data-kind'))
    }
    expect(await kinds()).toEqual(expect.arrayContaining(['ask', 'answer', 'version']))
    // what was actually supplied, in the words the fixture gave it
    await expect.element(page.getByText('市中心血站城东采血点')).toBeVisible()
  })
})

describe('reading one’s standing', () => {
  it('shows the total, each group, and why a line does not count', async () => {
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        getMyResult: () =>
          Effect.succeed({
            mode: 'provisional' as const,
            total: '2.00',
            groups: [
              {
                groupId: GROUP_ID,
                parentGroupId: null,
                depth: 0,
                name: '文体',
                itemsTotal: '3.00',
                childrenTotal: '0',
                raw: '3.00',
                final: '2.00',
                cap: '2.00',
                floor: null,
              },
            ],
            lines: [
              {
                lineId: `entry:${ENTRY_ID}`,
                kind: 'entry' as const,
                label: '退役复学',
                value: '3.00',
                itemId: ITEM_ID,
              },
              {
                lineId: `grp:${GROUP_ID}:cap`,
                kind: 'group-adjustment' as const,
                label: '文体',
                value: '-1.00',
              },
            ],
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-result`,
      [{ path: '/assessment/batches/:batchId/my-result', element: <MyResultPage /> }],
    )

    // At a desk, where the ledger draws all three of its figures: on a phone
    // the two a group is made OF are not drawn at all, since the figure
    // beside the name already says what the group came to.
    await page.viewport(1280, 800)
    // the ledger speaks with two decimals throughout
    await expect.element(page.getByText('2.00', { exact: true }).first()).toBeVisible()
    await expect.element(page.getByTestId('result-total')).toHaveAttribute('data-total', '2.00')
    await expect.element(page.getByText('3.00', { exact: true }).first()).toBeVisible()
    // the limit is one line, worded from the group's own figures
    await expect.element(page.getByTestId('group-adjustment')).toBeVisible()
    await expect.element(page.getByText('-1.00', { exact: true })).toBeVisible()
  })
})

// The facts under a claim's name wrap on a phone. A divider between two of
// them belongs to neither line once they part: none may end a line, and
// none may start one.
describe('the head of a claim’s drawer', () => {
  it('never leaves a divider at the start or the end of a line', async () => {
    await page.viewport(390, 844)
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [entry({ status: 'approved' })],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}&detail=${ENTRY_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )

    await expect.element(page.getByRole('dialog')).toBeVisible()
    await expect.poll(() => document.querySelectorAll('[data-head-fact]').length).toBe(3)
    const facts = [...document.querySelectorAll<HTMLElement>('[data-head-fact]')]
    const clip = facts[0]!.parentElement!.parentElement!.getBoundingClientRect()
    const boxes = facts.map((fact) => fact.getBoundingClientRect())
    // the case proves nothing unless the facts do wrap at this width
    expect(new Set(boxes.map((box) => Math.round(box.top))).size).toBeGreaterThan(1)
    facts.forEach((fact, at) => {
      const rule = fact.firstElementChild!.getBoundingClientRect()
      const leads = !boxes.some(
        (other, index) =>
          index !== at && Math.abs(other.top - boxes[at]!.top) < 2 && other.right <= rule.left,
      )
      // a fact that starts a line keeps its divider outside what is seen
      if (leads) expect(rule.right, fact.dataset['headFact']).toBeLessThanOrEqual(clip.left + 0.5)
      else expect(rule.left, fact.dataset['headFact']).toBeGreaterThanOrEqual(clip.left)
    })
  })
})

// Giving a claim up while something runs on it names what runs (ruling of
// 2026-09-25 #16): an appeal the owner made, or a re-examination staff
// opened, which the owner never asked for and must not be told was theirs.
describe('what giving up a contested claim says', () => {
  it.each([
    ['appeal', 'appeal-and-result'],
    ['reopen', 'reopen-and-result'],
  ] as const)('names a running %s as what ends with it', async (origin, consequence) => {
    const running = entry({
      status: 'approved',
      currentReviewInstanceId: 'ri-2',
      reviseBy: null,
      openRound: { origin },
      capabilities: {
        edit: { state: 'hidden' as const, reason: null },
        submit: { state: 'hidden' as const, reason: null },
        withdraw: { state: 'hidden' as const, reason: null },
        appeal: { state: 'hidden' as const, reason: null },
        abandon: { state: 'available' as const, reason: null },
      },
    })
    await screen(
      {
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [running],
            nextCursor: null,
            attention: { unreadEntryIds: [] },
          }),
      },
      `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
      [{ path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> }],
    )
    await page.getByTestId('claim-row').first().click()
    const drawer = page.getByRole('dialog')
    await expect.element(drawer).toBeVisible()
    await drawer.getByRole('button', { name: '放弃申报' }).click()
    const asked = page.getByRole('alertdialog')
    await expect.element(asked).toBeVisible()
    // which case the question speaks to, by its hook rather than its words
    await expect
      .poll(() =>
        asked.element().querySelector('[data-consequence]')?.getAttribute('data-consequence'),
      )
      .toBe(consequence)
    await expect
      .element(page.getByTestId('confirm-accept'))
      .toHaveAttribute('data-tone', 'destructive')
  })
})
