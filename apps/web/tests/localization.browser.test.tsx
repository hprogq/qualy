import { describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { Effect } from 'effect'
import { pageComponents } from 'virtual:qualy/plugins'
import { LoadFailure, useLoadFailure } from '@qualy/web-runtime'
import { emptyManifest, fakeClient, renderScreen } from './support/harness.tsx'

// The one suite whose subject IS the copy.
//
// Everywhere else a business assertion reaches for a hook or a value, so a
// rewrite of the interface's words leaves it alone; here the words are what
// is under test, and a change to them is meant to fail. Kept deliberately
// small: a plural that has to agree, an interpolation that has to land, a
// second voice that has to be the reader's own, and the same screen in the
// other locale - the shapes that break silently rather than the whole
// catalog, which its own completeness gate already holds.

const MyResultPage = (await pageComponents['assessment/batch-my-result']!()).default
const MyEntriesPage = (await pageComponents['assessment/batch-my-entries']!()).default

const BATCH_ID = '11111111-1111-4111-8111-111111111111'
const ITEM_ID = '22222222-2222-4222-8222-222222222222'
const ENTRY_ID = '33333333-3333-4333-8333-333333333333'
const PARTICIPANT_ID = '44444444-4444-4444-8444-444444444444'
const GROUP_ID = '77777777-7777-4777-8777-777777777777'
const REVISION_ID = '66666666-6666-4666-8666-666666666666'

const batch = () => ({
  id: BATCH_ID,
  name: '2026 春季综测',
  descriptionMd: null,
  manageable: false,
  reviewReasons: { reject: [], escalate: [] },
  capabilities: { personal: true, review: false, record: false, manage: false },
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
  title: '退役复学',
  scoreGroupId: GROUP_ID,
  maxEntries: 3,
  sortOrder: 0,
  status: 'active',
  voidReason: null,
  currentRevision: {
    id: REVISION_ID,
    revisionNo: 1,
    entryChannels: ['participant'],
    formConfig: { fields: [{ key: 'summary', type: 'text', label: '事项说明', required: true }] },
    scoringConfig: {},
    reviewPolicy: {},
    displayConfig: null,
    reason: null,
    createdAt: '2026-03-01T00:00:00.000Z',
  },
  createdAt: '2026-03-01T00:00:00.000Z',
})

const entry = () => ({
  id: ENTRY_ID,
  batchId: BATCH_ID,
  itemId: ITEM_ID,
  participantId: PARTICIPANT_ID,
  status: 'in_review',
  source: 'self',
  currentRevision: {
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
  },
  currentReviewInstanceId: null,
  createdAt: '2026-03-02T00:00:00.000Z',
  supplement: null,
  refusal: null,
  reviseBy: null,
  openRound: null,
  recognition: null,
  capabilities: {
    edit: { state: 'hidden', reason: null },
    submit: { state: 'hidden', reason: null },
    withdraw: { state: 'hidden', reason: null },
    appeal: { state: 'hidden', reason: null },
    abandon: { state: 'hidden', reason: null },
  },
})

const ambient = {
  getBatch: () => Effect.succeed({ batch: batch() }),
  listItems: () => Effect.succeed({ items: [item()], capabilities: { canManage: false } }),
  listAwaitingSupplements: () => Effect.succeed({ items: [], nextCursor: null }),
  listScoreGroups: () =>
    Effect.succeed({
      groups: [
        {
          id: GROUP_ID,
          parentGroupId: null,
          name: '文体活动',
          cap: '10.00',
          floor: null,
          sortOrder: 0,
          itemCount: 1,
        },
      ],
      version: 1,
      capabilities: { canManage: false },
    }),
  getMyResult: () => Effect.succeed({ mode: 'provisional', total: '0.00', groups: [], lines: [] }),
  getEntryHistory: () => Effect.succeed({ revisions: [], events: [], rounds: [] }),
  getReviewTracking: () => Effect.succeed({ available: false }),
  getTimeline: () => Effect.succeed({ timeline: [] }),
  listMyCourses: () => Effect.succeed({ courses: [] }),
  getMyOverview: () => Effect.succeed({ participant: null, reviewer: null }),
  listMyActivity: () => Effect.succeed({ items: [], nextCursor: null }),
}

const claims = (entries: readonly unknown[]) => () =>
  Effect.succeed({
    participantId: PARTICIPANT_ID,
    entries,
    nextCursor: null,
    filing: [],
    attention: { unreadEntryIds: [] },
  })

const screen = (
  stubs: Record<string, unknown>,
  element: React.ReactNode,
  path: string,
  route: string,
  locale: 'zh-CN' | 'en-US' = 'zh-CN',
) =>
  renderScreen({
    client: fakeClient({
      app: { getManifest: () => Effect.succeed(emptyManifest()) },
      assessment: { ...ambient, ...stubs },
    }),
    routes: [{ path, element }] as never,
    route,
    locale,
  })

describe('the words themselves', () => {
  it('agrees the plural and lands the numbers it is given', async () => {
    await screen(
      {
        listMyEntries: claims([entry()]),
        getMyResult: () =>
          Effect.succeed({
            mode: 'provisional',
            total: '3.00',
            groups: [
              {
                groupId: GROUP_ID,
                parentGroupId: null,
                depth: 0,
                name: '文体活动',
                itemsTotal: '3.00',
                childrenTotal: '0',
                raw: '3.00',
                final: '3.00',
                cap: '10.00',
                floor: null,
              },
            ],
            lines: [],
          }),
      },
      <MyResultPage />,
      '/assessment/batches/:batchId/my-result',
      `/assessment/batches/${BATCH_ID}/my-result`,
    )

    // the round's full marks: one number, interpolated beside the total.
    // An interpolation that silently drops its value reads as a sentence
    // with a hole in it, which no hook-based assertion would ever notice.
    await expect.element(page.getByText('/ 10 分')).toBeVisible()
    // and what is still moving, counted into the one sentence under it
    await expect.element(page.getByText('1 条申报审核中，通过后计入成绩')).toBeVisible()
  })

  it('leaves the reader’s own acts unnamed, and names whoever decided', async () => {
    await screen(
      {
        listMyEntries: claims([entry()]),
        getEntryHistory: () =>
          Effect.succeed({
            reviewersShown: true,
            entry: entry(),
            revisions: [entry().currentRevision],
            events: [],
            rounds: [
              {
                id: '55555555-5555-4555-8555-555555555555',
                roundNo: 1,
                origin: 'initial',
                effect: null,
                state: 'active',
                outcome: null,
                revisionId: REVISION_ID,
                submittedAt: '2026-03-03T00:00:00.000Z',
                completedAt: null,
                waitingSince: null,
                expectedAt: null,
                steps: [
                  {
                    route: 'normal',
                    stageId: 's1',
                    label: '班级审核',
                    nodeName: null,
                    roleNames: [],
                    state: 'done',
                    at: '2026-03-04T00:00:00.000Z',
                  },
                ],
                events: [
                  {
                    id: 'e1',
                    kind: 'submitted',
                    route: null,
                    stageId: null,
                    actorId: PARTICIPANT_ID,
                    actorName: '李同学',
                    byRound: false,
                    reason: null,
                    comment: null,
                    suggestedPayload: null,
                    at: '2026-03-03T00:00:00.000Z',
                  },
                  {
                    id: 'e2',
                    kind: 'approved',
                    route: 'normal',
                    stageId: 's1',
                    actorId: null,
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
          }),
      },
      <MyEntriesPage />,
      '/assessment/batches/:batchId/my-entries',
      `/assessment/batches/${BATCH_ID}/my-entries`,
    )

    await page
      .getByTestId('mine-body')
      .getByRole('button', { name: /2024 年入伍/ })
      .click()
    // one's own account does not tell its reader who they are; whoever
    // decided is named where the round lets them be
    const told = page.getByRole('dialog').getByRole('complementary', { name: '审核过程' })
    await expect.element(told.getByText('提交', { exact: true })).toBeVisible()
    await expect.element(told.getByText(/^班级审核/)).toBeVisible()
    await expect.element(told.getByText('王老师')).toBeVisible()
    await expect.element(page.getByText(/李同学/)).not.toBeInTheDocument()
  })

  it('renders the same screen in the other locale', async () => {
    await screen(
      {
        listMyEntries: claims([]),
        // a line held at zero for a claim this reader was not handed
        getMyResult: () =>
          Effect.succeed({
            mode: 'provisional',
            total: '0.00',
            groups: [],
            lines: [
              {
                lineId: `entry:${ENTRY_ID}`,
                kind: 'excluded-evidence' as const,
                label: '退役复学',
                value: '0.00',
                itemId: ITEM_ID,
                provenance: { entryId: ENTRY_ID },
              },
            ],
          }),
      },
      <MyResultPage />,
      '/assessment/batches/:batchId/my-result',
      `/assessment/batches/${BATCH_ID}/my-result`,
      'en-US',
    )

    // the english words reach the screen, compiled beside the page that
    // says them
    await expect.element(page.getByText('My standing')).toBeVisible()
    expect(page.getByText('我的成绩').elements()).toHaveLength(0)
    // and that line is not scored in words that cannot be read as the
    // participant having been taken off the roster
    // (said on the row, and again beside the claim in its fold)
    await expect.element(page.getByText('Not scored', { exact: true }).first()).toBeVisible()
    expect(page.getByText(/excluded/i).elements()).toHaveLength(0)
  })

  it('counts one field in the singular, and more than one in the plural, in English', async () => {
    const draft = (id: string, payload: object) => ({
      ...entry(),
      id,
      status: 'draft',
      currentRevision: { ...entry().currentRevision, payload },
    })
    const asked = {
      ...item(),
      currentRevision: {
        ...item().currentRevision,
        formConfig: {
          fields: ['summary', 'unit'].map((key) => ({
            key,
            type: 'text',
            label: key,
            required: true,
          })),
        },
      },
    }
    await screen(
      {
        listItems: () => Effect.succeed({ items: [asked], capabilities: { canManage: false } }),
        listMyEntries: claims([
          draft(ENTRY_ID, { summary: '2024 年入伍' }),
          draft('88888888-8888-4888-8888-888888888889', {}),
        ]),
        getTimeline: () =>
          Effect.succeed({
            timeline: [
              {
                phaseId: 'p',
                displayName: 'Filing',
                description: '',
                entryNote: '',
                status: 'current',
                submitting: true,
                reviewing: false,
                entry: { kind: 'entered', at: '2026-03-01T00:00:00.000Z' },
                scope: { items: null, participantsLimited: false, includesReader: null },
              },
            ],
          }),
      },
      <MyEntriesPage />,
      '/assessment/batches/:batchId/my-entries',
      `/assessment/batches/${BATCH_ID}/my-entries`,
      'en-US',
    )
    await expect.element(page.getByText('1 required field left', { exact: true })).toBeVisible()
    await expect.element(page.getByText('2 required fields left', { exact: true })).toBeVisible()
  })
})

describe('one claim in one word', () => {
  it('says a claim its owner gave up was given up, on its chip and in what last happened', async () => {
    const claim = (id: string, status: string) => ({ ...entry(), id, status })
    const off = (entryId: string) => ({
      lineId: `entry:${entryId}`,
      kind: 'excluded-evidence' as const,
      label: '退役复学',
      value: '0.00',
      itemId: ITEM_ID,
      provenance: { entryId },
    })
    const GIVEN_UP = '88888888-8888-4888-8888-888888888888'
    await screen(
      {
        listMyEntries: claims([claim(GIVEN_UP, 'voided'), claim(ENTRY_ID, 'rejected')]),
        getMyResult: () =>
          Effect.succeed({
            mode: 'provisional',
            total: '0.00',
            groups: [],
            lines: [off(GIVEN_UP), off(ENTRY_ID)],
          }),
      },
      <MyResultPage />,
      '/assessment/batches/:batchId/my-result',
      `/assessment/batches/${BATCH_ID}/my-result`,
    )
    await page.getByRole('button', { name: /退役复学/, expanded: false }).click()
    const line = page.getByRole('button', { name: /3月2日 放弃/ })
    await expect.element(line).toBeVisible()
    await expect.element(line.getByText('已放弃', { exact: true })).toBeVisible()
    // the filing page's word for a withdrawn record is not this one
    expect(page.getByText(/作废/).elements()).toHaveLength(0)
    // and the drawer the line opens says it the same way on its chip - with
    // no time beside it, since the claim holds none of its giving up
    await line.click()
    const drawer = page.getByRole('dialog')
    await expect.element(drawer.getByTestId('entry-standing')).toHaveTextContent('已放弃')
    expect(drawer.element().querySelector('[data-head-fact="when"]')).toBeNull()
    expect(drawer.getByText(/作废/).elements()).toHaveLength(0)
  })
})

describe('a thing that is not there', () => {
  // The generic sentence stands under whatever noun its owner names in the
  // heading - a batch, a record, a person - so it names nothing itself: "it"
  // under "找不到该用户" calls a person a thing.
  function Missing() {
    const describe = useLoadFailure()
    return (
      <LoadFailure failure={describe.missing({ copy: { missing: { title: '找不到该用户' } } })} />
    )
  }

  it('says what may have happened without a pronoun, in both languages', async () => {
    // English has no subject to leave out, so it speaks of the link alone:
    // true under a person's heading and a thing's alike
    for (const [locale, sentence] of [
      ['zh-CN', '内容可能已被删除，或链接有误'],
      ['en-US', 'The link may be out of date or mistyped'],
    ] as const) {
      const { unmount } = await renderScreen({
        client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
        locale,
        children: <Missing />,
      })
      await expect.element(page.getByRole('heading', { name: '找不到该用户' })).toBeVisible()
      await expect.element(page.getByText(sentence, { exact: true })).toBeVisible()
      await unmount()
    }
  })
})
