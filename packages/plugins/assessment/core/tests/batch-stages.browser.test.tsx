import { Effect } from 'effect'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { assessmentApi } from '@qualy/plugin-assessment/client/api'
import type { ApiResult } from '@qualy/web-runtime/api'
import { BatchLocalTime, BatchZone } from '../src/client/batch/BatchZone.tsx'
import { ScheduleDialog } from '../src/client/phase/PhaseDialogs.tsx'
import {
  batch,
  BATCH_ID,
  ENTRY_PHASE_ID,
  listRow,
  NEW_YORK,
  PARTICIPANT_ID,
  type Request,
  REVIEW_PHASE_ID,
  screen,
  SUMMER,
  templates,
  TIMELINE_ID,
} from './support/batch-pages.tsx'
import { apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The plan of a round: its stages, their times and what each opens.

type PhaseDto = ApiResult<typeof assessmentApi, 'assessment', 'getPhases'>['phases'][number]

const phase = (over: Partial<PhaseDto> & { id: string; phaseKey: string }): PhaseDto => ({
  ordinal: 0,
  displayName: over.phaseKey,
  description: '',
  entryNote: '',
  plannedEntryAt: null,
  actualEntryAt: null,
  permissionProfile: [],
  itemScope: [],
  participantScope: [],
  sourceTemplateId: null,
  sourceTemplateVersion: null,
  ...over,
})
// 23:59 on 19 December and on 19 July, New York time
const WINTER = '2030-12-20T04:59:00.000Z'
const offsetAt = (timeZone: string, at: string | number) =>
  new Intl.DateTimeFormat('zh-CN', { timeZone, timeZoneName: 'shortOffset' })
    .formatToParts(new Date(at))
    .find((part) => part.type === 'timeZoneName')!.value
/** of the two, the one whose offset in New York is not today's */
const otherHalf = () =>
  offsetAt(NEW_YORK, Date.now()) === offsetAt(NEW_YORK, WINTER) ? SUMMER : WINTER

describe('the stage plan', () => {
  const twoPhases = (over: { planned?: string | null; entered?: string | null } = {}) => ({
    phases: [
      phase({
        id: ENTRY_PHASE_ID,
        phaseKey: 'entry',
        displayName: '正式填报',
        ...(over.entered !== undefined ? { actualEntryAt: over.entered } : {}),
        ...(over.planned !== undefined ? { plannedEntryAt: over.planned } : {}),
      }),
      phase({ id: REVIEW_PHASE_ID, phaseKey: 'review', ordinal: 1, displayName: '审核整理' }),
    ],
    planFingerprint: 'plan-two',
  })

  it('builds a stage from nothing, and sends structure without any time', async () => {
    const putPhases = vi.fn((_request: Request) => Effect.succeed({ phases: [], warnings: [] }))
    await screen({ putPhases })

    await expect.element(page.getByTestId('phase-plan-empty')).toBeVisible()

    await page.getByRole('button', { name: '新增阶段', exact: true }).click()
    // a phase is named where a name has room to be read
    await page.getByTestId('phase-row').click()
    const details = page.getByRole('dialog')
    await details.getByLabelText('阶段名称').fill('正式填报')
    await details.getByRole('button', { name: '完成' }).click()
    expect(putPhases).not.toHaveBeenCalled()
    await page.getByRole('button', { name: '保存', exact: false }).click()

    await vi.waitFor(() => expect(putPhases).toHaveBeenCalledTimes(1))
    const sent = putPhases.mock.calls[0]![0]
    expect(sent.params).toMatchObject({ batchId: BATCH_ID })
    const plan = sent.payload!['phases'] as readonly Record<string, unknown>[]
    expect(plan).toHaveLength(1)
    expect(plan[0]).toMatchObject({ displayName: '正式填报', description: '' })
    // a plan write says what the phases are, never when they happen
    expect(plan[0]).not.toHaveProperty('plannedEntryAt')
  })

  it('offers a time to one stage at a time, from the top down', async () => {
    const schedulePhase = vi.fn((_request: Request) => Effect.succeed({ phases: [] }))
    await screen({ schedulePhase, getPhases: () => Effect.succeed(twoPhases()) })

    // the first unscheduled stage is the only one that can take a time; the
    // one behind it waits, which is a fact about the plan rather than the
    // sentence the row happens to print
    await expect.element(page.getByTestId('phase-schedule')).toBeVisible()
    expect(page.getByTestId('phase-schedule').elements()).toHaveLength(1)
    expect(
      page
        .getByTestId('phase-when')
        .elements()
        .filter((el) => el.getAttribute('data-when') === 'unscheduled'),
    ).toHaveLength(2)
  })

  it('withdraws a time from the last stage that has one', async () => {
    const schedulePhase = vi.fn((_request: Request) => Effect.succeed({ phases: [] }))
    await screen({
      schedulePhase,
      getPhases: () => Effect.succeed(twoPhases({ planned: '2027-09-05T16:00:00.000Z' })),
    })

    await page.getByRole('button', { name: '取消排期' }).click()
    const dialog = page.getByRole('alertdialog')
    await expect.element(dialog).toHaveAccessibleDescription(/2027年9月6日 00:00:00.*UTC\+08:00/)
    await dialog.getByRole('button', { name: '取消排期' }).click()

    await vi.waitFor(() => expect(schedulePhase).toHaveBeenCalledTimes(1))
    expect(schedulePhase.mock.calls[0]![0]).toMatchObject({
      params: { batchId: BATCH_ID, phaseId: ENTRY_PHASE_ID },
      payload: { plannedEntryAt: null },
    })
  })

  // Which stage is in hand is the clock's answer and the batch carries it.
  // Counting the rows that have been written down says something else while
  // a boundary that has passed waits to be ratified - and permanently once
  // a round is archived, where the last stage that ran is not a stage in
  // hand at all.
  it('takes the stage in hand from the round, not from what has been written down', async () => {
    await screen({
      // entered, and the round is over: nothing is in hand
      getBatch: () =>
        Effect.succeed({ batch: batch({ status: 'archived', currentPhaseId: null }) }),
      listBatches: () =>
        Effect.succeed({ items: [listRow({ status: 'archived' })], nextCursor: null, total: 1 }),
      getPhases: () => Effect.succeed(twoPhases({ entered: '2027-09-01T16:00:00.000Z' })),
    })

    await vi.waitFor(() => expect(page.getByTestId('phase-standing').elements()).toHaveLength(2))
    const standings = page
      .getByTestId('phase-standing')
      .elements()
      .map((node) => node.getAttribute('data-standing'))
    expect(standings).not.toContain('current')
  })

  it('enters the stage at the front of the queue on the spot', async () => {
    const advancePhase = vi.fn((_request: Request) => Effect.succeed({ phases: [] }))
    await screen({
      advancePhase,
      getBatch: () => Effect.succeed({ batch: batch({ status: 'active' }) }),
      listBatches: () =>
        Effect.succeed({ items: [listRow({ status: 'active' })], nextCursor: null, total: 1 }),
      getPhases: () => Effect.succeed(twoPhases()),
    })

    // starting now lives with scheduling: they are the same decision
    await page.getByTestId('phase-schedule').click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('radio', { name: /立即开始/ }).click()
    await dialog.getByRole('button', { name: '立即开始' }).click()

    await vi.waitFor(() => expect(advancePhase).toHaveBeenCalledTimes(1))
    expect(advancePhase.mock.calls[0]![0]).toMatchObject({
      payload: { to: ENTRY_PHASE_ID },
    })
  })

  it('offers only the permissions a stage may govern', async () => {
    await screen({ getPhases: () => Effect.succeed(twoPhases()) })

    await page.getByTestId('phase-row').first().click()
    const panel = page.getByRole('dialog')

    // the gate's own registry, and nothing else: the actions themselves,
    // not the words the interface happens to name them with
    const offered = panel
      .getByRole('checkbox')
      .elements()
      .map((box) => box.getAttribute('data-permission'))
    expect(offered).toContain('assessment.entry.submit')
    expect(offered).toContain('assessment.review.process')
    // its own switch: an appeal window opens reviewing without opening escalations
    expect(offered).toContain('assessment.review.escalate')
    // mid-escalation rejection stopped being a phase's word: the ladder's
    // own rules carry it now (§32.66)
    expect(offered).not.toContain('assessment.review.reject-intermediate')
    // nothing from outside the gate's registry - no login, no organization
    // administration, no batch administration
    expect(offered.some((code) => code !== null && !code.startsWith('assessment.'))).toBe(false)
    // and nothing the product does not offer yet: filing on a participant's
    // behalf has no act behind it (ruling of 2026-09-25 #22)
    expect(offered).not.toContain('assessment.entry.proxy')
    expect(offered).toHaveLength(12)
  })

  it('fills one stage from a stage preset, as a starting point only', async () => {
    const putPhases = vi.fn((_request: Request) => Effect.succeed({ phases: [], warnings: [] }))
    await screen({ putPhases, getPhases: () => Effect.succeed(twoPhases()) })

    await page.getByTestId('phase-row').first().click()
    const panel = page.getByRole('dialog')
    await panel.getByLabelText('应用阶段模板').selectOptions('填报阶段预设')
    await panel.getByRole('button', { name: '应用' }).click()
    await expect.element(panel.getByRole('checkbox', { name: '提交审核' })).toBeChecked()
    await expect.element(panel.getByRole('checkbox', { name: '发起申诉' })).not.toBeChecked()
    await panel.getByRole('button', { name: '完成' }).click()

    await page.getByRole('button', { name: '保存', exact: false }).click()
    await vi.waitFor(() => expect(putPhases).toHaveBeenCalledTimes(1))
    const plan = putPhases.mock.calls[0]![0].payload!['phases'] as readonly Record<
      string,
      unknown
    >[]
    expect(plan[0]).toMatchObject({
      displayName: '正式填报',
      permissionProfile: ['assessment.entry.create', 'assessment.entry.submit'],
    })
  })

  it.each(['phase', 'timeline'] as const)(
    'offers the 51st %s template and retries a failed later page',
    async (kind) => {
      let failNext = true
      const listTemplates = vi.fn((request: Request) => {
        const requestedKind = request.query?.['kind']
        const next = request.query?.['cursor'] !== undefined
        if (requestedKind !== kind) return templates(request)
        if (next && failNext) return Effect.fail(apiError('SERVICE_UNAVAILABLE'))
        const names = next ? [51] : Array.from({ length: 50 }, (_, index) => index + 1)
        return Effect.succeed({
          items: names.map((number) => ({
            id: `template-${number}`,
            name: `Template ${number}`,
            kind,
            version: 1,
            phases: [
              {
                phaseKey: 'entry',
                displayName: `Template stage ${number}`,
                description: '',
                permissionProfile: ['assessment.entry.create'],
                itemScope: [],
                participantScope: [],
              },
            ],
          })),
          nextCursor: next ? null : 'next-template-page',
        })
      })
      const putPhases = vi.fn((_request: Request) => Effect.succeed({ phases: [], warnings: [] }))
      await screen({ listTemplates, putPhases, getPhases: () => Effect.succeed(twoPhases()) })
      if (kind === 'phase') await page.getByTestId('phase-row').first().click()
      else {
        await page.getByRole('button', { name: '编辑阶段', exact: false }).click()
        await page.getByRole('button', { name: '从模板添加', exact: false }).click()
      }
      const dialog = page.getByRole('dialog')
      await dialog.getByRole('button', { name: '加载更多', exact: true }).click()
      await expect.element(dialog.getByRole('button', { name: '重试', exact: true })).toBeVisible()
      failNext = false
      await dialog.getByRole('button', { name: '重试', exact: true }).click()
      await dialog
        .getByLabelText(kind === 'phase' ? '应用阶段模板' : '时间线', { exact: false })
        .selectOptions('Template 51')
      if (kind === 'phase') {
        await dialog.getByRole('button', { name: '应用', exact: true }).click()
        await expect
          .element(dialog.getByRole('textbox', { name: '阶段名称' }))
          .toHaveValue('Template stage 51')
      } else {
        await dialog.getByRole('button', { name: '从模板添加', exact: false }).click()
        await vi.waitFor(() => expect(putPhases).toHaveBeenCalledTimes(1))
        expect(putPhases.mock.calls[0]![0].payload).toMatchObject({ fromTemplateId: 'template-51' })
      }
      expect(
        listTemplates.mock.calls.some(
          ([request]) =>
            request.query?.['kind'] === kind && request.query?.['cursor'] === 'next-template-page',
        ),
      ).toBe(true)
    },
  )

  it('adds a timeline template to the end, server-side', async () => {
    const putPhases = vi.fn((_request: Request) => Effect.succeed({ phases: [], warnings: [] }))
    await screen({ putPhases, getPhases: () => Effect.succeed(twoPhases()) })

    await page.getByRole('button', { name: '编辑阶段', exact: false }).click()
    await page.getByRole('button', { name: '从模板添加', exact: false }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabelText('时间线', { exact: false }).selectOptions('常规四阶段')
    await dialog.getByRole('button', { name: '从模板添加', exact: false }).click()

    await vi.waitFor(() => expect(putPhases).toHaveBeenCalledTimes(1))
    // the server copies the template, so the provenance it records is its own
    expect(putPhases.mock.calls[0]![0]).toMatchObject({
      params: { batchId: BATCH_ID },
      payload: { fromTemplateId: TIMELINE_ID },
    })
  })

  // A save restates the whole plan. Naming the plan the edit began from is
  // what lets the server refuse one written over somebody else's change,
  // instead of quietly putting the old plan back.
  it('names the plan an edit began from when it saves', async () => {
    const putPhases = vi.fn((_request: Request) =>
      Effect.fail(
        Object.assign(new Error('ASSESSMENT_PLAN_INVALID'), {
          _tag: 'ASSESSMENT_PLAN_INVALID',
          refusals: [{ reason: 'plan-changed', phaseId: null }],
        }),
      ),
    )
    await screen({ putPhases, getPhases: () => Effect.succeed(twoPhases()) })

    await page.getByTestId('phase-row').nth(1).click()
    const panel = page.getByRole('dialog')
    await panel.getByLabelText('阶段名称').fill('审核整理期')
    await panel.getByRole('button', { name: '完成' }).click()
    await page.getByRole('button', { name: '保存', exact: false }).click()

    await vi.waitFor(() => expect(putPhases).toHaveBeenCalledTimes(1))
    expect(putPhases.mock.calls[0]![0]).toMatchObject({
      payload: { expectedPlanFingerprint: 'plan-two' },
    })
    // refused, the edit is still there to be discarded or kept
    await expect.element(page.getByText('审核整理期').first()).toBeVisible()
  })

  it('says what was refused, next to the stage it names', async () => {
    await screen({
      getPhases: () => Effect.succeed(twoPhases()),
      putPhases: () =>
        Effect.fail(
          Object.assign(new Error('ASSESSMENT_PLAN_INVALID'), {
            _tag: 'ASSESSMENT_PLAN_INVALID',
            refusals: [{ reason: 'scheduled-phase-immutable', phaseId: REVIEW_PHASE_ID }],
          }),
        ),
    })

    await page.getByTestId('phase-row').nth(1).click()
    const panel = page.getByRole('dialog')
    await panel.getByLabelText('阶段名称').fill('审核整理期')
    await panel.getByRole('button', { name: '完成' }).click()
    await page.getByRole('button', { name: '保存', exact: false }).click()
    await expect
      .element(page.getByTestId('phase-refusal'))
      .toHaveAttribute('data-reason', 'scheduled-phase-immutable')
  })

  it('marks the rows an edit changed, and holds the tab until they are saved', async () => {
    await screen({ getPhases: () => Effect.succeed(twoPhases()) })
    await vi.waitFor(() => expect(page.getByTestId('phase-row').elements()).toHaveLength(2))

    // whether the browser would ask before the tab went, as the page answers it
    const held = () => {
      const leaving = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(leaving)
      return leaving.defaultPrevented
    }
    expect(held()).toBe(false)

    await page.getByTestId('phase-row').nth(1).getByText('审核整理').click()
    const panel = page.getByRole('dialog')
    await panel.getByLabelText('阶段名称').fill('审核整理期')
    await panel.getByRole('button', { name: '完成' }).click()

    // the row that changed says so, and the one that did not stays quiet
    const unsaved = () =>
      page
        .getByTestId('phase-standing')
        .elements()
        .map((node) => node.getAttribute('data-unsaved'))
    await vi.waitFor(() => expect(unsaved()).toEqual(['false', 'true']))
    expect(held()).toBe(true)

    // discarded, there is nothing left to lose
    await page.getByRole('button', { name: '取消', exact: true }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '放弃修改' }).click()
    await vi.waitFor(() => expect(unsaved()).toEqual(['false', 'false']))
    expect(held()).toBe(false)
  })

  describe('a stage that opens only some items', () => {
    const PAPER_ID = 'c0000000-0000-4000-8000-000000000000'
    const GROUP_ID = 'c1111111-1111-4111-8111-111111111111'
    const LANGUAGE_ID = 'c2222222-2222-4222-8222-222222222222'
    const CONTEST_ID = 'c3333333-3333-4333-8333-333333333333'
    const item = (id: string, title: string, sortOrder: number) => ({
      id,
      batchId: BATCH_ID,
      itemType: 'evidence',
      title,
      scoreGroupId: GROUP_ID,
      maxEntries: null,
      sortOrder,
      status: 'active',
      voidReason: null,
      currentRevision: null,
      createdAt: '2026-03-01T00:00:00.000Z',
    })
    const paper = {
      listItems: () =>
        Effect.succeed({
          items: [item(LANGUAGE_ID, '语言技能证书', 0), item(CONTEST_ID, '学科竞赛获奖', 1)],
          capabilities: { canManage: true },
        }),
      listScoreGroups: () =>
        Effect.succeed({
          groups: [
            {
              id: PAPER_ID,
              parentGroupId: null,
              name: '综合素质',
              cap: null,
              floor: null,
              sortOrder: 0,
              itemCount: 0,
            },
            {
              id: GROUP_ID,
              parentGroupId: PAPER_ID,
              name: '创新实践',
              cap: null,
              floor: null,
              sortOrder: 0,
              itemCount: 2,
            },
          ],
          version: 1,
          capabilities: { canManage: true },
        }),
    }
    /** a filing stage, then a supplementary one as the test states it */
    const plan = (supplement: Partial<PhaseDto> = {}) => ({
      phases: [
        phase({
          id: ENTRY_PHASE_ID,
          phaseKey: 'entry',
          displayName: '正式填报',
          permissionProfile: ['assessment.entry.create', 'assessment.entry.submit'],
        }),
        phase({
          id: REVIEW_PHASE_ID,
          phaseKey: 'supplement',
          ordinal: 1,
          displayName: '补充提交',
          permissionProfile: ['assessment.entry.create', 'assessment.entry.submit'],
          ...supplement,
        }),
      ],
      planFingerprint: 'plan-scoped',
    })
    const sent = (putPhases: { mock: { calls: [Request][] } }) =>
      putPhases.mock.calls[0]![0].payload!['phases'] as readonly Record<string, unknown>[]

    it('limits a stage to the items ticked, and sends only the allowance it changed', async () => {
      const putPhases = vi.fn((_request: Request) => Effect.succeed({ phases: [], warnings: [] }))
      await screen({ ...paper, putPhases, getPhases: () => Effect.succeed(plan()) })

      await page.getByTestId('phase-row').nth(1).getByText('补充提交').click()
      const panel = page.getByRole('dialog')
      await panel.getByRole('radio', { name: '仅部分项目' }).click()
      // chosen, and nothing ticked yet: the stage would still open everything
      await expect.element(panel.getByTestId('phase-scope-unpicked')).toBeVisible()
      await panel.getByRole('checkbox', { name: '语言技能证书' }).click()
      await panel.getByRole('button', { name: '完成' }).click()

      // the row says it is limited, and to how many
      await expect
        .element(page.getByTestId('phase-row').nth(1).getByTestId('phase-scope'))
        .toHaveAttribute('data-items', '1')

      await page.getByRole('button', { name: '保存', exact: false }).click()
      await vi.waitFor(() => expect(putPhases).toHaveBeenCalledTimes(1))
      const phases = sent(putPhases)
      expect(phases[1]).toMatchObject({ itemScope: [LANGUAGE_ID] })
      // a stage nobody limited says nothing about it, so its stored
      // allowance is left alone rather than restated
      expect(phases[0]).not.toHaveProperty('itemScope')
      expect(phases[0]).not.toHaveProperty('participantScope')
      expect(phases[1]).not.toHaveProperty('participantScope')
    })

    it('opens every item again when the limit is taken off', async () => {
      const putPhases = vi.fn((_request: Request) => Effect.succeed({ phases: [], warnings: [] }))
      await screen({
        ...paper,
        putPhases,
        getPhases: () => Effect.succeed(plan({ itemScope: [LANGUAGE_ID] })),
      })

      await expect
        .element(page.getByTestId('phase-row').nth(1).getByTestId('phase-scope'))
        .toHaveAttribute('data-items', '1')
      await page.getByTestId('phase-row').nth(1).getByText('补充提交').click()
      const panel = page.getByRole('dialog')
      await expect.element(panel.getByRole('checkbox', { name: '语言技能证书' })).toBeChecked()
      await panel.getByRole('radio', { name: '全部项目' }).click()
      await panel.getByRole('button', { name: '完成' }).click()
      expect(page.getByTestId('phase-scope').elements()).toHaveLength(0)

      await page.getByRole('button', { name: '保存', exact: false }).click()
      await vi.waitFor(() => expect(putPhases).toHaveBeenCalledTimes(1))
      // cleared is said out loud: an absent allowance would keep the old one
      expect(sent(putPhases)[1]).toMatchObject({ itemScope: [] })
    })

    it('offers no item limit to a stage that opens no filing', async () => {
      await screen({
        ...paper,
        getPhases: () => Effect.succeed(plan({ permissionProfile: ['assessment.review.process'] })),
      })

      await page.getByTestId('phase-row').nth(1).getByText('补充提交').click()
      const panel = page.getByRole('dialog')
      await expect.element(panel.getByRole('radio', { name: '仅部分项目' })).toBeDisabled()
    })

    it('holds still the allowance a stage that has ended ran under', async () => {
      await screen({
        ...paper,
        getBatch: () =>
          Effect.succeed({ batch: batch({ status: 'active', currentPhaseId: REVIEW_PHASE_ID }) }),
        getPhases: () =>
          Effect.succeed({
            phases: [
              phase({
                id: ENTRY_PHASE_ID,
                phaseKey: 'entry',
                displayName: '正式填报',
                actualEntryAt: '2026-03-01T00:00:00.000Z',
                permissionProfile: ['assessment.entry.create'],
                itemScope: [CONTEST_ID],
              }),
              phase({
                id: REVIEW_PHASE_ID,
                phaseKey: 'review',
                ordinal: 1,
                displayName: '审核整理',
                actualEntryAt: '2026-03-08T00:00:00.000Z',
              }),
            ],
            planFingerprint: 'plan-ended',
          }),
      })

      await page.getByTestId('phase-row').first().getByText('正式填报').click()
      const panel = page.getByRole('dialog')
      await expect.element(panel.getByRole('radio', { name: '全部项目' })).toBeDisabled()
      await expect.element(panel.getByRole('checkbox', { name: '学科竞赛获奖' })).toBeDisabled()
    })

    it('opens a stage kept to some people to everybody again', async () => {
      const putPhases = vi.fn((_request: Request) => Effect.succeed({ phases: [], warnings: [] }))
      await screen({
        ...paper,
        putPhases,
        getPhases: () => Effect.succeed(plan({ participantScope: [PARTICIPANT_ID] })),
      })

      await expect
        .element(page.getByTestId('phase-row').nth(1).getByTestId('phase-scope'))
        .toHaveAttribute('data-people', 'limited')
      await page.getByTestId('phase-row').nth(1).getByText('补充提交').click()
      const panel = page.getByRole('dialog')
      await panel.getByRole('radio', { name: '全部参评人' }).click()
      await panel.getByRole('button', { name: '完成' }).click()

      await page.getByRole('button', { name: '保存', exact: false }).click()
      await vi.waitFor(() => expect(putPhases).toHaveBeenCalledTimes(1))
      expect(sent(putPhases)[1]).toMatchObject({ participantScope: [] })
      expect(sent(putPhases)[1]).not.toHaveProperty('itemScope')
    })
  })

  // A round's times are the school's times. The suite's device keeps
  // Shanghai's clock (the browser config pins it); Kathmandu runs 2:15
  // behind it, an offset no other zone shares, so a time read or typed on
  // the device's clock instead of the batch's cannot pass for the right one.
  const ZONE = 'Asia/Kathmandu'
  const zoned = () => Effect.succeed({ batch: batch({ timezone: ZONE }) })

  it("reads a stage's time on the batch's clock, and says whose clock that is", async () => {
    await screen({
      getBatch: zoned,
      // 18:15 UTC: midnight in Kathmandu, 02:15 the next day on the device
      getPhases: () => Effect.succeed(twoPhases({ planned: '2027-09-04T18:15:00.000Z' })),
    })

    // the time as the reader reads it, against the same moment spelled on
    // each clock: the batch's, and the device's it must not be
    const spelled = (timeZone: string) =>
      new Intl.DateTimeFormat('zh-CN', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone,
      }).format(new Date('2027-09-04T18:15:00.000Z'))
    expect(spelled(ZONE)).not.toBe(spelled('Asia/Shanghai'))
    await vi.waitFor(() => {
      const planned = page
        .getByTestId('phase-when')
        .elements()
        .find((node) => node.getAttribute('data-when') === 'planned')
      expect(planned?.querySelector('[data-slot="phase-time"]')?.textContent).toBe(spelled(ZONE))
    })
    await expect.element(page.getByTestId('batch-zone')).toHaveAttribute('data-zone', ZONE)
    await expect.element(page.getByTestId('batch-zone')).toHaveAttribute('data-device', 'different')
    // The page keeps the clock beside the plan; the entry notice is in the toaster.
    const notice = page.getByText(/^本批次的时间按.+显示，可能与你的本地时间不同。$/)
    await expect.element(notice).toBeVisible()
    expect(notice.element().closest('[data-slot="toaster"]')).not.toBeNull()
  })

  it('keeps each local time endpoint on its own line with balanced padding', async () => {
    await page.viewport(320, 800)
    try {
      await renderScreen({
        client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
        children: (
          <BatchLocalTime
            zone="UTC"
            at="2026-09-09T16:00:00.000Z"
            until={Date.parse('2026-09-30T16:00:00.000Z')}
          >
            9月9日 16:00 – 9月30日 16:00
          </BatchLocalTime>
        ),
      })
      await page.getByText('9月9日 16:00 – 9月30日 16:00').hover()
      const tip = page.getByRole('tooltip')
      await expect
        .element(tip)
        .toHaveTextContent('本地时间：2026年9月10日 00:00 至 2026年10月1日 00:00')
      const box = tip.element()
      const endpoint = (label: string) => {
        const range = document.createRange()
        range.selectNodeContents(tip.getByText(label, { exact: true }).element())
        expect(range.getClientRects().length).toBe(1)
        return range.getBoundingClientRect()
      }
      const start = endpoint('本地时间：2026年9月10日 00:00')
      const end = endpoint('至 2026年10月1日 00:00')
      expect(start.bottom).toBeLessThanOrEqual(end.top)
      expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth + 1)
      const bounds = box.getBoundingClientRect()
      for (const words of [start, end]) {
        const left = words.left - bounds.left
        const right = bounds.right - words.right
        expect(Math.min(left, right)).toBeGreaterThan(0)
        expect(Math.abs(left - right)).toBeLessThan(2)
      }
    } finally {
      await page.viewport(1280, 800)
    }
  })

  it('offers local time for a planned batch start in the context bar', async () => {
    await page.viewport(1280, 800)
    const opens = '2030-09-04T17:15:00.000Z'
    await screen({
      getBatch: () => Effect.succeed({ batch: batch({ status: 'active', timezone: ZONE }) }),
      getTimeline: () =>
        Effect.succeed({
          timeline: [
            {
              phaseId: ENTRY_PHASE_ID,
              displayName: '正式填报',
              description: '',
              entryNote: '',
              status: 'future' as const,
              entry: { kind: 'planned' as const, at: opens },
            },
          ],
        }),
    })

    const clock = page.getByTestId('stage-clock')
    await expect.element(clock).toHaveAttribute('data-span', 'starts')
    const planned = clock.getByText('2030年9月4日 23:00', { exact: true })
    await expect.element(planned).toHaveAttribute('data-local-time', '')
    await planned.hover()
    await expect
      .element(page.getByRole('tooltip'))
      .toHaveTextContent('本地时间：2030年9月5日 01:15')
  })

  it('says nothing about the device when it keeps the batch its own clock', async () => {
    await screen({
      getPhases: () => Effect.succeed(twoPhases({ planned: '2027-09-04T16:00:00.000Z' })),
    })

    await expect.element(page.getByTestId('batch-zone')).toHaveAttribute('data-device', 'same')
  })

  it("takes a stage's time as typed on the batch's clock", async () => {
    const schedulePhase = vi.fn((_request: Request) => Effect.succeed({ phases: [] }))
    await screen({ schedulePhase, getBatch: zoned, getPhases: () => Effect.succeed(twoPhases()) })

    await page.getByTestId('phase-schedule').click()
    const dialog = page.getByRole('dialog')
    // the field says whose clock it takes
    const zoneHint = dialog.getByTestId('batch-zone')
    await expect.element(zoneHint).toHaveAttribute('data-zone', ZONE)
    expect(zoneHint.element().hasAttribute('data-offset')).toBe(false)
    await expect
      .element(dialog.getByLabelText('开始时间'))
      .toHaveAccessibleDescription(/开始时间以.*为准/)

    // the calendar opens on this month; the 15th is in every one of them
    const today = new Date()
    const month = String(today.getMonth() + 1).padStart(2, '0')
    const day = new Intl.DateTimeFormat('zh-CN', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).format(new Date(today.getFullYear(), today.getMonth(), 15))
    await dialog.getByLabelText('开始时间').click()
    // picking the day hands the caret to the hour, where the time is typed;
    // Enter hands the time back and closes the calendar over the dialog
    await page.getByRole('button', { name: day }).click()
    await expect.element(page.getByRole('spinbutton', { name: '小时' })).toHaveFocus()
    await userEvent.keyboard('140000{Enter}')
    await dialog.getByRole('button', { name: '确认排期' }).click()

    await vi.waitFor(() => expect(schedulePhase).toHaveBeenCalledTimes(1))
    // 14:00 in Kathmandu is 08:15 UTC; on the device's clock it would be 06:00
    expect(schedulePhase.mock.calls[0]![0]).toMatchObject({
      params: { batchId: BATCH_ID, phaseId: ENTRY_PHASE_ID },
      payload: { plannedEntryAt: `${String(today.getFullYear())}-${month}-15T08:15:00.000Z` },
    })
  })

  // A batch kept on New York's clock, on the morning its clocks jump from
  // 02:00 to 03:00: 02:30 is on nobody's wall there. The dialog keeps it as
  // 03:00 and says so where the time is typed, rather than saving another
  // time without a word.
  it('says where a time the batch clocks skip will be saved instead', async () => {
    function Scheduling() {
      // midnight that morning, New York time: the calendar opens on it
      const [value, setValue] = useState<string | null>('2027-03-14T05:00:00.000Z')
      return (
        <BatchZone zone="America/New_York">
          <ScheduleDialog
            open
            name="审核"
            canStartNow={false}
            value={value}
            pending={false}
            onChange={setValue}
            onCancel={() => {}}
            onSchedule={() => {}}
            onStartNow={() => {}}
          />
        </BatchZone>
      )
    }
    await renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
      children: <Scheduling />,
    })

    const dialog = page.getByRole('dialog')
    expect(page.getByTestId('time-skipped').elements()).toHaveLength(0)
    await dialog.getByLabelText('开始时间').click()
    await userEvent.click(page.getByRole('spinbutton', { name: '小时' }))
    await userEvent.keyboard('023000')

    await expect
      .element(page.getByTestId('time-skipped'))
      .toHaveAttribute('data-moved-to', '2027-03-14T07:00:00.000Z')

    // a time the wall does show takes the note away again
    await userEvent.click(page.getByRole('spinbutton', { name: '小时' }))
    await userEvent.keyboard('04')
    await vi.waitFor(() => expect(page.getByTestId('time-skipped').elements()).toHaveLength(0))
  })

  it('does not carry an immediate start to a later stage', async () => {
    const scheduled = vi.fn()
    const advanced = vi.fn()
    function Scheduling() {
      const [target, setTarget] = useState<'first' | 'later' | null>(null)
      return (
        <BatchZone zone="UTC">
          <button type="button" onClick={() => setTarget('first')}>
            First stage
          </button>
          <button type="button" onClick={() => setTarget('later')}>
            Later stage
          </button>
          <ScheduleDialog
            open={target !== null}
            name={target ?? ''}
            canStartNow={target === 'first'}
            value="2027-03-14T05:00:00.000Z"
            pending={false}
            onChange={() => {}}
            onCancel={() => setTarget(null)}
            onSchedule={scheduled}
            onStartNow={advanced}
          />
        </BatchZone>
      )
    }
    await renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
      children: <Scheduling />,
    })
    await page.getByRole('button', { name: 'First stage' }).click()
    let dialog = page.getByRole('dialog')
    await dialog.getByRole('radio', { name: /立即开始/ }).click()
    await dialog.getByRole('button', { name: '取消' }).click()
    await expect.element(dialog).not.toBeInTheDocument()
    await page.getByRole('button', { name: 'Later stage' }).click()
    dialog = page.getByRole('dialog')
    await expect.element(dialog.getByLabelText('开始时间')).toBeVisible()
    await dialog.getByRole('button', { name: '确认排期' }).click()
    expect(scheduled).toHaveBeenCalledOnce()
    expect(advanced).not.toHaveBeenCalled()
  })

  it('refuses scheduled input when the device cannot interpret the batch zone', async () => {
    const schedule = vi.fn()
    await renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
      children: (
        <BatchZone zone="Unknown/Zone">
          <ScheduleDialog
            open
            name="审核"
            canStartNow={false}
            value="2027-03-14T05:00:00.000Z"
            pending={false}
            onChange={() => {}}
            onCancel={() => {}}
            onSchedule={schedule}
            onStartNow={() => {}}
          />
        </BatchZone>
      ),
    })
    const dialog = page.getByRole('dialog')
    await expect.element(dialog.getByLabelText('开始时间')).toBeDisabled()
    await expect.element(dialog.getByRole('button', { name: '确认排期' })).toBeDisabled()
    await expect.element(dialog.getByText(/当前浏览器无法识别批次时区/)).toBeVisible()
    expect(schedule).not.toHaveBeenCalled()
  })

  it('submits the UTC time typed on the spring transition day', async () => {
    const schedule = vi.fn()
    function Scheduling() {
      const [value, setValue] = useState<string | null>('2027-03-14T00:00:00.000Z')
      return (
        <BatchZone zone="UTC">
          <ScheduleDialog
            open
            name="审核"
            canStartNow={false}
            value={value}
            pending={false}
            onChange={setValue}
            onCancel={() => {}}
            onSchedule={() => schedule(value)}
            onStartNow={() => {}}
          />
        </BatchZone>
      )
    }
    await renderScreen({
      client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
      children: <Scheduling />,
    })
    const dialog = page.getByRole('dialog')
    await dialog.getByLabelText('开始时间').click()
    await userEvent.click(page.getByRole('spinbutton', { name: '小时' }))
    await userEvent.keyboard('023000{Enter}')
    await dialog.getByRole('button', { name: '确认排期' }).click()
    expect(schedule).toHaveBeenCalledWith('2027-03-14T02:30:00.000Z')
  })

  it.each(['zh-CN', 'en-US'] as const)(
    'describes the start time and its offset in %s',
    async (locale) => {
      const value = otherHalf()
      await renderScreen({
        locale,
        client: fakeClient({ app: { getManifest: () => Effect.succeed(emptyManifest()) } }),
        children: (
          <BatchZone zone={NEW_YORK}>
            <ScheduleDialog
              open
              name="审核"
              canStartNow={false}
              value={value}
              pending={false}
              onChange={() => {}}
              onCancel={() => {}}
              onSchedule={() => {}}
              onStartNow={() => {}}
            />
          </BatchZone>
        ),
      })

      const dialog = page.getByRole('dialog')
      const note = dialog.getByTestId('batch-zone')
      await expect.element(note).toHaveAttribute('data-zone', NEW_YORK)
      const offset = value === WINTER ? 'UTC-05:00' : 'UTC-04:00'
      await expect.element(note).toHaveAttribute('data-offset', offset)
      await expect
        .element(dialog.getByLabelText(locale === 'zh-CN' ? '开始时间' : 'Start time'))
        .toHaveAccessibleDescription(
          locale === 'zh-CN'
            ? /开始时间以.*UTC-0[45]:00.*为准。/
            : /The start time is in .*UTC-0[45]:00.*\./,
        )
    },
  )
})
