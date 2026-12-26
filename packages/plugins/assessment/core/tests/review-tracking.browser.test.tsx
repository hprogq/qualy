import { Effect } from 'effect'
import { lazy } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { WhoseTurn } from '../src/client/claims/sheet/WhoseTurn.tsx'
import { ReviewRouteTest } from '../src/client/items/editor/ReviewRouteTest.tsx'
import { draftOf } from '../src/client/items/editor/draft/reading.ts'
import { BatchHere } from '../src/client/batch/here.ts'
import { managedBatch } from './support/claims-pages.tsx'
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
      children: <WhoseTurn entryId={entryId} />,
    })
    const tracking = page.getByTestId('whose-turn')
    await expect.element(tracking.getByTestId('reviewer')).toHaveTextContent('李老师')
    // the step is named where this stands, and how it is staffed is the
    // administrator's business, not the reader's
    expect(tracking.element().textContent).not.toContain('计算机专业')
    expect(tracking.element().textContent).not.toContain('专业负责人')
    // the names are on the page, not behind a control
    expect(page.getByRole('dialog').elements()).toHaveLength(0)
    // who one of them is stands a press away: the number, the role and where it is held
    await tracking.getByRole('button').click()
    const card = page.getByRole('dialog', { name: '李老师' })
    await expect.element(card.getByText('T202001', { exact: true })).toBeVisible()
    await expect.element(card.getByText('专业负责人', { exact: true })).toBeVisible()
    await expect.element(card.getByText('计算机专业', { exact: true })).toBeVisible()
    // a reader without the directory, and who does not run the round, is offered no way on
    expect(card.getByRole('link').elements()).toHaveLength(0)
  })

  it('leads on to the pages of a reviewer that the reader may open', async () => {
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
                {
                  id: 'assessment/batch-access',
                  path: '/assessment/batches/:batchId/access',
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
      children: (
        <>
          <BatchHere value={managedBatch({ id: 'round-id' })}>
            <WhoseTurn entryId={entryId} />
          </BatchHere>
          <div data-testid="reads-only">
            <BatchHere
              value={managedBatch({
                id: 'round-id',
                capabilities: { ...managedBatch().capabilities, manage: false },
              })}
            >
              <WhoseTurn entryId={entryId} />
            </BatchHere>
          </div>
        </>
      ),
    })
    const links = () =>
      page
        .getByRole('dialog', { name: '李老师' })
        .getByRole('link')
        .elements()
        .map((link) => link.getAttribute('href'))
    await page.getByTestId('whose-turn').first().getByRole('button').click()
    await expect
      .poll(links)
      .toEqual([
        '/assessment/batches/round-id/access?person=reviewer-id',
        '/organization/users/reviewer-id',
      ])
    await userEvent.keyboard('{Escape}')
    await expect.poll(links).toEqual([])
    // the staff of a round is opened by whoever runs it
    await page.getByTestId('reads-only').getByRole('button').click()
    await expect.poll(links).toEqual(['/organization/users/reviewer-id'])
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
          <WhoseTurn entryId={entryId} />
          <span data-testid="after">after</span>
        </>
      ),
    })
    await expect.element(page.getByTestId('after')).toBeVisible()
    expect(page.getByTestId('whose-turn').elements()).toHaveLength(0)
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
          <WhoseTurn entryId={entryId} />
          <span data-testid="after">after</span>
        </>
      ),
    })
    await expect.element(page.getByTestId('after')).toBeVisible()
    expect(page.getByTestId('whose-turn').elements()).toHaveLength(0)
    expect(document.body.textContent).not.toContain('李老师')
  })

  it('names a few of many, and the others when they are asked for', async () => {
    const reviewers = Array.from({ length: 9 }, (_, at) => ({
      id: `reviewer-${String(at)}`,
      // two of one name are told apart by their numbers
      name: at < 2 ? '李老师' : `老师${String(at)}`,
      businessNo: `T20200${String(at)}`,
    }))
    await renderScreen({
      client: fakeClient({
        app: { getManifest: emptyManifest() },
        assessment: {
          getReviewTracking: () =>
            Effect.succeed({
              available: true,
              state: 'active',
              roundNo: 1,
              stages: [{ ...stage, reviewers }],
            }),
        },
      }),
      children: <WhoseTurn entryId={entryId} />,
    })
    const who = page.getByTestId('reviewer')
    await expect.poll(() => who.elements().length).toBe(6)
    await expect.element(who.first()).toHaveTextContent('李老师 T202000')
    await expect.element(who.nth(2)).toHaveTextContent('老师2')
    await page.getByRole('button', { name: '全部 9 人' }).click()
    await expect.poll(() => who.elements().length).toBe(9)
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
      children: <WhoseTurn entryId={entryId} />,
    })
    await expect
      .element(page.getByTestId('whose-turn').getByText('该环节的审核人均需回避', { exact: true }))
      .toBeVisible()
    expect(page.getByTestId('reviewer').elements()).toHaveLength(0)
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
    await page.getByRole('button', { name: '测试流程', exact: true }).click()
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
