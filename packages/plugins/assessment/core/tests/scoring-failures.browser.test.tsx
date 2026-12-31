import { afterEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { Effect } from 'effect'
import { openScene, reviewOf, waitingOf } from './support/bench.tsx'
import {
  amountBox,
  ITEM_ID as QUESTION_ID,
  officerItem,
  open,
  REVISION_ID,
  saveKey,
} from './support/question-page.tsx'
import { apiError } from './support/screen.tsx'

// What a person sees when the arithmetic will not, or cannot, score.
//
// Three screens meet the same three answers. A reviewer whose last word the
// rule refuses reads the rule's own sentence and keeps what they typed; a
// student whose account cannot be computed sees that, and no total; an
// administrator whose new rule re-prices what stands is told how many, and
// told that a rule refusing what stands has no way through.

const ITEM_ID = '22222222-2222-4222-8222-222222222222'

afterEach(() => page.viewport(1280, 800))

describe('a last word the rule sends back', () => {
  it("reads the rule's own sentence, keeps the bench, and keeps what was typed", async () => {
    await page.viewport(1440, 900)
    const decided = vi.fn(() =>
      Effect.fail(
        apiError('ASSESSMENT_DETERMINATION_REFUSED', {
          itemId: ITEM_ID,
          reason: '省级项目仅认定前十名',
        }),
      ),
    )
    await openScene({
      // the round is still the reviewer's to decide, so it stays in the
      // queue: a refusal is not a decision
      rows: [waitingOf(1)],
      reviews: [
        reviewOf({
          recognitionForm: {
            fields: [
              {
                id: 'rec-ordinal',
                schema: { type: 'integer', minimum: 1, maximum: 10, title: '认定获奖序位' },
              },
            ],
            seed: {},
            filed: {},
            sources: {},
            locked: null,
          },
        }),
      ],
      stubs: { decideReview: decided },
    })
    const ordinal = page.getByRole('textbox', { name: '「认定获奖序位」的认定结果' })
    await ordinal.fill('9')
    await page.getByRole('button', { name: /^通过/ }).click()
    await page.getByTestId('decide').click()
    // through the undo window, to the refusal
    await vi.waitFor(() => expect(decided).toHaveBeenCalled(), { timeout: 8_000 })
    // the rule's sentence is business data the reviewer has to read
    await expect.element(page.getByText('省级项目仅认定前十名', { exact: false })).toBeVisible()
    // the claim is back on the bench, determined as it was
    await expect.element(page.getByRole('button', { name: /^通过/ })).toBeVisible()
    await expect.element(ordinal).toHaveValue('9')
  }, 30_000)
})

describe('a rule that prices anew what stands', () => {
  const required = (amountChanged: number, baselineFailed = 0) =>
    apiError('ASSESSMENT_ITEM_CHANGE_DECISION_REQUIRED', {
      currentRevisionId: REVISION_ID,
      impactToken: 'token-1',
      reasonRequired: false,
      form: {
        changed: false,
        inReview: { total: 0, incompatible: 0 },
        approved: { total: 128, incompatible: 0 },
      },
      review: {
        changed: false,
        open: 0,
        blocked: 0,
        sameStageMappable: 0,
        stageRemoved: 0,
        pastChanged: 0,
      },
      scoring: {
        changed: true,
        approved: {
          total: 128,
          comparable: 128 - baselineFailed,
          amountChanged,
          refused: 0,
          executionFailed: 0,
          baselineFailed,
        },
        derived: null,
      },
    })
  const setUp = async (refuse: unknown[], saved: Record<string, unknown>[] = []) => {
    await open({
      items: [officerItem()],
      question: QUESTION_ID,
      panel: 'scoring',
      status: 'active',
      refuse,
      saved: saved as never,
    })
    await amountBox().fill('3')
    await saveKey().click()
  }
  const window = () => page.getByTestId('saving-window')

  it('tells how many amounts change, and takes the token alone as the answer', async () => {
    const saved: Record<string, unknown>[] = []
    await setUp([required(47)], saved)
    await expect.element(page.getByTestId('saving-scored')).toMatchTextContent(/128.*47/)
    await window().getByRole('button', { name: '保存' }).click()
    await expect.poll(() => saved).toHaveLength(1)
    // nothing to choose: the acknowledgement is the token, and only the token
    expect(saved[0]!['effects']).toEqual({ impactToken: 'token-1' })
    await expect.element(window()).not.toBeInTheDocument()
  })

  it('says what the rule in force already cannot score, and still lets it be replaced', async () => {
    const saved: Record<string, unknown>[] = []
    await setUp([required(0, 3)], saved)
    await expect.element(page.getByTestId('saving-scored')).toMatchTextContent(/3/)
    // and the way forward is open: replacing the rule is the repair
    await window().getByRole('button', { name: '保存' }).click()
    await expect.poll(() => saved).toHaveLength(1)
  })

  it('offers no way through when the rule cannot take what stands', async () => {
    const saved: Record<string, unknown>[] = []
    await setUp(
      [
        apiError('ASSESSMENT_ITEM_SCORING_INCOMPATIBLE', {
          itemId: QUESTION_ID,
          approved: { total: 128, refused: 4, executionFailed: 3 },
          derived: null,
        }),
      ],
      saved,
    )
    // a refusal, said where the save was made; no window asks anything
    await expect
      .element(page.getByTestId('setup-refused'))
      .toHaveAttribute('data-kind', 'incompatible')
    await expect.element(window()).not.toBeInTheDocument()
    expect(saved).toHaveLength(0)
    await expect.element(amountBox()).toHaveValue('3')
  })
})

// What becomes of the claims there are has more than one right answer, and
// whoever saves chooses it: of those the form cannot take any more, and of
// those that are being reviewed.
describe('a change that touches the claims there are', () => {
  const impact = (over: { short?: number; open?: number; reason?: boolean; gone?: number }) =>
    apiError('ASSESSMENT_ITEM_CHANGE_DECISION_REQUIRED', {
      currentRevisionId: REVISION_ID,
      impactToken: 'token-2',
      reasonRequired: over.reason === true,
      form: {
        changed: (over.short ?? 0) > 0,
        inReview: { total: 9, incompatible: over.short ?? 0 },
        approved: { total: 5, incompatible: over.short ?? 0 },
      },
      review: {
        changed: (over.open ?? 0) > 0,
        open: over.open ?? 0,
        blocked: 0,
        sameStageMappable: (over.open ?? 0) - (over.gone ?? 0),
        stageRemoved: over.gone ?? 0,
        pastChanged: 0,
      },
      scoring: {
        changed: false,
        approved: {
          total: 5,
          comparable: 5,
          amountChanged: 0,
          refused: 0,
          executionFailed: 0,
          baselineFailed: 0,
        },
        derived: null,
      },
    })
  const window = () => page.getByTestId('saving-window')
  const go = () => window().getByRole('button', { name: '保存' })
  const choice = (part: string, value: string) =>
    page.elementLocator(
      document.querySelector<HTMLElement>(`[data-testid="${part}"] [data-choice="${value}"]`)!,
    )
  const setUp = async (refuse: unknown[], saved: Record<string, unknown>[]) => {
    await open({
      items: [officerItem()],
      question: QUESTION_ID,
      panel: 'basics',
      status: 'active',
      refuse,
      saved: saved as never,
    })
    await page.getByTestId('setup-describe').fill('每学期申报一次')
    await saveKey().click()
    await expect.element(window()).toBeVisible()
  }

  it('is saved with what becomes of them, and with why where the round wants that', async () => {
    const saved: Record<string, unknown>[] = []
    await setUp([impact({ short: 2, reason: true })], saved)
    // what is changed stands beside it, each a way back to its page
    await expect.element(page.getByTestId('saving-place')).toMatchTextContent(/基本信息1 处说明/)
    // nobody's claim is touched unless somebody says so
    await expect.element(choice('saving-open', 'keep')).toHaveAttribute('aria-checked', 'true')
    await expect.element(choice('saving-passed', 'keep')).toHaveAttribute('aria-checked', 'true')
    await expect.element(go()).toBeDisabled()
    await window().getByRole('textbox').fill('补充说明')
    await expect.element(go()).toBeEnabled()
    await choice('saving-open', 'return').click()
    await go().click()
    await expect.poll(() => saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({
      reason: '补充说明',
      effects: { impactToken: 'token-2', form: { inReview: 'return', approved: 'keep' } },
    })
  })

  it('has the reviews under way go on as they are, or over to the steps there are now', async () => {
    const saved: Record<string, unknown>[] = []
    await setUp([impact({ open: 6, gone: 2 })], saved)
    await expect.element(choice('saving-route', 'keep')).toHaveAttribute('aria-checked', 'true')
    await choice('saving-route', 'reroute-all').click()
    // where one stands at a step that is gone, nobody guesses for whoever saves
    await expect.element(page.getByTestId('saving-route')).toMatchTextContent(/2 条/)
    await choice('saving-route', 'route-start').click()
    await go().click()
    await expect.poll(() => saved).toHaveLength(1)
    expect(saved[0]!['effects']).toEqual({
      impactToken: 'token-2',
      review: {
        open: 'reroute-all',
        landing: 'route-start',
        missingCurrentStage: 'restart-route',
      },
    })
  })

  it('goes back to a page of what is changed, with nothing saved', async () => {
    const saved: Record<string, unknown>[] = []
    await setUp([impact({ open: 6 })], saved)
    await page.getByTestId('saving-place').getByRole('button').click()
    await expect.element(window()).not.toBeInTheDocument()
    await expect.element(page.getByTestId('setup-describe')).toHaveValue('每学期申报一次')
    expect(saved).toHaveLength(0)
  })
})
