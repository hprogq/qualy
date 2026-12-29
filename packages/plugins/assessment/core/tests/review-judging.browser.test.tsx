import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import {
  available,
  batchOf,
  DEFAULT_VIEWPORT,
  HOUR,
  openScene,
  queueOf,
  REASONS,
  reviewOf,
  roundId,
  type Scene,
  stage,
  waitingOf,
} from './support/bench.tsx'
import { addressNow, apiError } from './support/screen.tsx'

// Deciding on a claim: the four windows it is said in, the five seconds it
// can be taken back in, and the run going on to the next.

afterEach(async () => {
  localStorage.removeItem('qualy.review-window')
  localStorage.removeItem('qualy.review-window-start')
  await page.viewport(DEFAULT_VIEWPORT.width, DEFAULT_VIEWPORT.height)
})

const title = () => page.getByRole('heading', { level: 1 })
const act = (name: string) =>
  page.getByTestId('bench-acts').getByRole('button', { name: new RegExp(`^${name}`) })
const said = (name: string) => page.getByRole('dialog', { name })
const opinion = () => page.getByRole('textbox', { name: /^审核意见/ })
const decide = () => page.getByTestId('decide')
/** the five seconds, and a little for the page to hear the answer */
const OUT = { timeout: 9_000 }

const answered = (outcome: string) =>
  vi.fn((_input: { params: { instanceId: string }; payload: Record<string, unknown> }) =>
    Effect.succeed({ review: reviewOf({ state: 'completed', outcome }) }),
  )
const refusedBy = (reason: string) =>
  vi.fn(() =>
    Effect.fail(apiError('ASSESSMENT_ENTRY_ACTION_REFUSED', { action: 'decide', reason })),
  )
const sentTo = (spy: ReturnType<typeof answered>, nth = 0) => spy.mock.calls[nth]![0]

const open = async (scene: Scene = {}, width = 1440, height = 900) => {
  await page.viewport(width, height)
  const rendered = await openScene(scene)
  await expect.element(title()).toBeVisible()
  return rendered
}

describe('passing a claim', () => {
  it('goes from the list through the run, and sends nothing before its time', async () => {
    const decided = answered('approved')
    await page.viewport(1440, 900)
    await openScene({
      rows: [waitingOf(1), waitingOf(2)],
      stubs: { decideReview: decided },
      at: '/reviews?q=数学',
    })
    await page.getByTestId('begin-run').click()
    await expect.element(title()).toMatchTextContent('全国大学生数学竞赛')
    // the letter opens the window, where a word is not owed; only the key in
    // the window decides
    await userEvent.keyboard('a')
    const passing = said('通过')
    await expect.element(passing).toMatchTextContent('周予安，全国大学生数学竞赛')
    await expect.element(passing).toMatchTextContent('通过后计入成绩。')
    await expect.element(page.getByTestId('pass-worth')).toHaveTextContent('3.00')
    await userEvent.keyboard('{Meta>}{Enter}{/Meta}')
    await expect
      .element(page.getByTestId('decision-staged'))
      .toHaveAttribute('data-decision', 'approve')
    expect(decided).not.toHaveBeenCalled()
    // the next is on the bench already, and the one dealt with has its colour
    await expect.poll(addressNow).toContain(roundId(2))
    await expect.element(page.getByTestId('bench-place')).toHaveAccessibleName('第 2 条，共 2 条')
    expect(
      [...document.querySelectorAll('[data-testid="run-strip"] > span')].map((piece) =>
        piece.getAttribute('data-tone'),
      ),
    ).toEqual(['approve', 'here'])
    await expect.poll(() => decided.mock.calls.length, OUT).toBe(1)
    expect(sentTo(decided)).toMatchObject({
      params: { instanceId: roundId(1) },
      payload: { decision: 'approve', expectedStage: { route: 'normal', stageId: 'class' } },
    })
    expect(sentTo(decided).payload).not.toHaveProperty('comment')
    await new Promise((settle) => setTimeout(settle, 600))
    expect(decided).toHaveBeenCalledOnce()
  }, 25_000)

  it('can be taken back for five seconds, words and all', async () => {
    const decided = answered('approved')
    await open({ stubs: { decideReview: decided } })
    await act('通过').click()
    await opinion().fill('材料齐全')
    await decide().click()
    await expect.poll(addressNow).toContain(roundId(2))
    await userEvent.keyboard('{Meta>}z{/Meta}')
    await expect.poll(addressNow).toContain(roundId(1))
    await expect.element(page.getByTestId('decision-staged')).not.toBeInTheDocument()
    // back on the bench with its windows shut, and what was written in them
    expect(page.getByTestId('decision').elements()).toHaveLength(0)
    await userEvent.keyboard('a')
    await expect.element(opinion()).toHaveValue('材料齐全')
    await new Promise((settle) => setTimeout(settle, 5_600))
    expect(decided).not.toHaveBeenCalled()
  }, 20_000)

  it('leaves a step back to the words while some are being written', async () => {
    const decided = answered('approved')
    await open({ stubs: { decideReview: decided } })
    await userEvent.keyboard('a')
    await decide().click()
    await expect.poll(addressNow).toContain(roundId(2))
    await userEvent.keyboard('r')
    await opinion().fill('证书缺少落款')
    await userEvent.keyboard('{Meta>}z{/Meta}')
    // the decision before stands: this was about the sentence
    await expect.element(page.getByTestId('decision-staged')).toBeVisible()
    expect(addressNow()).toContain(roundId(2))
  })

  it('leaves out of the run what was dealt with, on the way out and after', async () => {
    const reads: Record<string, unknown>[] = []
    const rows = [waitingOf(1), waitingOf(2), waitingOf(3)]
    const decided = answered('approved')
    await open({
      at: `/reviews/${roundId(1)}?run=${encodeURIComponent('q=数学')}`,
      stubs: {
        decideReview: decided,
        listReviewQueue: ({ query }: { query: Record<string, unknown> }) => {
          reads.push(query)
          return Effect.succeed(queueOf(rows, query))
        },
      },
    })
    await userEvent.keyboard('a')
    await decide().click()
    await expect.poll(addressNow).toContain(roundId(2))
    await expect
      .poll(() => reads.at(-1))
      .toMatchObject({ search: '数学', focus: roundId(2), exclude: [roundId(1)] })
    // neither key goes back onto it
    await expect.element(page.getByRole('button', { name: '上一条' })).toBeDisabled()
    await expect.poll(() => decided.mock.calls.length, OUT).toBe(1)
    await expect.element(page.getByRole('button', { name: '上一条' })).toBeDisabled()
  }, 20_000)

  it('says what follows where another step judges it after this one', async () => {
    const between = reviewOf({
      chain: {
        route: 'normal',
        stageId: 'class',
        normal: [stage('class', 0, '班级审核'), stage('college', 1, '学院审核')],
        escalation: [],
      },
      actions: { ...reviewOf().actions, approvalConcludes: false },
    })
    await open({ reviews: [between] })
    await userEvent.keyboard('a')
    await expect.element(said('通过')).toMatchTextContent('通过后由「学院审核」继续审核。')
  })

  it('is an opinion in the middle of a recheck, whichever way it goes', async () => {
    const middle = reviewOf({
      chain: {
        route: 'escalation',
        stageId: 'panel',
        normal: [stage('class', 0, '班级审核')],
        escalation: [stage('panel', 0, '学院评议'), stage('office', 1, '教务处')],
      },
      actions: { ...reviewOf().actions, approvalConcludes: false, rejectionReturns: false },
    })
    await open({ reviews: [middle] })
    await userEvent.keyboard('a')
    await expect.element(said('同意通过')).toMatchTextContent('下一环节「教务处」')
    // from one window straight to another
    await act('不通过').click()
    await expect.element(said('同意通过')).not.toBeInTheDocument()
    await expect
      .element(said('不同意通过'))
      .toMatchTextContent('提交后由下一环节结合你的意见作出结论')
    await expect.element(said('不同意通过')).toMatchTextContent('仅审核人可见')
    // advice is for whoever filed it, and this word never reaches them
    expect(page.getByRole('button', { name: '添加字段' }).elements()).toHaveLength(0)
  })

  it('concludes an appeal where the round is one', async () => {
    const appeal = reviewOf({
      origin: 'appeal',
      events: [
        {
          kind: 'appealed',
          actorId: null,
          actorName: null,
          reason: null,
          comment: '证书等级认定有误',
          suggestedPayload: null,
          at: new Date().toISOString(),
        },
      ],
    })
    await open({ reviews: [appeal] })
    await expect.element(page.getByTestId('bench-why')).toHaveAttribute('data-why', 'appeal')
    await userEvent.keyboard('a')
    await expect.element(said('通过')).toMatchTextContent('本轮为终审，提交后将作为最终决定。')
    // the words have the keyboard, so it is left before a letter opens another
    await userEvent.keyboard('{Escape}r')
    await expect.element(said('不通过')).toMatchTextContent('本轮为终审，提交后将作为最终决定。')
  })
})

describe('not passing a claim', () => {
  const asks = (over: Scene = {}): Scene => ({
    batch: batchOf({ reviewReasons: REASONS }),
    ...over,
  })

  it('owes a reason and a word, the reason at its digit', async () => {
    const decided = answered('rejected')
    await open(asks({ stubs: { decideReview: decided } }))
    await userEvent.keyboard('r')
    const refusing = said('不通过')
    await expect.element(decide()).toBeDisabled()
    // the window has the keyboard as it opens, and nothing in it is chosen
    expect(document.activeElement?.getAttribute('data-testid')).toBe('decision')
    expect(refusing.getByRole('radio', { checked: true }).elements()).toHaveLength(0)
    await userEvent.keyboard('2')
    await expect.element(refusing.getByRole('radio', { name: '与已有申报重复' })).toBeChecked()
    // picked, the next thing to do is to write: a digit is a digit there
    await userEvent.keyboard('第1学期已申报')
    await expect.element(opinion()).toHaveValue('第1学期已申报')
    await expect.element(refusing.getByRole('radio', { name: '与已有申报重复' })).toBeChecked()
    await userEvent.keyboard('{Control>}{Enter}{/Control}')
    await expect.poll(() => decided.mock.calls.length, OUT).toBe(1)
    expect(sentTo(decided).payload).toMatchObject({
      decision: 'reject',
      reasonId: 'duplicate',
      comment: '第1学期已申报',
    })
  }, 20_000)

  it('says whether it can be put right and handed in again', async () => {
    await open(asks())
    await userEvent.keyboard('r')
    await expect
      .element(said('不通过'))
      .toMatchTextContent('填报开放期间，参评人可以修改后重新提交。')
  })

  it('carries advice for single fields, in the kind of each', async () => {
    const decided = answered('rejected')
    const base = reviewOf()
    await open({
      reviews: [
        reviewOf({
          revision: {
            ...base.revision,
            payload: { name: '全国大学生数学竞赛', level: 'provincial', place: 2 },
          },
          form: {
            itemType: 'evidence',
            formConfig: {
              fields: [
                ...(base.form.formConfig as { fields: readonly unknown[] }).fields,
                { key: 'place', type: 'integer', label: '获奖序位', min: 1, max: 10 },
                // a key is the administrator's word, and this is one every
                // object answers to
                { key: 'constructor', type: 'text', label: '所在单位' },
              ],
            },
          },
        }),
      ],
      stubs: { decideReview: decided },
    })
    await userEvent.keyboard('r')
    await opinion().fill('序位与证书不符')
    const add = page.getByRole('button', { name: '添加字段' })
    await add.click()
    // each beside what was filed, in words
    await expect
      .element(page.getByRole('menuitem', { name: /获奖级别/ }))
      .toMatchTextContent('省部级')
    await page.getByRole('menuitem', { name: /获奖序位/ }).click()
    const place = page.getByRole('textbox', { name: '「获奖序位」的建议值' })
    await place.fill('3x')
    await expect.element(decide()).toBeDisabled()
    await place.fill('3')
    await add.click()
    await page.getByRole('menuitem', { name: /所在单位/ }).click()
    await page.getByRole('textbox', { name: '「所在单位」的建议值' }).fill('软件学院')
    await add.click()
    await page.getByRole('menuitem', { name: /竞赛名称/ }).click()
    await page.getByRole('button', { name: '移除「竞赛名称」的修改建议' }).click()
    await decide().click()
    await expect.poll(() => decided.mock.calls.length, OUT).toBe(1)
    const advice = sentTo(decided).payload['suggestedPayload'] as Record<string, unknown>
    // the whole filing with those fields changed: a number, not its text
    expect(advice).toMatchObject({
      name: '全国大学生数学竞赛',
      level: 'provincial',
      place: 3,
    })
    expect(Object.hasOwn(advice, 'constructor')).toBe(true)
    expect(advice['constructor']).toBe('软件学院')
  }, 20_000)

  it('is back on the bench where it did not go through, with what was written and advised', async () => {
    const decided = refusedBy('phase-closed')
    await open(asks({ rows: [waitingOf(1)], stubs: { decideReview: decided } }))
    await userEvent.keyboard('r1')
    await opinion().fill('证书缺少落款。')
    await page.getByRole('button', { name: '添加字段' }).click()
    await page.getByRole('menuitem', { name: /竞赛名称/ }).click()
    await page.getByRole('textbox', { name: '「竞赛名称」的建议值' }).fill('全国大学生数学建模竞赛')
    await decide().click()
    // it was the last of the run, which is over for as long as it is out
    const end = page.getByTestId('run-done')
    await expect.element(end).toHaveAttribute('data-unconfirmed', '1')
    await expect.poll(() => decided.mock.calls.length, OUT).toBe(1)
    await expect.element(end).not.toBeInTheDocument()
    await expect.element(title()).toBeVisible()
    await userEvent.keyboard('r')
    await expect.element(opinion()).toHaveValue('证书缺少落款。')
    await expect.element(page.getByRole('radio', { name: '证明材料无法清晰辨识' })).toBeChecked()
    await expect
      .element(page.getByRole('textbox', { name: '「竞赛名称」的建议值' }))
      .toHaveValue('全国大学生数学建模竞赛')
  }, 25_000)

  it('keeps apart the words of two that did not go through', async () => {
    const decided = refusedBy('phase-closed')
    await open({ rows: [waitingOf(1), waitingOf(2)], stubs: { decideReview: decided } })
    const refuse = async (words: string) => {
      await userEvent.keyboard('r')
      await opinion().fill(words)
      await decide().click()
    }
    await refuse('第一件缺少落款。')
    await expect.poll(addressNow).toContain(roundId(2))
    await expect.element(page.getByText('李明').first()).toBeVisible()
    await refuse('第二件日期不符。')
    await expect.poll(() => decided.mock.calls.length, { timeout: 12_000 }).toBe(2)
    await expect.element(page.getByTestId('run-done')).not.toBeInTheDocument()
    const words = async () => {
      await userEvent.keyboard('r')
      const held = (opinion().element() as HTMLTextAreaElement).value
      await userEvent.keyboard('{Escape}')
      await expect.element(page.getByTestId('decision')).not.toBeInTheDocument()
      return held
    }
    const second = addressNow().includes(roundId(2))
    expect(await words()).toBe(second ? '第二件日期不符。' : '第一件缺少落款。')
    await userEvent.keyboard(second ? 'k' : 'j')
    await expect.poll(addressNow).toContain(roundId(second ? 1 : 2))
    expect(await words()).toBe(second ? '第一件缺少落款。' : '第二件日期不符。')
  }, 40_000)

  it('does not count one that somebody else had settled already', async () => {
    const decided = vi.fn(() => Effect.fail(apiError('ASSESSMENT_REVIEW_CONFLICT')))
    await open({ rows: [waitingOf(1), waitingOf(2)], stubs: { decideReview: decided } })
    await userEvent.keyboard('r')
    await opinion().fill('证书缺少落款。')
    await decide().click()
    await expect.poll(addressNow).toContain(roundId(2))
    await expect.poll(() => decided.mock.calls.length, OUT).toBe(1)
    await expect.element(page.getByTestId('bench-place')).toHaveAccessibleName('第 1 条，共 1 条')
  }, 20_000)
})

describe('handing a claim on to be judged by others', () => {
  it('says why, what to look into, and the steps it goes through', async () => {
    const decided = answered('escalated')
    await open({
      batch: batchOf({ reviewReasons: REASONS }),
      reviews: [
        reviewOf({
          chain: {
            route: 'normal',
            stageId: 'class',
            normal: [stage('class', 0, '班级审核')],
            escalation: [
              stage('panel', 0, '学院评议'),
              stage('nobody', 1, '无人环节', { skipped: 'no-holder' }),
              stage('office', 2, null, { nodeName: '教务处', roleNames: ['复核员'] }),
            ],
          },
          actions: { ...reviewOf().actions, escalate: available },
        }),
      ],
      stubs: { decideReview: decided },
    })
    await userEvent.keyboard('e')
    const raising = said('提请复核')
    await expect.element(decide()).toBeDisabled()
    // the steps nobody stands at are none it goes through
    expect(
      raising
        .getByRole('listitem')
        .elements()
        .map((one) => one.textContent),
    ).toEqual(['1学院评议', '2教务处 / 复核员'])
    await userEvent.keyboard('1')
    await page.getByRole('textbox', { name: /^需要核实的内容/ }).fill('请核实主办单位')
    await decide().click()
    await expect
      .element(page.getByTestId('decision-staged'))
      .toHaveAttribute('data-decision', 'escalate')
    await expect.poll(() => decided.mock.calls.length, OUT).toBe(1)
    expect(sentTo(decided).payload).toMatchObject({
      decision: 'escalate',
      reasonId: 'doubtful',
      comment: '请核实主办单位',
    })
  }, 20_000)
})

describe('asking for more', () => {
  const terms = (over: object = {}) =>
    batchOf({
      response: { terms: { min: 1, max: 7, preset: 3 }, until: null, over: false, ...over },
    })
  const wants = () => page.getByRole('textbox', { name: '补充项名称' })
  const write = async () => {
    await userEvent.keyboard('s')
    await page.getByRole('textbox', { name: /^补充要求/ }).fill('证书照片反光，无法辨识')
    await wants().first().fill('获奖证书')
  }

  it('sends what is wanted, piece by piece, and how long there is to answer', async () => {
    const asked = vi.fn((_input: { payload: unknown }) => Effect.succeed({ review: reviewOf() }))
    await open({ batch: terms(), stubs: { requestSupplement: asked } })
    await write()
    await expect.element(said('要求补充材料')).toMatchTextContent('逾期未补充的，按未通过处理。')
    // a piece added is the one to be named next, and nothing goes out unnamed
    await page.getByRole('button', { name: '添加文字说明' }).click()
    await expect.poll(() => wants().elements().length).toBe(2)
    await expect.poll(() => document.activeElement).toBe(wants().nth(1).element())
    await expect.element(decide()).toBeDisabled()
    await wants().nth(1).fill('参赛经过')
    await page.getByRole('radio', { name: '2 天' }).click()
    await decide().click()
    // it ends the reader's turn like any other decision
    await expect.poll(addressNow).toContain(roundId(2))
    await expect
      .element(page.getByTestId('decision-staged'))
      .toHaveAttribute('data-decision', 'supplement')
    await expect.poll(() => asked.mock.calls.length, OUT).toBe(1)
    expect(asked.mock.calls[0]![0].payload).toEqual({
      instructions: '证书照片反光，无法辨识',
      requirements: [
        { label: '获奖证书', kind: 'file', required: true },
        { label: '参赛经过', kind: 'text', required: false },
      ],
      within: { kind: 'days', days: 2 },
      expectedStage: { route: 'normal', stageId: 'class' },
    })
  }, 20_000)

  it('says that a decision being looked at again stands if nothing comes back', async () => {
    await open({
      batch: terms(),
      reviews: [
        reviewOf({
          origin: 'reopen',
          events: [{ ...reviewOf().events[0]!, kind: 'reopened', comment: '抽查' }],
        }),
      ],
    })
    await userEvent.keyboard('s')
    await expect.element(said('要求补充材料')).toMatchTextContent('逾期未补充的，维持原结论。')
  })

  it('cannot go out once too little of the reviewing is left', async () => {
    await open({ batch: terms({ until: new Date(Date.now() + HOUR).toISOString() }) })
    await write()
    await expect
      .element(page.getByText('审核阶段剩余时间不足 1 天，不能要求补充材料。'))
      .toBeVisible()
    await expect.element(decide()).toBeDisabled()
  })

  it('goes out without a deadline where the round sets none', async () => {
    const asked = vi.fn((_input: { payload: object }) => Effect.succeed({ review: reviewOf() }))
    await open({ stubs: { requestSupplement: asked } })
    await write()
    expect(page.getByTestId('deadline').elements()).toHaveLength(0)
    await decide().click()
    await expect.poll(() => asked.mock.calls.length, OUT).toBe(1)
    expect(asked.mock.calls[0]![0].payload).not.toHaveProperty('within')
  }, 20_000)
})

describe('the end of a run', () => {
  it('counts what was decided, and leads to the record and back', async () => {
    const asked = vi.fn(() => Effect.succeed({ review: reviewOf() }))
    await open({
      rows: [waitingOf(1), waitingOf(2)],
      stubs: {
        decideReview: answered('approved'),
        requestSupplement: asked,
        getReviewDesk: () =>
          Effect.succeed({ judging: true, waiting: 4, asked: 3, judgedToday: 2, items: [] }),
      },
      at: `/reviews/${roundId(1)}?run=${encodeURIComponent('q=数学')}`,
    })
    await userEvent.keyboard('a')
    await decide().click()
    await expect.poll(addressNow).toContain(roundId(2))
    await userEvent.keyboard('s')
    await page.getByRole('textbox', { name: /^补充要求/ }).fill('请补充')
    await page.getByRole('textbox', { name: '补充项名称' }).fill('获奖证书')
    await decide().click()
    const end = page.getByTestId('run-done')
    await expect.element(title()).toHaveTextContent('全部审核完毕')
    expect(
      [...document.querySelectorAll<HTMLElement>('[data-tally]')].map((row) => [
        row.dataset['tally'],
        row.querySelector('dd')?.textContent,
      ]),
    ).toEqual([
      ['approve', '1 条'],
      ['supplement', '1 条'],
    ])
    await expect.element(end).toMatchTextContent('另有 3 条等待参评人补充材料')
    // one is still on its way out, and counted among those that wait
    await expect.element(end).toMatchTextContent('待审核列表中还有 3 条申报')
    await expect.poll(() => asked.mock.calls.length, OUT).toBe(1)
    await expect.element(end).toHaveAttribute('data-handled', '2')
    await page.getByRole('button', { name: '查看审核记录' }).click()
    await expect.poll(addressNow).toContain('view=done')
    expect(addressNow()).toContain('when=today')
  }, 25_000)

  it('goes on to what has come since', async () => {
    let come = false
    await open({
      stubs: {
        decideReview: answered('approved'),
        listReviewQueue: ({ query }: { query: Record<string, unknown> }) =>
          Effect.succeed(queueOf(come ? [waitingOf(1), waitingOf(4)] : [waitingOf(1)], query)),
      },
    })
    await userEvent.keyboard('a')
    await decide().click()
    await expect.element(page.getByTestId('run-done')).toBeVisible()
    come = true
    // the answer to the decision has the queue read again
    await expect.poll(addressNow, OUT).toContain(roundId(4))
    await expect.element(page.getByText('陈楠').first()).toBeVisible()
  }, 20_000)
})

describe('the window a decision is said in', () => {
  const boxOf = () => page.getByTestId('decision').element().getBoundingClientRect()
  const drag = async (by: { x: number; y: number }) => {
    const head = page
      .getByTestId('decision')
      .getByRole('heading')
      .element()
      .closest('div')!.parentElement!
    const from = head.getBoundingClientRect()
    const at = { x: from.left + 60, y: from.top + 20 }
    const say = (type: string, x: number, y: number) =>
      head.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          button: 0,
          pointerId: 1,
          clientX: x,
          clientY: y,
        }),
      )
    head.setPointerCapture = () => {}
    say('pointerdown', at.x, at.y)
    say('pointermove', at.x + by.x / 2, at.y + by.y / 2)
    say('pointerup', at.x + by.x, at.y + by.y)
    await new Promise((settle) => setTimeout(settle, 50))
  }

  it('opens in its corner, stays where it is taken, and goes back at a key', async () => {
    await open()
    await userEvent.keyboard('a')
    const home = boxOf()
    expect(home.right).toBeGreaterThan(1400)
    expect(page.getByRole('button', { name: '重置位置' }).elements()).toHaveLength(0)
    await drag({ x: -500, y: -100 })
    expect(boxOf().left).toBeCloseTo(home.left - 500, 0)
    // where it was left is where the next one opens
    await userEvent.keyboard('{Escape}')
    await userEvent.keyboard('r')
    expect(boxOf().right).toBeCloseTo(home.right - 500, 0)
    await page.getByRole('button', { name: '重置位置' }).click()
    expect(boxOf().right).toBeCloseTo(home.right, 0)
    // and it is never taken where it cannot be reached again
    await drag({ x: -4_000, y: -4_000 })
    expect(boxOf().left).toBeGreaterThanOrEqual(0)
    expect(boxOf().top).toBeGreaterThanOrEqual(0)
  })

  it('opens over the key it was asked for with, and each end keeps a place of its own', async () => {
    await open({
      reviews: [
        reviewOf({
          chain: {
            ...reviewOf().chain,
            escalation: [stage('panel', 0, '学院评议')],
          },
          actions: { ...reviewOf().actions, escalate: available },
        }),
      ],
    })
    const keyOf = (name: string) => act(name).element().getBoundingClientRect()
    const middleOf = (box: DOMRect) => box.left + box.width / 2
    for (const [name, letter] of [
      ['要求补充材料', 's'],
      ['提请复核', 'e'],
      ['不通过', 'r'],
      ['通过', 'a'],
    ] as const) {
      const key = keyOf(name)
      await userEvent.keyboard(letter)
      await expect.element(page.getByTestId('decision')).toBeVisible()
      const window = boxOf()
      expect(window.left).toBeLessThan(middleOf(key))
      expect(window.right).toBeGreaterThan(middleOf(key))
      expect(window.bottom).toBeLessThanOrEqual(key.top)
      await userEvent.keyboard('{Escape}')
      await expect.element(page.getByTestId('decision')).not.toBeInTheDocument()
    }
    // taken aside on the left, the one on the right opens where it always did
    await userEvent.keyboard('s')
    const start = boxOf()
    await drag({ x: 300, y: -60 })
    expect(boxOf().left).toBeCloseTo(start.left + 300, 0)
    await userEvent.keyboard('{Escape}')
    await userEvent.keyboard('a')
    expect(boxOf().right).toBeGreaterThan(1400)
    await userEvent.keyboard('{Escape}')
    await userEvent.keyboard('e')
    expect(boxOf().left).toBeCloseTo(start.left + 300, 0)
  })

  it('is brought back in sight where it was left on a larger page', async () => {
    const kept = JSON.stringify({ x: -1_900, y: -900 })
    await open({ storage: { 'qualy.review-window': kept } })
    await userEvent.keyboard('a')
    await expect.poll(() => boxOf().left).toBeGreaterThanOrEqual(0)
    expect(boxOf().top).toBeGreaterThanOrEqual(0)
    await page.viewport(1100, 700)
    await expect.poll(() => boxOf().right).toBeLessThanOrEqual(1100)
    await expect.poll(() => boxOf().bottom).toBeLessThanOrEqual(700)
    // where it was put is kept for the larger page
    expect(localStorage.getItem('qualy.review-window')).toBe(kept)
  })

  it('leaves the claim in reach while it is open', async () => {
    await open()
    await userEvent.keyboard('a')
    await page
      .getByTestId('bench-side')
      .getByRole('tab', { name: /^其他申报/ })
      .click()
    await expect.element(page.getByText('该参评人没有其他申报')).toBeVisible()
    await expect.element(said('通过')).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByTestId('decision')).not.toBeInTheDocument()
  })

  it('comes up from below in the hand, with a key a finger wide', async () => {
    const decided = answered('approved')
    await open({ rows: [waitingOf(1)], stubs: { decideReview: decided } }, 390, 844)
    await act('通过').click()
    await expect.element(said('通过')).toBeVisible()
    await expect.poll(() => boxOf().bottom).toBeLessThanOrEqual(845)
    expect(boxOf().width).toBeCloseTo(390, 0)
    expect(decide().element().getBoundingClientRect().height).toBeGreaterThanOrEqual(48)
    await decide().click()
    await expect.element(page.getByTestId('run-done')).toBeVisible()
    await page.getByRole('button', { name: /^撤回/ }).click()
    await expect.element(act('通过')).toBeVisible()
    expect(decided).not.toHaveBeenCalled()
  })
})
