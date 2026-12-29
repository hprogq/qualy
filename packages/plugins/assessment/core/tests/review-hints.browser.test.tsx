import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { litOf, turnedPlace } from '../src/client/review/bench/lit.ts'
import { type ReviewBasisContext, reviewBasisSlot } from '../src/surfaces.ts'
import {
  batchOf,
  DEFAULT_VIEWPORT,
  FILES,
  type HintsDto,
  openScene,
  REASONS,
  type ReviewDto,
  roundId,
  type Scene,
  waitingOf,
  withFiles,
} from './support/bench.tsx'

// What somebody who looked at the material before has to say, where the
// reviewer looks: a mark beside each field, the material's own words under
// it, a value to take or leave. A claim nobody looked at is as it always was.

afterEach(() => page.viewport(DEFAULT_VIEWPORT.width, DEFAULT_VIEWPORT.height))

const [one, two] = FILES as unknown as readonly [{ id: string }, { id: string }]
const spot = (over: Partial<HintsDto['fields'][number]['at'][number]> = {}) => ({
  attachmentId: one.id,
  page: 1,
  place: [100, 200, 400, 240] as const,
  words: '省部级',
  ...over,
})
const hintsOf = (over: Partial<HintsDto> = {}): HintsDto => ({
  source: 'test',
  name: '核对提示',
  caution: '提示可能有误，请以材料原件为准。',
  state: 'ready',
  progress: null,
  mark: '1',
  note: null,
  fields: [
    { field: 'subject', says: 'same', found: 'Zhou Yuan', note: null, at: [spot()] },
    { field: 'name', says: 'unsaid', found: null, note: null, at: [] },
    {
      field: 'level',
      says: 'differs',
      found: '省部级',
      note: null,
      at: [spot({ attachmentId: two.id })],
    },
  ],
  conditions: [],
  answers: [],
  notices: [],
  repeats: [],
  compared: null,
  values: [
    {
      determinationId: 'rec-level',
      value: 'provincial',
      note: null,
      by: [],
      at: [spot({ attachmentId: two.id })],
    },
  ],
  unread: [],
  ...over,
})

const judged = (over: Partial<ReviewDto> = {}): ReviewDto =>
  withFiles({
    supplements: [],
    recognitionForm: {
      fields: [
        {
          id: 'rec-level',
          schema: {
            type: 'string',
            enum: ['national', 'provincial'],
            'x-qualy-enumLabels': { national: '国家级', provincial: '省部级' },
            title: '认定级别',
          },
        },
      ],
      seed: { 'rec-level': 'national' },
      filed: { 'rec-level': 'national' },
      sources: { 'rec-level': 'level' },
      locked: null,
    },
    ...over,
  })

const open = async (scene: Scene = {}, width = 1440, height = 900) => {
  await page.viewport(width, height)
  const rendered = await openScene({ rows: [waitingOf(1)], reviews: [judged()], ...scene })
  await expect.element(page.getByTestId('bench-title')).toBeVisible()
  return rendered
}

const row = (key: string) =>
  document.querySelector<HTMLElement>(`[data-testid="bench-fields"] [data-field="${key}"]`)
const toneAt = (key: string) => row(key)?.querySelector<HTMLElement>('[data-hint]')?.dataset['hint']
/** over the score: what belongs to no field, and how far to rely on any of it */
const foot = () => page.getByTestId('bench-hints')
/** over the fields: how much there is to look at, and the way through it */
const head = () => page.getByTestId('bench-hints-head')

describe('the hints of the bench', () => {
  it('are not there for a claim nobody looked at, and take no room', async () => {
    await open()
    await expect.element(page.getByTestId('bench-worth')).toBeVisible()
    expect(foot().elements()).toHaveLength(0)
    expect(head().elements()).toHaveLength(0)
    // whose it is stands there whether anybody looked or not, and so does the place for a mark
    expect(row('subject')!.textContent).toContain('周予安')
    expect(document.querySelector('[data-hint]')).toBeNull()
  })

  it('stand beside each field, with words only where the material says something else', async () => {
    await open({ hints: hintsOf() })
    await expect.element(foot()).toBeVisible()
    expect(['subject', 'name', 'level'].map(toneAt)).toEqual(['same', undefined, 'odd'])
    expect(row('subject')!.textContent).not.toContain('Zhou Yuan')
    expect(row('level')!.textContent).toContain('材料载明 省部级')
    expect(row('level')!.dataset['odd']).toBe('true')
    // a file is held against nothing
    expect(row('proof')!.querySelector('[data-hint]')).toBeNull()
    await expect.element(head()).toMatchTextContent('核对提示 1 处待确认')
    await expect.element(foot().getByText('提示可能有误，请以材料原件为准。')).toBeVisible()
  })

  it('are gone through one after another, each lit where it stands and nothing besides', async () => {
    await open({
      hints: hintsOf({
        notices: [{ kind: 'void', note: '盖有“作废”字样', at: [spot()] }],
      }),
      reviews: [{ ...withFiles({ supplements: [] }), recognitionForm: null }],
    })
    const here = () =>
      [...document.querySelectorAll('[data-testid="bench-fields"] [data-field][aria-current]')].map(
        (one) => (one as HTMLElement).dataset['field'],
      )
    await expect.element(head()).toMatchTextContent('2 处待确认')
    expect(here()).toEqual([])
    await page.getByRole('button', { name: '下一处' }).click()
    await expect.element(head()).toMatchTextContent('第 1 处，共 2 处')
    expect(here()).toEqual(['level'])
    await userEvent.keyboard('n')
    await expect.element(head()).toMatchTextContent('第 2 处，共 2 处')
    expect(here()).toEqual([])
    await expect
      .element(foot().getByRole('button', { name: /盖有“作废”字样/ }))
      .toHaveAttribute('aria-current', 'true')
    // round again, and back
    await userEvent.keyboard('n')
    expect(here()).toEqual(['level'])
    await userEvent.keyboard('p')
    await expect.element(head()).toMatchTextContent('第 2 处，共 2 处')
  })

  it('offer a value, which is taken only by a press and can be taken back', async () => {
    await open({ hints: hintsOf() })
    const offer = page.getByTestId('proposal')
    await expect.element(offer).toMatchTextContent('采用 省部级')
    await expect.element(offer).toHaveAccessibleName('认定级别：填入建议值 省部级')
    const says = () => row('level')!.querySelector('[data-slot="select-trigger"]')!.textContent
    expect(says()).toContain('国家级')
    await offer.click()
    await expect.poll(says).toContain('省部级')
    // it says what was suggested, and there is nothing left to suggest
    expect(offer.elements()).toHaveLength(0)
    await page.getByRole('button', { name: '恢复' }).click()
    await expect.poll(says).toContain('国家级')
    await expect.element(offer).toBeVisible()
  })

  it.each([
    { by: [], says: '根据材料' },
    {
      by: [
        { id: 'clause:1', kind: 'clause' },
        { id: 'entry:1:2', kind: 'entry' },
        { id: 'clause:2', kind: 'clause' },
      ],
      says: '根据章程、业务字典',
    },
  ] as const)('say what a value was worked out by: $says', async ({ by, says }) => {
    const [value] = hintsOf().values
    await open({ hints: hintsOf({ values: [{ ...value!, by }] }) })
    await expect.element(page.getByTestId('proposal')).toHaveAttribute('title', says)
  })

  it('count what the claim is judged by like the fields, and go through it as it stands there', async () => {
    const condition = (n: number, says: HintsDto['conditions'][number]['says']) => ({
      basisId: `c${String(n)}`,
      text: `第 ${String(n)} 项条件`,
      says,
      note: says === 'met' ? '看到印章' : `第 ${String(n)} 项不符`,
      at: [spot()],
    })
    // drawn by whoever keeps them, and not in the order they were looked at
    const Kept = ({ context }: { context: ReviewBasisContext }) =>
      context.part({
        name: '另有规定',
        looked: context.looked,
        children: [4, 2, 1].map((n, at) =>
          context.point({ id: `c${String(n)}`, text: `第 ${String(n)} 项条件`, number: at + 1 }),
        ),
      })
    await open({
      hints: hintsOf({
        fields: [],
        values: [],
        conditions: [condition(1, 'met'), condition(2, 'unmet'), condition(4, 'unmet')],
      }),
      slots: { [reviewBasisSlot.key]: Kept },
    })
    await expect.element(head()).toMatchTextContent('2 处待确认')
    expect(document.querySelector('[data-testid="bench-fields"]')!.textContent).not.toContain(
      '第 2 项条件',
    )
    const rules = page.getByRole('region', { name: '另有规定' })
    // what holds is a mark, and what does not says why
    await expect.element(rules.getByText('第 4 项不符')).toBeVisible()
    await expect.element(rules.getByText('看到印章')).not.toBeInTheDocument()
    const here = () =>
      [...document.querySelectorAll<HTMLElement>('[data-condition][aria-current]')].map(
        ({ dataset }) => dataset['doubt'],
      )
    await userEvent.keyboard('n')
    await expect.poll(here).toEqual(['c4'])
    await userEvent.keyboard('n')
    await expect.poll(here).toEqual(['c2'])
  })

  it('come to every point alike: with a mark, and pressed for where it stands', async () => {
    const conditions = [
      { says: 'unmet' as const, note: '名单中没有申报人', at: [spot()] },
      { says: 'met' as const, note: '看到印章', at: [spot()] },
      { says: 'unclear' as const, note: '看不清日期', at: [] },
    ].map((one, n) => ({ ...one, basisId: `c${String(n + 1)}`, text: `要求 ${String(n + 1)}` }))
    // and one that a value was worked out by, and one nobody said anything of
    const [value] = hintsOf().values
    const by = [{ id: 'c4', kind: 'method' as const }]
    const Kept = ({ context }: { context: ReviewBasisContext }) =>
      context.part({
        name: '全部要点',
        looked: context.looked,
        children: [1, 2, 3, 4, 5].map((n) =>
          context.point({ id: `c${String(n)}`, text: `要求 ${String(n)}`, number: n }),
        ),
      })
    await open({
      hints: hintsOf({ conditions, values: [{ ...value!, by }] }),
      slots: { [reviewBasisSlot.key]: Kept },
    })
    const rules = page.getByRole('region', { name: '全部要点' })
    const points = rules.getByRole('button')
    await expect.poll(() => points.elements().length).toBe(5)
    const looks = points.elements().map((one) => {
      const { fontSize, lineHeight, paddingBlock, cursor } = getComputedStyle(one)
      return [fontSize, lineHeight, paddingBlock, cursor].join(' ')
    })
    expect(new Set(looks).size).toBe(1)
    expect(
      points.elements().map((one) => one.querySelector('[role="img"]')!.getAttribute('aria-label')),
    ).toEqual(['不符合', '符合', '无法判断', '已按此认定', 'AI 未作判断'])
    // one that stands nowhere is chosen all the same, and says so
    await points.nth(4).click()
    await expect.element(points.nth(4)).toHaveAttribute('aria-current', 'true')
    await expect.element(points.nth(4).getByText('AI 未作判断', { exact: true })).toBeVisible()
    await points.nth(2).click()
    await expect.element(points.nth(2).getByText('AI 未标出材料中的位置')).toBeVisible()
    expect(points.nth(4).element().textContent).toBe('要求 5')
    await points.nth(1).click()
    await expect.element(points.nth(1)).toHaveAttribute('aria-current', 'true')
    expect(points.nth(1).element().textContent).toBe('要求 2')
  })

  it('say what is wrong with the material, and what of it was not looked at', async () => {
    await open({
      hints: hintsOf({
        note: '材料可能与项目无关，请查看原件',
        fields: [],
        values: [],
        notices: [{ kind: 'void', note: '盖有「作废」字样', at: [spot()] }],
        unread: [
          { attachmentId: two.id, why: 'locked', pages: 0 },
          { attachmentId: one.id, why: 'too-long', pages: 10 },
        ],
      }),
    })
    for (const said of [
      '材料可能与项目无关，请查看原件',
      '盖有「作废」字样',
      '材料 2 已加密，无法读取。',
      '材料 1 页数较多，只核对了前 10 页。',
    ]) {
      await expect.element(foot().getByText(said)).toBeVisible()
    }
    await expect.element(head()).toMatchTextContent('3 处待确认')
    // folded away it still says how many there are
    await foot().getByRole('button', { name: '收起' }).click()
    await expect.element(foot().getByText('盖有「作废」字样')).not.toBeInTheDocument()
    await foot()
      .getByRole('button', { name: /3 处待确认/ })
      .click()
    await expect.element(foot().getByText('盖有「作废」字样')).toBeVisible()
  })

  it('grow while somebody is still at it, and come when they are there', async () => {
    let done = false
    const read = vi.fn(() =>
      Effect.succeed({
        advice: [done ? hintsOf() : hintsOf({ state: 'working', fields: [], values: [] })],
      }),
    )
    const wanted = vi.fn((_: { params: { instanceId: string } }) => Effect.succeed(undefined))
    await open({ stubs: { getReviewAdvice: read, wantReviewAdvice: wanted } })
    await expect.element(foot().getByText('核对期间可以正常审核。')).toBeVisible()
    expect(row('name')!.querySelector('[aria-label="正在核对"]')).not.toBeNull()
    // it is open before somebody who decides, and that is said once
    expect(wanted.mock.calls.map(([asked]) => asked.params.instanceId)).toEqual([roundId(1)])
    done = true
    await expect.element(head().getByText('1 处待确认'), { timeout: 8_000 }).toBeVisible()
  })

  it('say what is being done and how far it is, and go on to the next piece', async () => {
    const at = (says: string, done: number) =>
      hintsOf({ state: 'working', progress: { says, done, of: 6 }, fields: [], values: [] })
    const said = [at('正在读取材料，已读 1 页，共 2 页', 1), at('正在比对填写内容', 3), hintsOf()]
    const read = vi.fn(() => Effect.succeed({ advice: [said.at(0)!] }))
    await open({ stubs: { getReviewAdvice: read } })
    const pieces = () =>
      [...head().element().querySelectorAll('[data-slot="strip"] [data-tone]')].map(
        (one) => (one as HTMLElement).dataset['tone'],
      )
    await expect.element(foot().getByText('正在读取材料，已读 1 页，共 2 页')).toBeVisible()
    expect(pieces()).toEqual(['past', 'ink', 'ahead', 'ahead', 'ahead', 'ahead'])
    said.shift()
    await expect.element(foot().getByText('正在比对填写内容'), { timeout: 5_000 }).toBeVisible()
    expect(pieces()).toEqual(['past', 'past', 'past', 'ink', 'ahead', 'ahead'])
    // and what was found is there by itself
    said.shift()
    await expect.element(head().getByText('1 处待确认'), { timeout: 5_000 }).toBeVisible()
    expect(pieces()).toEqual([])
  })

  it('say so at the top of a phone, before anything is scrolled', async () => {
    const progress = { says: '正在比对填写内容', done: 3, of: 6 }
    await open({ hints: hintsOf({ state: 'working', progress, fields: [], values: [] }) }, 390, 760)
    await expect.element(head().getByText('核对提示中')).toBeVisible()
    const [bar, body] = [head(), page.getByTestId('bench-face')].map((one) =>
      one.element().getBoundingClientRect(),
    )
    expect(bar!.bottom).toBeLessThanOrEqual(body!.top + 1)
    // and only once
    expect(head().elements()).toHaveLength(1)
  })

  it('come to a claim nobody had looked at, once it is opened', async () => {
    let begun = false
    const read = vi.fn(() =>
      Effect.succeed({ advice: begun ? [hintsOf({ state: 'working', fields: [] })] : [] }),
    )
    const wanted = vi.fn(() => Effect.sync(() => void (begun = true)))
    await open({ stubs: { getReviewAdvice: read, wantReviewAdvice: wanted } })
    await expect.element(foot().getByText('核对期间可以正常审核。')).toBeVisible()
  })

  it('are asked for by nobody who only looks on', async () => {
    const wanted = vi.fn(() => Effect.succeed(undefined))
    await open({
      hints: hintsOf(),
      reviews: [
        judged({
          capabilities: {
            canDecide: false,
            canCancelSupplement: false,
            canAnswerSupplement: false,
          },
        }),
      ],
      stubs: { wantReviewAdvice: wanted },
    })
    await expect.element(foot()).toBeVisible()
    expect(wanted).not.toHaveBeenCalled()
    // and there is nothing for them to fill in
    expect(page.getByTestId('proposal').elements()).toHaveLength(0)
  })

  it('are put among the words of a refusal at a press, and offered no more', async () => {
    await open({ hints: hintsOf(), batch: batchOf({ reviewReasons: REASONS }) })
    await expect.element(foot()).toBeVisible()
    await userEvent.keyboard('r')
    const words = page.getByRole('textbox', { name: /^审核意见/ })
    await words.fill('请修改')
    const quote = page.getByRole('button', { name: '引用获奖级别' })
    await quote.click()
    await expect.element(words).toHaveValue('请修改\n材料中的获奖级别为「省部级」。')
    expect(quote.elements()).toHaveLength(0)
    // written over, it is on offer again
    await words.fill('')
    await expect.element(quote).toBeVisible()
  })

  it('say whether the material answers what was asked for, where it was asked', async () => {
    const asked = withFiles().supplements
    await open({
      reviews: [judged({ supplements: asked })],
      hints: hintsOf({
        answers: [{ wordId: asked[0]!.id, says: 'settled', note: '已附公示名单', at: [spot()] }],
      }),
    })
    await expect
      .element(page.getByTestId('bench-later').getByText('材料显示已解决：已附公示名单'))
      .toBeVisible()
  })

  it('bring the file up at a press, on the desk and in the hand', async () => {
    const files = withFiles({ supplements: [] })
    await open({ hints: hintsOf(), reviews: [{ ...files, recognitionForm: null }] }, 1440, 700)
    const reading = () =>
      document.querySelector('[data-testid="paper-key"][aria-current="true"]')?.textContent
    await page.getByRole('button', { name: '材料载明 省部级' }).click()
    await expect.poll(reading).toContain('证明-two.txt')
  })

  it('in the hand bring the papers up from below', async () => {
    await open({ hints: hintsOf() }, 390, 844)
    await expect.element(foot()).toBeVisible()
    expect(toneAt('level')).toBe('odd')
    await userEvent.click(page.getByRole('button', { name: '材料载明 省部级' }))
    await expect.element(page.getByTestId('papers-sheet')).toBeVisible()
  })
})

describe('places in the papers', () => {
  it('stand out for the one hint the reader is at, and for no other', () => {
    expect(litOf(null).size).toBe(0)
    const { at } = hintsOf().fields[2]!
    expect([...litOf({ key: 'level', spots: at, tone: 'odd' })]).toEqual([
      [two.id, [{ page: 1, place: [100, 200, 400, 240], tone: 'odd' }]],
    ])
  })

  it('turn with their paper', () => {
    const place = [100, 200, 400, 240] as const
    expect(turnedPlace(place, 1)).toEqual([760, 100, 800, 400])
    expect(turnedPlace(place, 2)).toEqual([600, 760, 900, 800])
    expect(turnedPlace(place, 3)).toEqual([200, 600, 240, 900])
    expect(turnedPlace(place, 4)).toEqual([100, 200, 400, 240])
  })
})
