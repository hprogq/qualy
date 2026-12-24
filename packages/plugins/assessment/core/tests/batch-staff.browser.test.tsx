import { Effect } from 'effect'
import { lazy } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import BatchAccessPage from '../src/client/BatchAccessPage.tsx'
import { AccessAdjustDialog } from '../src/client/access/AccessAdjustDialog.tsx'
import ParticipantResultsPage from '../src/client/result/ParticipantResultsPage.tsx'
import {
  assessmentStubs,
  ASSIGNMENT_ID,
  batch,
  BATCH_ID,
  NODE_ID,
  PAGES,
  PARTICIPANT_ID,
  type Request,
  ROLE_ID,
  screen,
  source,
  SOURCE_ID,
  staffPage,
  type Stubs,
  subject,
  USER_ID,
  workspace,
} from './support/batch-pages.tsx'
import { addressNow, apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// Who works on a round, and who takes part in it.

const OrgNodePickerView = lazy(() => import('@qualy/plugin-auth/client/iam/OrgNodePickerView'))
const PeoplePickerView = lazy(() => import('@qualy/plugin-auth/client/iam/PeoplePickerView'))
/** one unit this round covers, as the staff options serve it */
const UNIT = { id: NODE_ID, name: '软件学院', parentId: null, orgTypeId: NODE_ID }

describe('the participants tab', () => {
  it('offers a draft the same two ways in that a running batch has', async () => {
    await screen({}, `/assessment/batches/${BATCH_ID}/results`)
    // the roster exists from the moment the batch does, so a draft is a list
    // to check and add to rather than a screen waiting for a scope
    await expect.element(page.getByRole('button', { name: '从组织导入' })).toBeVisible()
  })

  it('imports from the organization only after saying how many that is', async () => {
    const importParticipants = vi.fn((_request: Request) => Effect.succeed({ added: 3 }))
    // the units and kinds of people come from this domain, as they do for a
    // new batch: running a round does not need the directory's permission
    await renderScreen({
      client: fakeClient({
        app: { getManifest: () => Effect.succeed({ ...emptyManifest(), pages: PAGES }) },
        assessment: assessmentStubs({
          getBatch: () => Effect.succeed({ batch: batch({ status: 'active' }) }),
          previewImport: () => Effect.succeed({ candidates: 3 }),
          importParticipants,
        }),
      }),
      routes: [
        {
          path: '/assessment/batches/:batchId/results',
          element: workspace(<ParticipantResultsPage />),
        },
      ],
      route: `/assessment/batches/${BATCH_ID}/results`,
    })

    await page.getByRole('button', { name: '从组织导入' }).click()
    // nothing can be imported until something is chosen
    await expect
      .element(page.getByTestId('import-candidates'))
      .toHaveAttribute('data-ready', 'false')

    // ticking a unit, and untucking it again: a selection that cannot be
    // taken back is a trap, and this one was
    const unit = page.getByRole('checkbox', { name: '软件学院', exact: false })
    await unit.click()
    await expect.element(unit).toBeChecked()
    await unit.click()
    await expect.element(unit).not.toBeChecked()
    await unit.click()
    await page.getByRole('checkbox', { name: '学生', exact: false }).click()

    // and the number is said before the button will do anything
    // how many it would add is the number, not the sentence carrying it
    await expect.element(page.getByTestId('import-candidates')).toHaveAttribute('data-count', '3')
    await page.getByRole('button', { name: '导入' }).click()
    await vi.waitFor(() => expect(importParticipants).toHaveBeenCalledTimes(1))
    expect(importParticipants.mock.calls[0]![0]).toMatchObject({
      payload: { orgNodeIds: [NODE_ID], userTypeIds: [USER_ID] },
    })
  })
})

// What this round accepted, which is not what the organization currently says.
//
// The difference is the whole point of the page, and it is a difference no
// service test can show: one half waits for a decision and one half has
// already happened, and they must not look alike on screen.

const accessScreen = (over: Stubs = {}) => screen(over, `/assessment/batches/${BATCH_ID}/access`)

describe('who may work on a batch', () => {
  it('withholds one capability for this round without touching the role', async () => {
    const setAccessDeny = vi.fn((_request: Request) =>
      Effect.succeed({
        staff: [
          subject({
            denied: ['assessment.review.process'],
            effective: [],
          }),
        ],
      }),
    )
    await accessScreen({
      listAccess: () =>
        Effect.succeed(
          staffPage([
            subject({
              sources: [
                source({
                  accepted: ['assessment.review.process', 'assessment.review.track'],
                  current: ['assessment.review.process', 'assessment.review.track'],
                }),
              ],
              effective: ['assessment.review.process', 'assessment.review.track'],
            }),
          ]),
        ),
      setAccessDeny,
    })

    await expect.element(page.getByText('王审核')).toBeVisible()
    await expect
      .element(page.getByTestId('access-source'))
      .toHaveAttribute('data-origin', 'inherited')

    await page.getByRole('button', { name: '调整权限' }).click()
    // the dialog offers exactly what this batch holds, by name
    const box = page.getByTestId('access-permission-assessment.review.process')
    await expect.element(box).toBeChecked()
    await box.click()

    // unticking is not the decision; confirming is
    expect(setAccessDeny).not.toHaveBeenCalled()
    await page.getByRole('button', { name: '保存', exact: false }).click()
    await vi.waitFor(() => expect(setAccessDeny).toHaveBeenCalledTimes(1))
    expect(setAccessDeny.mock.calls[0]![0]).toMatchObject({
      params: { userId: USER_ID, permission: 'assessment.review.process' },
      payload: { denied: true },
    })
  })

  it('offers nothing on the reader\u2019s own row', async () => {
    await accessScreen({
      listAccess: () =>
        Effect.succeed(
          staffPage([
            subject({ displayName: '别人' }),
            subject({
              userId: PARTICIPANT_ID,
              displayName: '我自己',
              manageable: false,
              sources: [source({ sourceId: PARTICIPANT_ID, origin: 'explicit' })],
            }),
          ]),
        ),
    })

    await expect.element(page.getByText('我自己')).toBeVisible()
    // one adjust button for the other person, and none for themselves - an
    // administrator who can withdraw their own authority can lock themselves
    // out of the batch they are responsible for
    expect(page.getByRole('button', { name: '调整权限' }).elements()).toHaveLength(1)
    expect(page.getByTestId('access-actions').elements()).toHaveLength(0)
  })

  // Somebody whose every role lapsed stays on the page until the record is
  // cleared (§32.48), so the row says what it was: the role, the unit, and
  // why it grants nothing. It carried a provenance badge and a sentence
  // repeating it, beside no role at all - and an adjust button opening onto
  // a dialog that said "none" over a save that saved nothing.
  it('names a lapsed role and its unit, and offers nothing to adjust over it', async () => {
    await accessScreen({
      listAccess: () =>
        Effect.succeed(
          staffPage([
            subject({ displayName: '在任的老师' }),
            subject({
              userId: PARTICIPANT_ID,
              displayName: '离任的老师',
              sources: [
                source({
                  sourceId: PARTICIPANT_ID,
                  roleName: '班级综测负责人',
                  orgNodeName: '软件2201班',
                  active: false,
                  lapse: 'revoked',
                  current: [],
                }),
              ],
              effective: [],
            }),
          ]),
        ),
    })

    const lapsed = page.getByTestId('access-source').nth(1)
    await expect.element(lapsed).toHaveAttribute('data-lapse', 'revoked')
    await expect.element(lapsed).toHaveAttribute('data-active', 'false')
    await expect.element(lapsed.getByText('班级综测负责人')).toBeVisible()
    await expect.element(lapsed.getByText('软件2201班')).toBeVisible()
    // one way to adjust, on the row that still has something to adjust
    const rows = page.getByTestId('access-subject')
    await expect.element(rows.nth(1)).toHaveAttribute('data-adjustable', 'false')
    expect(page.getByRole('button', { name: '调整权限' }).elements()).toHaveLength(1)
  })

  it('merges only what was ticked, and never offers to approve a withdrawal', async () => {
    const applyAccessSync = vi.fn((_request: Request) => Effect.succeed({ merged: 1 }))
    await accessScreen({
      previewAccessSync: () =>
        Effect.succeed({
          items: [
            {
              id: ASSIGNMENT_ID,
              kind: 'new' as const,
              userId: USER_ID,
              displayName: '新来的老师',
              businessNo: 'T0002',
              roleName: '学院审核员',
              permissions: ['assessment.review.process', 'assessment.review.track'],
            },
            {
              id: SOURCE_ID,
              kind: 'lapsed' as const,
              userId: PARTICIPANT_ID,
              displayName: '离任的老师',
              businessNo: null,
              roleName: '学院审核员',
              permissions: ['assessment.review.track'],
            },
          ],
          nextCursor: null,
          pendingTotal: 1,
          lapsedTotal: 1,
        }),
      applyAccessSync,
    })

    // the page opens on one line and one action, not on the list
    await expect
      .element(page.getByTestId('access-sync-notice'))
      .toHaveAttribute('data-kind', 'decide')
    expect(page.getByText('新来的老师').elements()).toHaveLength(0)

    await page.getByTestId('access-sync-notice').click()
    await expect.element(page.getByText('新来的老师')).toBeVisible()
    // a withdrawal is stated, and carries no checkbox to approve it
    await expect.element(page.getByText('离任的老师')).toBeVisible()
    expect(page.getByRole('checkbox').elements()).toHaveLength(2)

    // and nothing is taken until something is ticked
    await page.getByTestId('access-permission-assessment.review.process').click()
    await page.getByRole('button', { name: '接受变更' }).click()
    await vi.waitFor(() => expect(applyAccessSync).toHaveBeenCalledTimes(1))
    expect(applyAccessSync.mock.calls[0]![0]).toMatchObject({
      payload: {
        accept: [{ kind: 'new', id: ASSIGNMENT_ID, permissions: ['assessment.review.process'] }],
      },
    })
  })

  // A closed round takes on nobody new and no more of anybody - the server
  // refuses appointing, accepting and lifting a withholding there - so none
  // of them is offered. What takes authority away stays: clearing what the
  // organization withdrew, and withholding more.
  it('offers an archived batch only what takes authority away', async () => {
    const applyAccessSync = vi.fn((_request: Request) => Effect.succeed({ merged: 0, cleared: 1 }))
    await accessScreen({
      getBatch: () => Effect.succeed({ batch: batch({ status: 'archived' }) }),
      listAccess: () =>
        Effect.succeed(
          staffPage([
            subject({
              sources: [
                source({
                  accepted: ['assessment.review.process', 'assessment.review.track'],
                  current: ['assessment.review.process', 'assessment.review.track'],
                }),
              ],
              denied: ['assessment.review.track'],
              effective: ['assessment.review.process'],
            }),
          ]),
        ),
      previewAccessSync: () =>
        Effect.succeed({
          items: [
            {
              id: ASSIGNMENT_ID,
              kind: 'new' as const,
              userId: PARTICIPANT_ID,
              displayName: '新来的老师',
              businessNo: 'T0002',
              roleName: '学院审核员',
              permissions: ['assessment.review.process'],
            },
            {
              id: SOURCE_ID,
              kind: 'lapsed' as const,
              userId: USER_ID,
              displayName: '离任的老师',
              businessNo: null,
              roleName: '学院审核员',
              permissions: ['assessment.review.track'],
            },
          ],
          nextCursor: null,
          pendingTotal: 1,
          lapsedTotal: 1,
        }),
      applyAccessSync,
    })

    await expect.element(page.getByText('王审核')).toBeVisible()
    expect(page.getByRole('button', { name: '添加工作人员' }).elements()).toHaveLength(0)
    // what the organization offers is no decision the round still owes
    await expect
      .element(page.getByTestId('access-sync-notice'))
      .toHaveAttribute('data-kind', 'lapsed')
    await page.getByTestId('access-sync-notice').click()
    const changes = page.getByTestId('access-sync')
    await expect.element(changes.getByText('新来的老师')).toBeVisible()
    expect(changes.getByRole('checkbox').elements()).toHaveLength(0)
    await page.getByRole('button', { name: '清除失效记录' }).click()
    await vi.waitFor(() => expect(applyAccessSync).toHaveBeenCalledTimes(1))
    expect(applyAccessSync.mock.calls[0]![0]).toMatchObject({ payload: { accept: [] } })

    // a capability can still be withheld, but a withheld one stays withheld
    await page.getByRole('button', { name: '调整权限' }).click()
    await expect
      .element(page.getByTestId('access-permission-assessment.review.track'))
      .toBeDisabled()
    await expect
      .element(page.getByTestId('access-permission-assessment.review.process'))
      .toBeEnabled()
  })

  it('says why no role is offered when the selection itself is refused', async () => {
    // the pickers as their owners contribute them, reduced to the one press
    // this case needs: somebody chosen, somewhere chosen
    const PickPeople = ({ context }: { context: { onToggle: (id: string) => void } }) => (
      <button type="button" onClick={() => context.onToggle(USER_ID)}>
        pick people
      </button>
    )
    const PickUnits = ({
      context,
    }: {
      context: { onChange: (ids: string[], picked: []) => void }
    }) => (
      <button type="button" onClick={() => context.onChange([NODE_ID], [])}>
        pick units
      </button>
    )
    await renderScreen({
      client: fakeClient({
        app: {
          getManifest: () =>
            Effect.succeed({
              ...emptyManifest(),
              pages: PAGES,
              slots: {
                'iam/people-picker-view': [{ id: 'test/people', order: 0 }],
                'iam/org-node-picker-view': [{ id: 'test/units', order: 0 }],
              },
            }),
        },
        assessment: assessmentStubs({
          getBatch: () => Effect.succeed({ batch: batch({ status: 'active' }) }),
          staffOptions: (request: Request) =>
            request.query?.['userIds'] === undefined
              ? Effect.succeed({ nodes: [UNIT], roles: [] })
              : Effect.fail(apiError('ASSESSMENT_ACCESS_INVALID', { reason: 'too-many' })),
        }),
      }),
      routes: [
        { path: '/assessment/batches/:batchId/access', element: workspace(<BatchAccessPage />) },
      ],
      route: `/assessment/batches/${BATCH_ID}/access`,
      registry: {
        slots: {
          'iam/people-picker-view': {
            'test/people': lazy(() => Promise.resolve({ default: PickPeople })),
          },
          'iam/org-node-picker-view': {
            'test/units': lazy(() => Promise.resolve({ default: PickUnits })),
          },
        },
      },
    })

    await page.getByRole('button', { name: '添加工作人员' }).click()
    await page.getByRole('button', { name: 'pick people' }).click()
    await page.getByRole('button', { name: '下一步' }).click()
    await page.getByRole('button', { name: 'pick units' }).click()
    await page.getByRole('button', { name: '下一步' }).click()
    // the refusal is what the step says, not an empty list of roles
    await expect.element(page.getByTestId('add-staff-refused')).toBeVisible()
    expect(page.getByRole('radiogroup').elements()).toHaveLength(0)
    // and it offers the way back to a selection the server will answer
    await page.getByRole('button', { name: '修改选择' }).click()
    await expect.element(page.getByRole('button', { name: 'pick people' })).toBeVisible()
  })

  // Not one role could even be considered for this person at this unit: the
  // step said so in one grey line, and the reader was left to guess that the
  // unit was the thing to change.
  it('says no role can be given at the chosen unit, and goes back to choose another', async () => {
    const PickPeople = ({ context }: { context: { onToggle: (id: string) => void } }) => (
      <button type="button" onClick={() => context.onToggle(USER_ID)}>
        pick people
      </button>
    )
    const PickUnits = ({
      context,
    }: {
      context: { onChange: (ids: string[], picked: []) => void }
    }) => (
      <button type="button" onClick={() => context.onChange([NODE_ID], [])}>
        pick units
      </button>
    )
    await renderScreen({
      client: fakeClient({
        app: {
          getManifest: () =>
            Effect.succeed({
              ...emptyManifest(),
              pages: PAGES,
              slots: {
                'iam/people-picker-view': [{ id: 'test/people', order: 0 }],
                'iam/org-node-picker-view': [{ id: 'test/units', order: 0 }],
              },
            }),
        },
        assessment: assessmentStubs({
          getBatch: () => Effect.succeed({ batch: batch({ status: 'active' }) }),
          staffOptions: () => Effect.succeed({ nodes: [UNIT], roles: [] }),
        }),
      }),
      routes: [
        { path: '/assessment/batches/:batchId/access', element: workspace(<BatchAccessPage />) },
      ],
      route: `/assessment/batches/${BATCH_ID}/access`,
      registry: {
        slots: {
          'iam/people-picker-view': {
            'test/people': lazy(() => Promise.resolve({ default: PickPeople })),
          },
          'iam/org-node-picker-view': {
            'test/units': lazy(() => Promise.resolve({ default: PickUnits })),
          },
        },
      },
    })

    await page.getByRole('button', { name: '添加工作人员' }).click()
    await page.getByRole('button', { name: 'pick people' }).click()
    await page.getByRole('button', { name: '下一步' }).click()
    await page.getByRole('button', { name: 'pick units' }).click()
    await page.getByRole('button', { name: '下一步' }).click()
    await expect.element(page.getByTestId('add-staff-no-roles')).toBeVisible()
    await page.getByRole('button', { name: '更换单位' }).click()
    await expect.element(page.getByRole('button', { name: 'pick units' })).toBeVisible()
  })

  // Staff are appointed at the units this round's people stand in. With none
  // in reach the dialog walked the reader through choosing a person and then
  // offered an empty unit tree; it says so before the first step.
  it('says there is nowhere to appoint staff before anybody is chosen', async () => {
    await accessScreen({
      getBatch: () => Effect.succeed({ batch: batch({ status: 'active' }) }),
      staffOptions: () => Effect.succeed({ nodes: [], roles: [] }),
    })
    await page.getByRole('button', { name: '添加工作人员' }).first().click()
    const nowhere = page.getByTestId('add-staff-nowhere')
    await expect.element(nowhere).toBeVisible()
    await expect.element(nowhere.getByRole('link', { name: '前往参评名单' })).toBeVisible()
    // no steps to walk and nothing to confirm, only the way out
    expect(page.getByRole('button', { name: '下一步' }).elements()).toHaveLength(0)
    await expect.element(page.getByRole('button', { name: '关闭' }).first()).toBeVisible()
  })

  // A round's administrator need not browse the directory: whom they may
  // bring in, and where, is read from this round and drawn by the views that
  // ask for no permission of their own.
  it('brings somebody in without the directory, from the people and units of this round', async () => {
    const addStaff = vi.fn((_request: Request) => Effect.succeed({ staff: [] }))
    const probed = vi.fn((request: Request) =>
      Effect.succeed({
        nodes: [{ id: NODE_ID, name: '软件学院', parentId: null, orgTypeId: NODE_ID }],
        roles:
          request.query?.['userIds'] === undefined
            ? []
            : [{ id: 'role-reviewer', name: '学院审核员', refusal: null }],
      }),
    )
    await renderScreen({
      client: fakeClient({
        app: {
          getManifest: () =>
            Effect.succeed({
              ...emptyManifest(),
              pages: PAGES,
              // the directory's own pickers are not delivered to this reader
              slots: {
                'iam/people-picker-view': [{ id: 'auth/people-picker-view', order: 0 }],
                'iam/org-node-picker-view': [{ id: 'auth/org-node-picker-view', order: 0 }],
              },
            }),
        },
        assessment: assessmentStubs({
          getBatch: () => Effect.succeed({ batch: batch({ status: 'active' }) }),
          staffOptions: probed,
          listParticipantCandidates: () =>
            Effect.succeed({
              items: [
                {
                  userId: USER_ID,
                  displayName: '王老师',
                  businessNo: 'T001',
                  userTypeName: '教职工',
                  roster: null,
                },
              ],
              total: 1,
              page: 1,
              pageSize: 20,
            }),
          addStaff,
        }),
      }),
      routes: [
        { path: '/assessment/batches/:batchId/access', element: workspace(<BatchAccessPage />) },
      ],
      route: `/assessment/batches/${BATCH_ID}/access`,
      registry: {
        slots: {
          'iam/people-picker-view': { 'auth/people-picker-view': PeoplePickerView },
          'iam/org-node-picker-view': { 'auth/org-node-picker-view': OrgNodePickerView },
        },
      },
    })

    await page.getByRole('button', { name: '添加工作人员' }).click()
    await page.getByRole('checkbox', { name: '王老师' }).click()
    await page.getByRole('button', { name: '下一步' }).click()
    await page.getByRole('checkbox', { name: '软件学院' }).click()
    await page.getByRole('button', { name: '下一步' }).click()
    await page.getByRole('radio', { name: '学院审核员' }).click()
    await page.getByRole('button', { name: '添加', exact: true }).click()
    await vi.waitFor(() => expect(addStaff).toHaveBeenCalledTimes(1))
    expect(addStaff.mock.calls[0]![0].payload).toMatchObject({
      userIds: [USER_ID],
      orgNodeIds: [NODE_ID],
      roleId: 'role-reviewer',
    })
  })

  // Whom a role may be given to is the appointment rules' question, and the
  // directory reaches people whose place is outside what this reader
  // manages. So a reader the directory's picker is delivered to chooses from
  // it, and the round's own candidates are not even asked for.
  it('brings somebody in from the directory where the reader may browse it', async () => {
    const candidates = vi.fn(() => Effect.succeed({ items: [], total: 0, page: 1, pageSize: 20 }))
    const probed = vi.fn((request: Request) =>
      Effect.succeed({
        nodes: [{ id: NODE_ID, name: '软件学院', parentId: null, orgTypeId: NODE_ID }],
        roles:
          request.query?.['userIds'] === undefined
            ? []
            : [{ id: 'role-reviewer', name: '学院审核员', refusal: null }],
      }),
    )
    // the directory's picker as auth contributes it, reduced to one press
    const Directory = ({
      context,
    }: {
      context: { value: readonly string[]; onChange: (ids: readonly string[]) => void }
    }) => (
      <button
        type="button"
        data-chosen={context.value.length}
        onClick={() => context.onChange([USER_ID])}
      >
        pick from the directory
      </button>
    )
    await renderScreen({
      client: fakeClient({
        app: {
          getManifest: () =>
            Effect.succeed({
              ...emptyManifest(),
              pages: PAGES,
              slots: {
                'iam/people-picker': [{ id: 'test/directory', order: 0 }],
                'iam/people-picker-view': [{ id: 'auth/people-picker-view', order: 0 }],
                'iam/org-node-picker-view': [{ id: 'auth/org-node-picker-view', order: 0 }],
              },
            }),
        },
        assessment: assessmentStubs({
          getBatch: () => Effect.succeed({ batch: batch({ status: 'active' }) }),
          staffOptions: probed,
          listParticipantCandidates: candidates,
        }),
      }),
      routes: [
        { path: '/assessment/batches/:batchId/access', element: workspace(<BatchAccessPage />) },
      ],
      route: `/assessment/batches/${BATCH_ID}/access`,
      registry: {
        slots: {
          'iam/people-picker': {
            'test/directory': lazy(() => Promise.resolve({ default: Directory })),
          },
          'iam/people-picker-view': { 'auth/people-picker-view': PeoplePickerView },
          'iam/org-node-picker-view': { 'auth/org-node-picker-view': OrgNodePickerView },
        },
      },
    })

    await page.getByRole('button', { name: '添加工作人员' }).click()
    const directory = page.getByRole('button', { name: 'pick from the directory' })
    await directory.click()
    await expect.element(directory).toHaveAttribute('data-chosen', '1')
    // the round's own list of people is neither drawn nor asked for
    expect(page.getByRole('dialog').getByRole('searchbox').elements()).toHaveLength(0)
    expect(candidates).not.toHaveBeenCalled()

    await page.getByRole('button', { name: '下一步' }).click()
    await page.getByRole('checkbox', { name: '软件学院' }).click()
    await page.getByRole('button', { name: '下一步' }).click()
    await expect.element(page.getByRole('radio', { name: '学院审核员' })).toBeVisible()
    const asked = probed.mock.calls.at(-1)![0].query!
    expect([asked['userIds']].flat()).toEqual([USER_ID])
  })

  it('only offers to remove somebody this round brought in, and asks first', async () => {
    const removeStaff = vi.fn((_request: Request) => Effect.succeed({ staff: [] }))
    await accessScreen({
      listAccess: () =>
        Effect.succeed(
          staffPage([
            subject({ displayName: '组织来的', sources: [source()] }),
            subject({
              userId: PARTICIPANT_ID,
              displayName: '临时来的',
              sources: [source({ sourceId: PARTICIPANT_ID, origin: 'explicit', removable: true })],
            }),
          ]),
        ),
      removeStaff,
    })

    // two people, one of them this batch's own doing: only that one may be
    // removed here, which is a fact about where the authority came from
    await expect.element(page.getByTestId('access-source').first()).toBeVisible()
    const origins = page
      .getByTestId('access-source')
      .elements()
      .map((line) => line.getAttribute('data-origin'))
    expect(origins).toEqual(['inherited', 'explicit'])
    // one way in, on the row this batch is responsible for, and the
    // appointment itself a press further: not a cross beside the role name
    const more = page.getByTestId('access-actions')
    await expect.element(more).toBeVisible()
    expect(more.elements()).toHaveLength(1)
    await more.click()
    const remove = page.getByTestId('access-remove')
    await expect.element(remove).toHaveAttribute('data-source', PARTICIPANT_ID)
    await remove.click()

    // and it is a question before it is an action
    const confirm = page.getByRole('alertdialog')
    await expect.element(confirm).toBeVisible()
    expect(removeStaff).not.toHaveBeenCalled()
    await confirm.getByRole('button', { name: '撤销授权' }).click()
    await vi.waitFor(() => expect(removeStaff).toHaveBeenCalledTimes(1))
    expect(removeStaff.mock.calls[0]![0]).toMatchObject({ params: { sourceId: PARTICIPANT_ID } })
  })

  // Taking an appointment back asks what making it did, so running the
  // roster is not enough: the server says, source by source, which ones this
  // reader could have made, and a press that can only be refused is not on
  // the page.
  it('offers a removal only where the server says the reader may make it', async () => {
    await accessScreen({
      listAccess: () =>
        Effect.succeed(
          staffPage([
            subject({
              displayName: '学校任命的',
              sources: [source({ origin: 'explicit', removable: false })],
            }),
            subject({
              userId: PARTICIPANT_ID,
              displayName: '学院任命的',
              sources: [source({ sourceId: PARTICIPANT_ID, origin: 'explicit', removable: true })],
            }),
          ]),
        ),
    })

    await expect.element(page.getByText('学校任命的')).toBeVisible()
    // both are this round's own appointments on somebody else's row
    expect(
      page
        .getByTestId('access-source')
        .elements()
        .map((line) => line.getAttribute('data-origin')),
    ).toEqual(['explicit', 'explicit'])
    // and only the one this reader could have made can be taken back here
    const menus = page.getByTestId('access-actions')
    expect(menus.elements()).toHaveLength(1)
    await menus.click()
    const presses = page.getByTestId('access-remove').elements()
    expect(presses.map((press) => press.getAttribute('data-source'))).toEqual([PARTICIPANT_ID])
  })

  // Who may review here, whose authority lapsed, where something was turned
  // off: asked of the server, by the address, and answered with a count.
  // The list used to take nothing but a cursor, and its "N people" counted
  // only the rows of the page on screen.
  it('narrows the staff by name, role, capability and standing, and says how many', async () => {
    const listAccess = vi.fn((request: Request) =>
      Effect.succeed(
        staffPage([subject()], {
          total: 60,
          page: Number(request.query?.['page'] ?? '1'),
          roles: [
            { id: ROLE_ID, name: '学院审核员', count: 40 },
            { id: NODE_ID, name: '班级综测负责人', count: 20 },
          ],
        }),
      ),
    )
    await accessScreen({ listAccess })

    // the whole count, not the page's
    await expect.element(page.getByTestId('access-pager')).toHaveAttribute('data-total', '60')
    await expect.element(page.getByTestId('access-pager')).toHaveAttribute('data-pages', '3')

    await page.getByTestId('access-filter-role').click()
    await page.getByRole('option', { name: '班级综测负责人' }).click()
    await vi.waitFor(() => expect(listAccess.mock.calls.at(-1)![0].query).toHaveProperty('roleId'))
    expect(listAccess.mock.calls.at(-1)![0].query).toMatchObject({ roleId: NODE_ID, page: '1' })

    await page.getByTestId('access-filter-permission').click()
    await page.getByRole('option', { name: '审核申报' }).click()
    await vi.waitFor(() =>
      expect(listAccess.mock.calls.at(-1)![0].query).toMatchObject({
        roleId: NODE_ID,
        permission: 'assessment.review.process',
      }),
    )

    await page.getByTestId('access-filter-standing').click()
    await page.getByRole('option', { name: '有失效授权' }).click()
    await vi.waitFor(() =>
      expect(listAccess.mock.calls.at(-1)![0].query).toMatchObject({ standing: 'lapsed' }),
    )

    await page.getByRole('searchbox').fill('T0001')
    await vi.waitFor(() =>
      expect(listAccess.mock.calls.at(-1)![0].query).toMatchObject({ q: 'T0001' }),
    )
    // every narrowing is kept in the address, so a reload asks it again
    expect(addressNow()).toContain('standing=lapsed')
    expect(addressNow()).toContain(`role=${NODE_ID}`)
  })

  it('draws what each person may do as a grid where there is the width for one', async () => {
    await page.viewport(1600, 900)
    try {
      await accessScreen({
        listAccess: () =>
          Effect.succeed(
            staffPage([
              subject({
                sources: [
                  source({
                    accepted: ['assessment.review.process', 'assessment.review.track'],
                    current: ['assessment.review.process', 'assessment.review.track'],
                  }),
                ],
                denied: ['assessment.review.track'],
                effective: ['assessment.review.process'],
              }),
            ]),
          ),
      })
      const staff = page.getByTestId('access-staff')
      await expect.element(staff).toHaveAttribute('data-shape', 'matrix')
      const cell = (code: string) =>
        staff
          .getByTestId('access-grant')
          .elements()
          .find((element) => element.getAttribute('data-permission') === code)
          ?.getAttribute('data-state')
      expect(cell('assessment.review.process')).toBe('granted')
      expect(cell('assessment.review.track')).toBe('withheld')
      expect(cell('assessment.entry.record')).toBe('none')
      const roleWidth = staff
        .getByTestId('access-source')
        .first()
        .element()
        .getBoundingClientRect().width
      expect(roleWidth / staff.element().getBoundingClientRect().width).toBeLessThan(0.24)
    } finally {
      await page.viewport(1280, 800)
    }
  })

  it('answers an empty round with the way to staff it, and an empty search with the way back', async () => {
    await accessScreen({
      getBatch: () => Effect.succeed({ batch: batch({ status: 'active' }) }),
      listAccess: () => Effect.succeed(staffPage([], { roles: [] })),
    })

    // nobody at all: the way to bring somebody in, in the answer itself
    const blank = page.getByTestId('access-blank')
    await expect.element(blank).toHaveAttribute('data-kind', 'empty')
    await expect.element(blank.getByRole('button', { name: '添加工作人员' })).toBeVisible()

    // nobody matching: the way back to everybody
    await page.getByRole('searchbox').fill('nobody')
    await expect.element(blank).toHaveAttribute('data-kind', 'no-match')
    await blank.getByRole('button', { name: '清除筛选' }).click()
    await expect.element(blank).toHaveAttribute('data-kind', 'empty')
    expect(addressNow()).not.toContain('q=')
  })

  // Another administrator settled the changes between the notice and the
  // press: the dialog says there is nothing left, and offers nothing but
  // the way out - no pages to turn, no count of nothing, no greyed apply.
  it('says the round is in step with the organization when nothing is left to review', async () => {
    await accessScreen({
      previewAccessSync: (request: Request) =>
        Effect.succeed({
          items: [],
          nextCursor: null,
          pendingTotal: request.query?.['limit'] === '1' ? 2 : 0,
          lapsedTotal: 0,
        }),
    })
    await page.getByTestId('access-sync-notice').click()
    const dialog = page.getByTestId('access-sync')
    await expect.element(dialog.getByTestId('access-sync-quiet')).toBeVisible()
    expect(dialog.getByRole('checkbox').elements()).toHaveLength(0)
    expect(dialog.getByRole('button', { name: '接受变更' }).elements()).toHaveLength(0)
    await dialog.getByRole('button', { name: '关闭', exact: true }).click()
    await expect.element(dialog).not.toBeInTheDocument()
  })
})

describe('the notice of organization changes', () => {
  it.each([390, 900, 1600])(
    'does not move the staff table when the change summary arrives at %i px',
    async (width) => {
      await page.viewport(width, 900)
      let reply: (value: {
        items: never[]
        nextCursor: null
        pendingTotal: number
        lapsedTotal: number
      }) => void = () => {}
      const answer = new Promise<{
        items: never[]
        nextCursor: null
        pendingTotal: number
        lapsedTotal: number
      }>((resolve) => {
        reply = resolve
      })
      await accessScreen({ previewAccessSync: () => Effect.promise(() => answer) })
      await expect.element(page.getByTestId('access-toolbar')).toBeVisible()
      // Reveal enters from 8px below. Its first frame is already visible,
      // so measure the notice only after that independent entrance settles.
      await expect
        .poll(() => {
          let node: HTMLElement | null = page.getByTestId('access-toolbar').element() as HTMLElement
          while (node !== null) {
            if (getComputedStyle(node).transform !== 'none') return false
            node = node.parentElement
          }
          return true
        })
        .toBe(true)
      const top = page.getByTestId('access-toolbar').element().getBoundingClientRect().top
      reply({ items: [], nextCursor: null, pendingTotal: 3, lapsedTotal: 1 })
      await expect.element(page.getByTestId('access-sync-notice')).toBeVisible()
      expect(page.getByTestId('access-toolbar').element().getBoundingClientRect().top).toBe(top)
      const dock = page.getByTestId('page-notices').element()
      const viewport = document.querySelector('[data-slot="batch-notice-viewport"]')!
      expect(getComputedStyle(viewport).position).toBe('fixed')
      expect(dock.contains(page.getByTestId('access-sync-notice').element())).toBe(true)
      expect(dock.getBoundingClientRect().bottom).toBeCloseTo(window.innerHeight - 64, 0)
      expect(page.getByTestId('batch-band').element().contains(dock)).toBe(false)
      await page.viewport(1280, 800)
    },
  )

  it('keeps the information directly actionable in the common phone warning dock', async () => {
    await page.viewport(390, 844)
    await accessScreen({
      previewAccessSync: () =>
        Effect.succeed({ items: [], nextCursor: null, pendingTotal: 0, lapsedTotal: 12 }),
    })
    const notice = page.getByTestId('access-sync-notice')
    await expect.element(notice).toHaveAttribute('data-kind', 'lapsed')
    const bounds = notice.element().getBoundingClientRect()
    expect(notice.element().tagName).toBe('BUTTON')
    expect(notice.element().querySelector('[title]')).toBeNull()
    expect(notice.element().hasAttribute('title')).toBe(false)
    const dock = page.getByTestId('page-notices').element()
    expect(dock.contains(notice.element())).toBe(true)
    expect(getComputedStyle(dock.parentElement!).position).toBe('sticky')
    expect(bounds.left).toBeGreaterThanOrEqual(0)
    expect(bounds.right).toBeLessThanOrEqual(390)
    await notice.click()
    await expect.element(page.getByTestId('access-sync')).toBeVisible()
    await page.viewport(1280, 800)
  })

  // The entire pill is the action; its label remains legible in both languages.
  it('keeps the English warning text inside its single action', async () => {
    await page.viewport(900, 800)
    try {
      await renderScreen({
        locale: 'en-US',
        client: fakeClient({
          app: { getManifest: () => Effect.succeed({ ...emptyManifest(), pages: PAGES }) },
          assessment: assessmentStubs({
            previewAccessSync: () =>
              Effect.succeed({ items: [], nextCursor: null, pendingTotal: 3, lapsedTotal: 0 }),
          }),
        }),
        routes: [
          { path: '/assessment/batches/:batchId/access', element: workspace(<BatchAccessPage />) },
        ],
        route: `/assessment/batches/${BATCH_ID}/access`,
      })
      const notice = page.getByTestId('access-sync-notice')
      await expect.element(notice).toHaveAttribute('data-kind', 'decide')
      const button = notice.element().getBoundingClientRect()
      const words = notice
        .getByText('3 permission changes', { exact: true })
        .element()
        .getBoundingClientRect()
      expect(words.left).toBeGreaterThan(button.left)
      expect(words.right).toBeLessThan(button.right)
      expect(words.top).toBeGreaterThanOrEqual(button.top)
      expect(words.bottom).toBeLessThanOrEqual(button.bottom)
      expect(notice.element().querySelector('button')).toBeNull()
      expect(notice.element().querySelector('[title]')).toBeNull()
      expect(notice.element().hasAttribute('title')).toBe(false)
      expect(page.getByTestId('batch-band').element().contains(notice.element())).toBe(false)
      const dock = page.getByTestId('page-notices').element()
      expect(getComputedStyle(dock.parentElement!).position).toBe('sticky')
      expect(dock.contains(notice.element())).toBe(true)
      expect(button.bottom).toBeLessThanOrEqual(800)
      expect(button.top).toBeGreaterThan(
        page.getByTestId('access-toolbar').element().getBoundingClientRect().bottom,
      )
      await notice.click()
      await expect.element(page.getByTestId('access-sync')).toBeVisible()
    } finally {
      await page.viewport(1280, 800)
    }
  })
})

describe('adjusting one person', () => {
  // Opened, or refreshed while open, onto somebody the round no longer hands
  // anything: it answered "none" over a disabled save.
  it('says why there is nothing to adjust, and where the lapsed record is cleared', async () => {
    const onReview = vi.fn()
    await renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
      children: (
        <AccessAdjustDialog
          subject={subject({
            sources: [source({ active: false, lapse: 'expired', current: [] })],
            effective: [],
          })}
          archived={false}
          open
          pending={false}
          onSave={() => {}}
          onReview={onReview}
          onClose={() => {}}
        />
      ),
    })
    const dialog = page.getByTestId('access-adjust')
    await expect.element(dialog).toHaveAttribute('data-empty', 'true')
    expect(dialog.getByRole('checkbox').elements()).toHaveLength(0)
    expect(dialog.getByRole('button', { name: '保存' }).elements()).toHaveLength(0)
    await dialog.getByRole('button', { name: '查看变更' }).click()
    expect(onReview).toHaveBeenCalledTimes(1)
  })

  // A capability turned off here that nothing offers any more cannot be
  // turned back on to any effect, so it is said rather than offered.
  it('offers only what something still grants', async () => {
    await renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
      children: (
        <AccessAdjustDialog
          subject={subject({
            sources: [source()],
            denied: ['assessment.review.track'],
            effective: ['assessment.review.process'],
          })}
          archived={false}
          open
          pending={false}
          onSave={() => {}}
          onClose={() => {}}
        />
      ),
    })
    const dialog = page.getByTestId('access-adjust')
    await expect
      .element(dialog.getByTestId('access-permission-assessment.review.process'))
      .toBeVisible()
    expect(dialog.getByTestId('access-permission-assessment.review.track').elements()).toHaveLength(
      0,
    )
    await expect.element(dialog.getByTestId('access-stale')).toBeVisible()
  })
})
