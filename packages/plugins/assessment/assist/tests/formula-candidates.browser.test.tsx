import FormulaCandidatesPage from '../src/client/FormulaCandidatesPage.tsx'
import { describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { Effect } from 'effect'
import { emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The review screen: the author asks for a review or a change of the saved
// draft; each attempt shows how every case came out, what the model assumed,
// and how its source differs from the draft; adopting sends one key; and an
// attempt that changed the contract offers no way to adopt it.

const FUNCTION_ID = '01930000-0000-7000-8000-000000000011'
const RUN_ID = '01930000-0000-7000-8000-000000000012'
const ROUND_ID = '01930000-0000-7000-8000-000000000013'

const run = {
  id: RUN_ID,
  functionId: FUNCTION_ID,
  status: 'succeeded' as const,
  mode: 'review' as const,
  createdAt: '2026-12-20T08:00:00.000Z',
  finishedAt: '2026-12-20T08:00:20.000Z',
  errorCode: null,
  baseDraftRevision: 4,
  steps: [
    { code: 'queued', at: '2026-12-20T08:00:00.000Z' },
    { code: 'generate', at: '2026-12-20T08:00:01.000Z' },
    { code: 'end-passed', at: '2026-12-20T08:00:20.000Z' },
  ],
}

const round = (over: Record<string, unknown> = {}) => ({
  id: ROUND_ID,
  generation: 1,
  source: 'const STEP = 2\nrun\n',
  verdict: {
    compiled: true,
    contractKept: true,
    regressionPassed: true,
    confirmedPassed: 1,
    confirmedCount: 1,
    suggestedRun: 1,
    suggestedPassed: 0,
    results: [
      { passed: true, expected: '2.8', actual: '2.8' },
      { passed: false, expected: '0', actual: '0.5' },
    ],
  },
  evaluationError: null,
  excluded: [{ rule: '同一活动只计最高分。', handledBy: 'aggregation', reason: '多条申报' }],
  pending: [{ kind: 'assumption', about: '负分', detail: '递减到零为止' }],
  suggestedCases: [
    {
      name: '市级集体第6名',
      values: [{ parameter: 'rank', value: '6' }],
      expected: '0',
    },
  ],
  omittedSuggestions: [],
  adoptable: true,
  adoption: null,
  ...over,
})

const detail = (rounds: readonly unknown[]) => ({
  run,
  request: {
    instruction: null,
    rule: null,
    baseSource: 'const STEP = 3\nrun\n',
    confirmed: [{ name: '国家级第二名', input: { rank: 2 }, expected: '2.8' }],
  },
  rounds,
  proposal: null,
})

const screen = (assist: Record<string, unknown>) =>
  renderScreen({
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            pages: [
              {
                id: 'assessment-assist/formula-candidates',
                path: '/library/formulas/:functionId/assist',
                layout: 'app',
              },
              {
                id: 'assessment-formula/editor',
                path: '/library/formulas/:functionId',
                layout: 'app',
              },
            ],
          }),
      },
      assist: {
        listFormulaCandidates: () =>
          Effect.succeed({ availability: { state: 'ready' }, items: [run], nextCursor: null }),
        getFormulaCandidate: () => Effect.succeed(detail([round()])),
        startFormulaCandidate: () => Effect.succeed(run),
        adoptFormulaRound: () => Effect.never,
        ...assist,
      },
    }),
    routes: [{ path: '/library/formulas/:functionId/assist', element: <FormulaCandidatesPage /> }],
    route: `/library/formulas/${FUNCTION_ID}/assist`,
  })

describe('the formula review screen', () => {
  it('asks for a change in words, and adopts an attempt under one key', async () => {
    const start = vi.fn(() => Effect.succeed(run))
    const adopt = vi.fn(() => Effect.succeed({ draftRevision: 5 }))
    await screen({ startFormulaCandidate: start, adoptFormulaRound: adopt })
    await page.getByRole('button', { name: '按要求修改' }).click()
    await expect.element(page.getByRole('button', { name: '开始' })).toBeDisabled()
    await page.getByRole('textbox', { name: '修改要求' }).fill('集体每名递减 0.1 分')
    await page.getByRole('button', { name: '开始' }).click()
    expect(start).toHaveBeenCalledWith(
      expect.objectContaining({
        params: { functionId: FUNCTION_ID },
        payload: { mode: 'revise', instruction: '集体每名递减 0.1 分' },
      }),
    )
    await expect.element(page.getByTestId('formula-round')).toBeVisible()
    await page.getByTestId('formula-round-adopt').click()
    expect(adopt).toHaveBeenCalledWith(
      expect.objectContaining({
        params: { roundId: ROUND_ID },
        payload: { idempotencyKey: expect.any(String) },
      }),
    )
  })

  it('shows each case, what the model assumed, and what it changed', async () => {
    await screen({})
    const cases = page.getByTestId('formula-round-cases')
    await expect.element(cases).toBeVisible()
    expect(cases.element().querySelectorAll('tbody tr')).toHaveLength(2)
    expect(cases.element().querySelectorAll('tr[data-passed="yes"]')).toHaveLength(1)
    await expect.element(page.getByTestId('formula-round-pending')).toBeVisible()
    const diff = page.getByTestId('formula-round-diff').element()
    expect(
      [...diff.querySelectorAll('[data-kind="removed"]')].map((one) => one.textContent),
    ).toEqual(['- const STEP = 3'])
    expect([...diff.querySelectorAll('[data-kind="added"]')].map((one) => one.textContent)).toEqual(
      ['+ const STEP = 2'],
    )
    // an assumption is put back to the model as a change request, in the form above
    await page.getByRole('button', { name: '据此修改' }).click()
    await expect
      .element(page.getByRole('textbox', { name: '修改要求' }))
      .toHaveValue('负分：递减到零为止')
  })

  it('offers no way to adopt an attempt that changed the contract', async () => {
    await screen({
      getFormulaCandidate: () =>
        Effect.succeed(
          detail([
            round({
              adoptable: false,
              verdict: { ...round().verdict, contractKept: false, regressionPassed: false },
            }),
          ]),
        ),
    })
    await expect.element(page.getByTestId('formula-round-adopt')).toBeDisabled()
  })

  it('proposes a new formula from the rule, and generates from what the author settled', async () => {
    const propose = vi.fn(() => Effect.succeed({ ...run, mode: 'propose' as const }))
    await screen({
      startFormulaCandidate: propose,
      getFormulaCandidate: () =>
        Effect.succeed({
          ...detail([]),
          run: { ...run, mode: 'propose' },
          request: { ...detail([]).request, rule: '国家级加 3 分', confirmed: [] },
          proposal: {
            scope: '单条竞赛得分',
            contract: {
              parameters: [
                {
                  name: 'level',
                  kind: 'choice',
                  title: '级别',
                  description: '',
                  options: [
                    { key: 'national', label: '国家级' },
                    { key: 'city', label: '市级' },
                  ],
                  minimum: null,
                  maximum: null,
                  maxScale: null,
                },
              ],
              outputMaxScale: 2,
            },
            suggestedCases: [
              {
                name: '国家级',
                values: [{ parameter: 'level', value: 'national' }],
                expected: '3',
              },
            ],
            excluded: [],
            pending: [],
          },
        }),
    })
    await page.getByRole('button', { name: '从规则新写' }).click()
    await expect.element(page.getByRole('button', { name: '开始' })).toBeDisabled()
    await page.getByRole('textbox', { name: '规则原文' }).fill('国家级加 3 分')
    await page.getByRole('button', { name: '开始' }).click()
    expect(propose).toHaveBeenLastCalledWith(
      expect.objectContaining({ payload: { mode: 'propose', rule: '国家级加 3 分' } }),
    )
    await expect.element(page.getByTestId('formula-proposal')).toBeVisible()
    // the author renames a choice and confirms the case, its expectation corrected
    await page
      .getByRole('textbox', { name: '选项（每行一个：键 名称）' })
      .fill('national 国家级\ncity 地市级')
    await page.getByTestId('formula-case').getByRole('checkbox').click()
    await page.getByRole('textbox', { name: '应得' }).fill('3.0')
    await page.getByTestId('formula-generate').click()
    expect(propose).toHaveBeenLastCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({
          mode: 'generate',
          instruction: '单条竞赛得分',
          rule: '国家级加 3 分',
          contract: {
            parameters: [
              expect.objectContaining({
                name: 'level',
                options: [
                  { key: 'national', label: '国家级' },
                  { key: 'city', label: '地市级' },
                ],
              }),
            ],
            outputMaxScale: 2,
          },
          cases: [
            {
              name: '国家级',
              values: [{ parameter: 'level', value: 'national' }],
              expected: '3.0',
            },
          ],
        }),
      }),
    )
  })

  it('offers nothing to start where models are not turned on', async () => {
    await screen({
      listFormulaCandidates: () =>
        Effect.succeed({ availability: { state: 'unconfigured' }, items: [], nextCursor: null }),
    })
    await expect.element(page.getByText('当前没有可用的模型')).toBeVisible()
    expect(page.getByRole('button', { name: '开始' }).elements()).toHaveLength(0)
  })
})
