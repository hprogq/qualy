import MyEntriesPage from '../src/client/entry/MyEntriesPage.tsx'
import { describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { Effect } from 'effect'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The typed evidence fields, from a student's keyboard to the wire.
//
// The payload is typed: an integer files as a number, a decimal as the
// string the platform grammar admits, a choice as its stable value while
// the screen shows the administrator's words. And a draft that will not
// materialize holds the door shut - for an optional field especially,
// because "invalid" quietly read as "left blank" is how a typo submits as
// an omission.

const BATCH_ID = '11111111-1111-4111-8111-111111111111'
const GROUP_ID = '66666666-6666-4666-8666-666666666666'
const ITEM_ID = '22222222-2222-4222-8222-222222222222'
const REVISION_ID = '77777777-7777-4777-8777-777777777777'
const PARTICIPANT_ID = '44444444-4444-4444-8444-444444444444'

const PAGES = [
  { id: 'assessment/batch-my-entries', path: '/assessment/batches/:batchId/my-entries' },
].map((entry) => ({ ...entry, layout: 'admin' }))

const batch = () => ({
  id: BATCH_ID,
  name: '2026 春季综测',
  descriptionMd: null,
  manageable: false,
  reviewReasons: { reject: [], escalate: [] },
  response: null,
  capabilities: {
    personal: true,
    review: false,
    record: false,
    manage: false,
    redetermine: false,
    readAll: false,
    statistics: false,
  },
  participantCount: 12,
  materialRange: { start: '2026-03-01', end: '2026-09-01' },
  timezone: 'Asia/Shanghai',
  status: 'active',
  configRevision: 1,
  currentPhaseId: null,
  currentPhaseName: '填报期',
  createdAt: '2026-02-01T00:00:00.000Z',
})

const item = () => ({
  id: ITEM_ID,
  batchId: BATCH_ID,
  itemType: 'evidence',
  title: '学科竞赛获奖',
  scoreGroupId: GROUP_ID,
  maxEntries: 1,
  sortOrder: 0,
  status: 'active',
  voidReason: null,
  currentRevision: {
    id: REVISION_ID,
    revisionNo: 1,
    entryChannels: ['participant'],
    formConfig: {
      fields: [
        {
          key: 'level',
          type: 'choice',
          label: '赛事级别',
          required: true,
          options: [
            { value: 'national', label: '国家级' },
            { value: 'provincial', label: '省部级' },
          ],
        },
        { key: 'placing', type: 'integer', label: '获奖序位', required: true, min: 1, max: 10 },
        { key: 'hours', type: 'decimal', label: '训练时长', maxScale: 2 },
      ],
    },
    scoringConfig: {},
    reviewPolicy: {},
    displayConfig: null,
    reason: null,
    createdAt: '2026-03-01T00:00:00.000Z',
  },
  createdAt: '2026-03-01T00:00:00.000Z',
})

const open = (stubs: Record<string, unknown>) =>
  renderScreen({
    client: fakeClient({
      app: { getManifest: () => Effect.succeed({ ...emptyManifest(), pages: PAGES }) },
      assessment: {
        getBatch: () => Effect.succeed({ batch: batch() }),
        listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
        listMyEntries: () =>
          Effect.succeed({
            participantId: PARTICIPANT_ID,
            entries: [],
            nextCursor: null,
            filing: [
              {
                itemId: ITEM_ID,
                create: { state: 'available', reason: null },
                submit: { state: 'available', reason: null },
              },
            ],
            attention: { unreadEntryIds: [] },
          }),
        listAwaitingSupplements: () => Effect.succeed({ items: [], nextCursor: null }),
        getMyOverview: () => Effect.succeed({ participant: null, reviewer: null }),
        listMyActivity: () => Effect.succeed({ items: [], nextCursor: null }),
        listScoreGroups: () =>
          Effect.succeed({
            groups: [
              {
                id: GROUP_ID,
                parentGroupId: null,
                name: '学业加分',
                cap: '10.00',
                floor: null,
                sortOrder: 0,
                itemCount: 1,
              },
            ],
            version: 1,
            capabilities: { canManage: false },
          }),
        listMyCourses: () => Effect.succeed({ courses: [] }),
        getTimeline: () => Effect.succeed({ timeline: [] }),
        getMyResult: () =>
          Effect.succeed({ mode: 'provisional' as const, total: '0.00', groups: [], lines: [] }),
        ...stubs,
      },
    }),
    routes: [
      { path: '/assessment/batches/:batchId/my-entries', element: <MyEntriesPage /> },
    ] as never,
    route: `/assessment/batches/${BATCH_ID}/my-entries?open=${ITEM_ID}`,
  })

const startFiling = async () => {
  await expect.element(page.getByRole('heading', { name: '学科竞赛获奖' })).toBeVisible()
  const opener = document.querySelector('[data-testid="file-claim"]') as HTMLElement
  const { userEvent } = await import('vitest/browser')
  await vi.waitFor(() => {
    if (document.querySelector('[data-testid="file-claim"]') === null) throw new Error('not yet')
  })
  await userEvent.click(opener ?? document.querySelector('[data-testid="file-claim"]')!)
  await expect.element(page.getByRole('dialog')).toBeVisible()
}

describe('filing typed evidence', () => {
  // `constructor` fits the key pattern, and every object answers to it: read
  // the plain way, a blank attachment field found `Object` and the form
  // crashed trying to list its files.
  it('opens a form with a field keyed by a name every object answers to', async () => {
    const plain = item()
    const odd = {
      ...plain,
      currentRevision: {
        ...plain.currentRevision,
        formConfig: {
          fields: [
            { key: 'constructor', type: 'attachment', label: '证明材料', maxCount: 3 },
            { key: 'award-name', type: 'text', label: '奖项名称' },
          ],
        },
      },
    }
    await open({
      listItems: () => Effect.succeed({ items: [odd], capabilities: { canManage: false } }),
    })
    await startFiling()
    await expect.element(page.getByLabelText('奖项名称', { exact: false })).toHaveValue('')
  })

  // the number drafts are a record keyed the same way: read plainly, an
  // untouched number field so named found `Object` there and the whole form
  // fell over trying to trim it
  it('opens a number field keyed by a name every object answers to, and files it', async () => {
    const plain = item()
    const odd = {
      ...plain,
      currentRevision: {
        ...plain.currentRevision,
        formConfig: {
          fields: [{ key: 'constructor', type: 'integer', label: '获奖序位', min: 1, max: 10 }],
        },
      },
    }
    const created = vi.fn((request: { payload: Record<string, unknown> }) =>
      Effect.fail({ _tag: 'never' as const, request }),
    )
    await open({
      listItems: () => Effect.succeed({ items: [odd], capabilities: { canManage: false } }),
      createEntry: created,
    })
    await startFiling()
    const placing = page.getByLabelText('获奖序位', { exact: false })
    await expect.element(placing).toHaveValue('')
    const { userEvent } = await import('vitest/browser')
    await userEvent.fill(placing.element(), '3')
    await page.getByRole('button', { name: '存为草稿', exact: false }).click()
    await vi.waitFor(() => expect(created).toHaveBeenCalledOnce())
    const filed = created.mock.calls[0]![0].payload['payload'] as Record<string, unknown>
    expect(Object.hasOwn(filed, 'constructor')).toBe(true)
    expect(filed['constructor']).toBe(3)
  })

  it('files the choice as its value, the integer as a number, the decimal as its spelling', async () => {
    const created = vi.fn((request: { payload: Record<string, unknown> }) =>
      Effect.succeed({
        entry: {
          id: '33333333-3333-4333-8333-333333333333',
          batchId: BATCH_ID,
          itemId: ITEM_ID,
          participantId: PARTICIPANT_ID,
          status: 'draft',
          source: 'self',
          currentRevision: {
            id: REVISION_ID,
            revisionNo: 1,
            itemRevisionId: REVISION_ID,
            payload: request.payload['payload'],
            note: null,
            source: 'self',
            actorId: PARTICIPANT_ID,
            subjectId: PARTICIPANT_ID,
            attachments: [],
            createdAt: '2026-03-02T00:00:00.000Z',
          },
          currentReviewInstanceId: null,
          reviseBy: null,
          createdAt: '2026-03-02T00:00:00.000Z',
          supplement: null,
          refusal: null,
          capabilities: {
            edit: { state: 'available' as const, reason: null },
            submit: { state: 'available' as const, reason: null },
            withdraw: { state: 'hidden' as const, reason: null },
            appeal: { state: 'hidden' as const, reason: null },
            abandon: { state: 'available' as const, reason: null },
          },
        },
      }),
    )
    await open({ createEntry: created })
    await startFiling()
    const { userEvent } = await import('vitest/browser')
    // the screen offers the words; the wire carries the value
    await page.getByLabelText('赛事级别', { exact: false }).click()
    await page.getByRole('option', { name: '省部级' }).click()
    await userEvent.fill(page.getByLabelText('获奖序位', { exact: false }).element(), '2')
    await userEvent.fill(page.getByLabelText('训练时长', { exact: false }).element(), '3.50')
    await page.getByRole('button', { name: '存为草稿', exact: false }).click()
    await vi.waitFor(() => expect(created).toHaveBeenCalledOnce())
    expect(created.mock.calls[0]![0].payload).toMatchObject({
      payload: { level: 'provincial', placing: 2, hours: '3.50' },
    })
  })

  it('holds the doors shut over a half-typed number, even an optional one', async () => {
    const created = vi.fn(() => Effect.succeed({ entry: {} }))
    await open({ createEntry: created })
    await startFiling()
    const { userEvent } = await import('vitest/browser')
    await page.getByLabelText('赛事级别', { exact: false }).click()
    await page.getByRole('option', { name: '国家级' }).click()
    await userEvent.fill(page.getByLabelText('获奖序位', { exact: false }).element(), '2')
    // the optional decimal holds a draft no schema admits: the door must
    // shut rather than let the typo file as "left blank"
    await userEvent.fill(page.getByLabelText('训练时长', { exact: false }).element(), '1.')
    await expect
      .element(page.getByRole('button', { name: '存为草稿', exact: false }))
      .toBeDisabled()
    await expect
      .element(page.getByRole('button', { name: '保存并提交审核', exact: false }))
      .toBeDisabled()
    // finished, the doors open; emptied, the field is honestly omitted
    await userEvent.fill(page.getByLabelText('训练时长', { exact: false }).element(), '1.5')
    await expect
      .element(page.getByRole('button', { name: '存为草稿', exact: false }))
      .not.toBeDisabled()
    await userEvent.fill(page.getByLabelText('训练时长', { exact: false }).element(), '')
    await expect
      .element(page.getByRole('button', { name: '存为草稿', exact: false }))
      .not.toBeDisabled()
    expect(created).not.toHaveBeenCalled()
  })

  it('keeps a dangling minus out of the payload while it is being typed', async () => {
    const created = vi.fn((request: { payload: Record<string, unknown> }) =>
      Effect.fail({ _tag: 'never' as const, request }),
    )
    await open({ createEntry: created })
    await startFiling()
    const { userEvent } = await import('vitest/browser')
    const placing = page.getByLabelText('获奖序位', { exact: false })
    await userEvent.fill(placing.element(), '-')
    // mid-edit is a draft, not a filing; the field reports itself instead
    await expect.element(placing).toHaveAttribute('aria-invalid', 'true')
    await expect
      .element(page.getByRole('button', { name: '存为草稿', exact: false }))
      .toBeDisabled()
    await userEvent.fill(placing.element(), '2')
    await expect
      .element(page.getByRole('button', { name: '存为草稿', exact: false }))
      .not.toBeDisabled()
  })
})
