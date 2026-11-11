import { Effect } from 'effect'
import { lazy } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { ReviewTracking } from '../src/client/review/ReviewTracking.tsx'
import { ReviewRecognitions } from '../src/client/review/ReviewRecognitions.tsx'
import { ReviewRouteTest } from '../src/client/items/editor/ReviewRouteTest.tsx'
import { draftOf } from '../src/client/items/editor/model.ts'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

const entryId = '11111111-1111-4111-8111-111111111111'
const PeoplePickerView = lazy(() => import('@qualy/plugin-auth/client/iam/PeoplePickerView'))
const stage = {
  id: 'first',
  route: 'normal',
  label: '专业初审',
  nodeName: '计算机专业',
  roleNames: ['专业负责人'],
  current: true,
  skipped: null,
  blockedReason: null,
  reviewers: [{ id: 'reviewer-id', name: '李老师', businessNo: 'T202001' }],
}

describe('review tracking entry point', () => {
  it('names the current step and its reviewers in place when the server permits it', async () => {
    await renderScreen({
      client: fakeClient({
        app: { getManifest: emptyManifest() },
        assessment: {
          getReviewTracking: () =>
            Effect.succeed({ available: true, state: 'active', roundNo: 1, stages: [stage] }),
        },
      }),
      children: <ReviewTracking entryId={entryId} />,
    })
    const tracking = page.getByTestId('review-tracking')
    await expect.element(tracking.getByText('专业初审', { exact: true })).toBeVisible()
    // whose roles they are, as a phrase rather than two levels of a path
    await expect
      .element(tracking.getByText('计算机专业的专业负责人', { exact: true }))
      .toBeVisible()
    // by name and number: the number is what tells two of one name apart
    const who = tracking.getByTestId('reviewer')
    await expect.element(who).toMatchTextContent('李老师')
    await expect.element(who).toMatchTextContent('(T202001)')
    // the answer is on the page, not behind a control
    expect(page.getByRole('button').elements()).toHaveLength(0)
    expect(page.getByRole('dialog').elements()).toHaveLength(0)
    // a reader without the directory reads the name and is offered no way in
    expect(tracking.getByRole('link').elements()).toHaveLength(0)
  })

  it('links a reviewer to their own page for a reader who may open the directory', async () => {
    await renderScreen({
      client: fakeClient({
        app: {
          getManifest: () =>
            Effect.succeed({
              ...emptyManifest(),
              pages: [
                {
                  id: 'auth/user-detail',
                  path: '/organization/users/:userId',
                  layout: 'app-shell',
                },
              ],
            }),
        },
        assessment: {
          getReviewTracking: () =>
            Effect.succeed({ available: true, state: 'active', roundNo: 1, stages: [stage] }),
        },
      }),
      children: <ReviewTracking entryId={entryId} />,
    })
    const link = page.getByTestId('review-tracking').getByRole('link')
    await expect.element(link).toHaveAttribute('href', '/organization/users/reviewer-id')
  })

  it('draws nothing for a concluded review', async () => {
    await renderScreen({
      client: fakeClient({
        app: { getManifest: emptyManifest() },
        assessment: {
          getReviewTracking: () =>
            Effect.succeed({ available: true, state: 'completed', roundNo: 1, stages: [] }),
        },
      }),
      children: (
        <>
          <ReviewTracking entryId={entryId} />
          <span data-testid="after">after</span>
        </>
      ),
    })
    await expect.element(page.getByTestId('after')).toBeVisible()
    expect(page.getByTestId('review-tracking').elements()).toHaveLength(0)
  })

  it('draws nothing and exposes no staff when the permission is withheld', async () => {
    await renderScreen({
      client: fakeClient({
        app: { getManifest: emptyManifest() },
        assessment: {
          getReviewTracking: () => Effect.succeed({ available: false }),
        },
      }),
      children: (
        <>
          <ReviewTracking entryId={entryId} />
          <span data-testid="after">after</span>
        </>
      ),
    })
    await expect.element(page.getByTestId('after')).toBeVisible()
    expect(page.getByTestId('review-tracking').elements()).toHaveLength(0)
    expect(document.body.textContent).not.toContain('李老师')
  })

  it('distinguishes waiting for the participant from waiting for a reviewer', async () => {
    await renderScreen({
      client: fakeClient({
        app: { getManifest: emptyManifest() },
        assessment: {
          getReviewTracking: () =>
            Effect.succeed({
              available: true,
              state: 'awaiting_supplement',
              roundNo: 1,
              stages: [stage],
            }),
        },
      }),
      children: <ReviewTracking entryId={entryId} />,
    })
    await expect
      .element(page.getByTestId('review-tracking'))
      .toHaveAttribute('data-state', 'awaiting_supplement')
  })

  it('says why a step has nobody to act at it', async () => {
    await renderScreen({
      client: fakeClient({
        app: { getManifest: emptyManifest() },
        assessment: {
          getReviewTracking: () =>
            Effect.succeed({
              available: true,
              state: 'active',
              roundNo: 2,
              stages: [{ ...stage, reviewers: [], blockedReason: 'no-independent-reviewer' }],
            }),
        },
      }),
      children: <ReviewTracking entryId={entryId} />,
    })
    await expect
      .element(
        page.getByTestId('review-tracking').getByText('该环节的审核人均需回避', { exact: true }),
      )
      .toBeVisible()
    expect(page.getByTestId('reviewer').elements()).toHaveLength(0)
  })

  it('reads previous authoritative values using their frozen field labels', async () => {
    const recognition = {
      id: 'recognition-before',
      source: 'review',
      entryRevisionId: 'revision-before',
      fields: [
        {
          id: 'level',
          schema: {
            type: 'string',
            title: '当时的赛事级别',
            enum: ['national'],
            'x-qualy-enumLabels': { national: '国家级' },
          },
        },
      ],
      values: { level: 'national' },
      createdAt: '2026-09-01T00:00:00Z',
      actorName: '李老师',
      byPanel: false,
      reviewEventId: 'event-before',
      reviewInstanceId: 'round-before',
    }
    await renderScreen({
      client: fakeClient({
        app: { getManifest: emptyManifest() },
        assessment: {
          getEntryHistory: () =>
            Effect.succeed({
              revisions: [],
              events: [],
              rounds: [],
              recognitions: [
                recognition,
                {
                  ...recognition,
                  id: 'recognition-now',
                  reviewInstanceId: 'round-now',
                  values: { level: 'not-a-previous-value' },
                },
              ],
            }),
        },
      }),
      children: <ReviewRecognitions entryId={entryId} currentRound="round-now" />,
    })
    const prior = page.getByTestId('prior-recognitions')
    // one line per determination; its values are read in a panel over the
    // page, so the column keeps its length however many there are
    const line = prior.getByTestId('prior-recognition')
    await expect.element(line).toMatchTextContent('李老师')
    expect(line.elements()).toHaveLength(1)
    expect(prior.element().textContent).not.toContain('国家级')
    await line.click()
    const sheet = page.getByTestId('values-sheet')
    await expect.element(sheet.getByText('当时的赛事级别', { exact: true })).toBeVisible()
    await expect.element(sheet.getByText('国家级', { exact: true })).toBeVisible()
    expect(document.body.textContent).not.toContain('not-a-previous-value')
  })

  it('tests an unsaved policy for a selected batch participant', async () => {
    const preview = vi.fn(() => Effect.succeed({ stages: [stage] }))
    const draft = draftOf(null, [], { orgTypes: [], roles: [] })
    draft.title = '未保存的题目'
    await renderScreen({
      client: fakeClient({
        app: {
          getManifest: () =>
            Effect.succeed({
              ...emptyManifest(),
              slots: { 'iam/people-picker-view': [{ id: 'auth/people-picker-view', order: 0 }] },
            }),
        },
        assessment: {
          listRosterUnits: () =>
            Effect.succeed({
              units: [{ id: 'unit', name: '软件学院', parentId: null }],
              userTypes: [],
            }),
          listParticipants: () =>
            Effect.succeed({
              items: [
                {
                  id: 'participant',
                  userId: 'user',
                  displayName: '周予安',
                  businessNo: '20230001',
                  userTypeId: 'student',
                  anchorNodeId: 'unit',
                  status: 'active',
                },
              ],
              nextCursor: null,
            }),
          previewReviewRoutes: preview,
        },
      }),
      registry: {
        slots: { 'iam/people-picker-view': { 'auth/people-picker-view': PeoplePickerView } },
      },
      children: <ReviewRouteTest batchId={entryId} draft={draft} />,
    })
    await page.getByRole('button', { name: '测试审核链条', exact: true }).click()
    await page.getByRole('checkbox', { name: '周予安' }).click()
    const person = page.getByTestId('reviewer')
    await expect.element(person).toMatchTextContent('李老师')
    await expect.element(person).toMatchTextContent('(T202001)')
    expect(preview).toHaveBeenCalledWith({
      params: { batchId: entryId },
      payload: {
        participantId: 'participant',
        policy: { normal: { stages: [] }, escalation: { stages: [] } },
      },
    })
  })
})
