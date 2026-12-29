import { Effect } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { litOf, turnedPlace } from '../src/client/review/bench/lit.ts'
import type { Hints } from '../src/client/review/bench/hints.ts'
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
const foot = () => page.getByTestId('bench-hints')

describe('the hints of the bench', () => {
  it('are not there for a claim nobody looked at, and take no room', async () => {
    await open()
    await expect.element(page.getByTestId('bench-worth')).toBeVisible()
    expect(foot().elements()).toHaveLength(0)
    expect(row('subject')).toBeNull()
    expect(document.querySelector('[data-hint]')).toBeNull()
  })

  it('stand beside each field, with what the material says instead', async () => {
    await open({ hints: hintsOf() })
    await expect.element(foot()).toBeVisible()
    expect(['subject', 'name', 'level'].map(toneAt)).toEqual(['same', 'unsaid', 'odd'])
    // whose it is has a row only here: it is held against the material like a field
    expect(row('subject')!.textContent).toContain('周予安')
    expect(row('subject')!.textContent).toContain('材料中为「Zhou Yuan」')
    expect(row('level')!.textContent).toContain('材料中为「省部级」')
    expect(row('level')!.dataset['odd']).toBe('true')
    // a file is held against nothing
    expect(row('proof')!.querySelector('[data-hint]')).toBeNull()
    await expect.element(foot().getByText('1 项一致')).toBeVisible()
    await expect.element(foot().getByText('1 项需核对')).toBeVisible()
    await expect.element(foot().getByText('提示可能有误，请以材料原件为准。')).toBeVisible()
  })

  it('offer a value, which is taken only by a press and can be taken back', async () => {
    await open({ hints: hintsOf() })
    const offer = page.getByTestId('proposal')
    await expect.element(offer).toMatchTextContent('建议 省部级')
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
    await expect.element(page.getByText(says, { exact: true })).toBeVisible()
  })

  it('list the conditions, those that are met folded away among many', async () => {
    const condition = (n: number, says: HintsDto['conditions'][number]['says']) => ({
      basisId: `c${String(n)}`,
      text: `第 ${String(n)} 项条件`,
      says,
      note: says === 'met' ? '看到印章' : '已过有效期',
      at: [spot()],
    })
    await open({
      hints: hintsOf({
        conditions: [
          condition(1, 'met'),
          condition(2, 'met'),
          condition(3, 'unmet'),
          condition(4, 'unclear'),
        ],
      }),
    })
    const list = page.getByTestId('bench-conditions')
    await expect.element(list.getByText('第 3 项条件')).toBeVisible()
    const shown = () =>
      [...document.querySelectorAll<HTMLElement>('[data-condition]')].map(
        ({ dataset }) => dataset['condition'],
      )
    expect(shown()).toEqual(['unmet', 'unclear'])
    await list.getByRole('button', { name: '另有 2 条符合' }).click()
    expect(shown()).toEqual(['unmet', 'unclear', 'met', 'met'])
    // they count like the fields do
    await expect.element(foot().getByText('3 项一致')).toBeVisible()
    await expect.element(foot().getByText('2 项需核对')).toBeVisible()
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
      '未能核对',
    ]) {
      await expect.element(foot().getByText(said)).toBeVisible()
    }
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
    await expect.element(foot().getByText('1 项一致'), { timeout: 8_000 }).toBeVisible()
  })

  it('say what is being done and how far it is, and go on to the next piece', async () => {
    const at = (says: string, done: number) =>
      hintsOf({ state: 'working', progress: { says, done, of: 6 }, fields: [], values: [] })
    const said = [at('正在读取材料，已读 1 页，共 2 页', 1), at('正在比对填写内容', 3), hintsOf()]
    const read = vi.fn(() => Effect.succeed({ advice: [said.at(0)!] }))
    await open({ stubs: { getReviewAdvice: read } })
    const pieces = () =>
      [...foot().element().querySelectorAll('[data-slot="strip"] [data-tone]')].map(
        (one) => (one as HTMLElement).dataset['tone'],
      )
    await expect.element(foot().getByText('正在读取材料，已读 1 页，共 2 页')).toBeVisible()
    expect(pieces()).toEqual(['past', 'ink', 'ahead', 'ahead', 'ahead', 'ahead'])
    said.shift()
    await expect.element(foot().getByText('正在比对填写内容'), { timeout: 5_000 }).toBeVisible()
    expect(pieces()).toEqual(['past', 'past', 'past', 'ink', 'ahead', 'ahead'])
    // and what was found is there by itself
    said.shift()
    await expect.element(foot().getByText('1 项一致'), { timeout: 5_000 }).toBeVisible()
    expect(pieces()).toEqual([])
  })

  it('say so at the top of a phone, before anything is scrolled', async () => {
    const progress = { says: '正在比对填写内容', done: 3, of: 6 }
    await open({ hints: hintsOf({ state: 'working', progress, fields: [], values: [] }) }, 390, 760)
    const head = page.getByTestId('bench-hints-head')
    await expect.element(head.getByText('正在核对')).toBeVisible()
    const [bar, body] = [head, page.getByTestId('bench-face')].map((one) =>
      one.element().getBoundingClientRect(),
    )
    expect(bar!.bottom).toBeLessThanOrEqual(body!.top + 1)
    // and only once
    expect(head.elements()).toHaveLength(1)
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
    await page.getByRole('button', { name: '材料中为「省部级」' }).click()
    await expect.poll(reading).toContain('证明-two.txt')
  })

  it('in the hand bring the papers up from below', async () => {
    await open({ hints: hintsOf() }, 390, 844)
    await expect.element(foot()).toBeVisible()
    expect(toneAt('level')).toBe('odd')
    await userEvent.click(page.getByRole('button', { name: '材料中为「省部级」' }))
    await expect.element(page.getByTestId('papers-sheet')).toBeVisible()
  })
})

describe('places in the papers', () => {
  const said = hintsOf()
  const hints = {
    field: (key: string) => said.fields.find(({ field }) => field === key),
    conditions: [],
  } as unknown as Hints

  it('stand out where the material says something else, and where the reader pressed', () => {
    const keys = ['subject', 'name', 'level']
    expect([...litOf(hints, keys, null)]).toEqual([
      [two.id, [{ page: 1, place: [100, 200, 400, 240], tone: 'odd', on: false }]],
    ])
    const pressed = { key: 'level', spots: said.fields[2]!.at, tone: 'odd' as const }
    // one place, and once
    expect(litOf(hints, keys, pressed).get(two.id)).toEqual([
      { page: 1, place: [100, 200, 400, 240], tone: 'odd', on: true },
    ])
    expect(litOf(null, keys, null).size).toBe(0)
  })

  it('turn with their paper', () => {
    const place = [100, 200, 400, 240] as const
    expect(turnedPlace(place, 1)).toEqual([760, 100, 800, 400])
    expect(turnedPlace(place, 2)).toEqual([600, 760, 900, 800])
    expect(turnedPlace(place, 3)).toEqual([200, 600, 240, 900])
    expect(turnedPlace(place, 4)).toEqual([100, 200, 400, 240])
  })
})
