import { Effect, Stream } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import {
  actOf,
  type Asked,
  claimOf,
  claimsPageOf,
  type ClaimsScene,
  clearRound,
  comparedOf,
  DEFAULT_VIEWPORT,
  entryId,
  findingsOf,
  foundList,
  foundOf,
  ITEM_ID,
  managedBatch,
  openClaims,
  OTHER_ITEM_ID,
  participantId,
  standingClaims,
  stampOf,
} from './support/claims-pages.tsx'
import { addressNow, apiError } from './support/screen.tsx'

// The other ways the claims of a round are read: what each field holds over
// all of them, what is worth another look, what reviewers did with them, and
// all of it as a file.

afterEach(() => page.viewport(DEFAULT_VIEWPORT.width, DEFAULT_VIEWPORT.height))

const said = () => new URL(addressNow(), 'http://here').searchParams

const open = async (at: string, scene: ClaimsScene = {}, width = 1440, height = 900) => {
  await page.viewport(width, height)
  const rendered = await openClaims({ ...scene, at })
  // in the hand a list is a page of its own, under its own name
  const name =
    width < 768 && at !== '' ? page.getByRole('heading', { level: 1 }) : page.getByText('申报记录')
  await expect.element(name.first()).toBeVisible()
  return rendered
}

describe('what the fields hold', () => {
  const section = (name: string) => page.getByRole('region', { name })
  const rows = [
    ...standingClaims,
    claimOf(7, {
      cells: { 'field:name': '全国大学生数学竞赛', 'field:level': 'provincial' },
      was: { 'field:level': 'national' },
    }),
  ]

  it('is told field by field: how many said something, and what how often', async () => {
    await open(`?item=${ITEM_ID}&tab=fields`, { rows })
    const level = section('获奖级别')
    await expect.element(level).toMatchTextContent('单选，2 个选项')
    await expect.element(level).toMatchTextContent('已填写 6 / 6')
    await expect.element(level.getByRole('button', { name: /^国家级/ })).toMatchTextContent('83%')
    await expect.element(level).toMatchTextContent('认定调整1 条')
    await expect.element(section('竞赛名称')).toMatchTextContent('重复出现1 项')
  })

  it('leads from a value to the claims that say it', async () => {
    await open(`?item=${ITEM_ID}&tab=fields`, { rows })
    await section('获奖级别')
      .getByRole('button', { name: /^省部级/ })
      .click()
    await expect.poll(() => said().get('tab')).toBeNull()
    expect(said().get('f')).toBe(JSON.stringify({ 'field:level': ['provincial'] }))
    await expect
      .poll(() => page.getByTestId('claims-table').getByRole('row').elements().length)
      .toBe(2)
  })

  it('is counted as it was determined, or as it was filed', async () => {
    const asked: Asked[] = []
    await open(`?item=${ITEM_ID}&tab=fields`, {
      rows,
      stubs: {
        listClaims: ({ query }: { query: Asked }) => {
          asked.push(query)
          return Effect.succeed(claimsPageOf(rows, query))
        },
      },
    })
    await expect.element(section('获奖级别')).toMatchTextContent('省部级')
    await page.getByRole('radio', { name: '申报内容' }).click({ force: true })
    await expect.poll(() => asked.at(-1)?.basis).toBe('filed')
    // everybody filed the same: what it was changed to is no part of this
    await expect.element(section('获奖级别')).not.toMatchTextContent('省部级')
    // and a value that is not what the list finds claims by leads nowhere
    expect(section('获奖级别').getByRole('button').elements()).toHaveLength(0)
    // every field is read at once, and no claim by itself
    expect(asked.at(-1)).toMatchObject({ columns: '*', limit: '1' })
  })

  it.each([
    ['a desk', 1440, 900],
    ['a phone', 390, 844],
  ])('tells values that differ at their end apart, on %s', async (_, width, height) => {
    const page1 = claimsPageOf(rows, { itemId: ITEM_ID })
    const terms = ['2025-2026学年第一学期', '2025-2026学年第二学期']
    await open(
      `?item=${ITEM_ID}&tab=fields`,
      {
        stubs: {
          listClaims: () =>
            Effect.succeed({
              ...page1,
              fields: [
                {
                  ...{ key: 'field:term', name: '获奖学期', kind: 'choice', whole: false },
                  ...{ judged: false, staff: false },
                  options: terms.map((label, at) => ({ value: String(at), label })),
                },
              ],
              facts: [
                {
                  ...{ column: 'field:term', filled: 6, blank: 0, kinds: 2, repeated: 2 },
                  ...{ lengths: null, scale: null },
                  values: terms.map((_label, at) => ({ key: String(at), many: 3 })),
                },
              ],
            }),
        },
      },
      width,
      height,
    )
    for (const term of terms) {
      const name = section('获奖学期').getByText(term, { exact: true })
      await expect.element(name).toBeVisible()
      const { scrollWidth, clientWidth, scrollHeight, clientHeight } = name.element()
      expect([scrollWidth - clientWidth, scrollHeight - clientHeight]).toEqual([0, 0])
    }
  })

  it('draws a scale with its few values under it, each with how many say it', async () => {
    const page1 = claimsPageOf(rows, { itemId: ITEM_ID })
    await open(`?item=${ITEM_ID}&tab=fields`, {
      stubs: {
        listClaims: () =>
          Effect.succeed({
            ...page1,
            fields: [
              {
                key: 'field:points',
                name: '参与分',
                kind: 'number',
                whole: false,
                options: [],
                judged: true,
                staff: false,
              },
            ],
            facts: [
              ...page1.facts,
              {
                column: 'field:points',
                filled: 6,
                blank: 1,
                kinds: 0,
                values: [],
                repeated: 0,
                lengths: null,
                scale: {
                  least: 0.2,
                  quarter: 0.2,
                  middle: 0.2,
                  threeQuarters: 0.5,
                  most: 1,
                  mean: 0.38,
                  deviation: 0.3,
                  bins: Array.from({ length: 48 }, (_, at) =>
                    at === 0 ? 4 : at % 24 === 0 ? 1 : 0,
                  ),
                  few: [
                    { at: 0.2, many: 4 },
                    { at: 0.5, many: 1 },
                    { at: 1, many: 1 },
                  ],
                },
              },
            ],
          }),
      },
    })
    const points = section('参与分')
    await expect.element(points).toMatchTextContent('小数')
    await expect.element(points).toMatchTextContent('0.24')
    await expect.element(points).toMatchTextContent('0.51')
    await expect.element(points).toMatchTextContent('标准差0.3')
  })
})

describe('what is worth another look', () => {
  const differing = findingsOf({
    compared: comparedOf({
      calls: true,
      fields: [{ column: 'field:level', compared: 6, differing: 1 }],
    }),
    differ: foundList(foundOf(1)),
  })
  const onIt = { itemId: ITEM_ID, many: 1, names: ['数学竞赛'], on: '获奖级别', calls: true }
  const round = { ...clearRound, differ: [onIt] }
  const rank = { key: 'field:rank', name: '获奖序位', kind: 'number' } as const
  /** the same question with a place in the team determined as well, which hardly a name agrees in */
  const teams = findingsOf({
    ...differing,
    on: [...differing.on, { ...differing.on[0]!, ...rank, options: [] }],
    compared: comparedOf({
      calls: true,
      fields: [
        { column: 'field:level', compared: 6, differing: 1 },
        { column: 'field:rank', compared: 6, differing: 5 },
      ],
    }),
  })
  const panel = () => page.getByTestId('check-panel')

  it('is marked beside its question and counted on the tab', async () => {
    await open('', { round, findings: differing })
    await expect.element(page.getByRole('img', { name: '有需要核对的内容' })).toBeVisible()
    await page.getByRole('tab', { name: /数据核对/ }).click()
    // over all questions it leads to the one it is on
    await panel()
      .getByRole('button', { name: /学科竞赛/ })
      .click()
    await expect.poll(() => said().get('item')).toBe(ITEM_ID)
    expect(said().get('tab')).toBe('checks')
    expect(said().get('check')).toBe('differ')
  })

  it('tells how the claims of one name were determined, and the odd ones by themselves', async () => {
    await open(`?item=${ITEM_ID}&tab=checks`, { round, findings: differing })
    await expect.element(panel()).toMatchTextContent('竞赛名称相同、获奖级别认定不同的申报')
    const group = panel().getByRole('button', { name: /全国大学生数学竞赛/ })
    // the first of them stands open
    await expect.element(group).toHaveAttribute('aria-expanded', 'true')
    await expect.element(group).toMatchTextContent('国家级3 条')
    await expect.element(group).toMatchTextContent('省部级1 条')
    const odd = panel().getByTestId('found-claim')
    await expect.element(odd).toMatchTextContent('李明')
    await expect.element(odd).toMatchTextContent('证书为省赛')
    await expect.element(panel()).toMatchTextContent('其余 3 条认定为 国家级')
    await odd.click()
    await expect.poll(() => said().get('claim')).toBe(entryId(2))
  })

  it('says of every field how much differs in it, and looks where somebody chooses', async () => {
    const asked: Asked[] = []
    await open(`?item=${ITEM_ID}&tab=checks`, {
      round,
      stubs: {
        getQuestionFindings: ({ query }: { query: Asked }) => {
          asked.push(query)
          return Effect.succeed(
            query['on'] === 'field:rank'
              ? {
                  ...teams,
                  compared: { ...teams.compared!, on: 'field:rank', calls: false },
                  differ: foundList(
                    ...[1, 2, 3, 4, 5].map((n) =>
                      foundOf(n, {
                        words: [`竞赛 ${String(n)}`],
                        values: [1, 2, 3, 4].map((said) => ({ said: String(said), many: 1 })),
                        claims: [],
                      }),
                    ),
                  ),
                }
              : teams,
          )
        },
      },
    })
    const fields = panel().getByRole('radiogroup', { name: '核对字段' })
    await expect
      .element(fields.getByRole('radio', { name: '获奖级别，6 组中 1 组不同' }))
      .toHaveAttribute('aria-checked', 'true')
    // a row of choices is one stop, and the arrow keys move in it
    fields
      .getByRole('radio', { name: /^获奖级别/ })
      .element()
      .focus()
    await userEvent.keyboard('{ArrowRight}')
    await expect.poll(() => said().get('on')).toBe('field:rank')
    const rank = fields.getByRole('radio', { name: '获奖序位，6 组中 5 组不同' })
    await expect.element(rank).toHaveAttribute('aria-checked', 'true')
    await expect.element(rank).toHaveFocus()
    await expect.poll(() => asked.at(-1)).toMatchObject({ on: 'field:rank' })
    // all of it is listed, though it asks for nobody: hardly a name agrees in it
    await expect.element(panel()).toMatchTextContent('竞赛名称相同、获奖序位认定不同的申报')
    await expect
      .poll(
        () =>
          panel()
            .getByRole('button', { name: /^竞赛 / })
            .elements().length,
      )
      .toBe(5)
    await expect
      .element(panel().getByRole('button', { name: /^竞赛 1/ }))
      .toMatchTextContent('另 1 种')
    const kind = page.getByRole('tab', { name: /^认定不一致/ })
    await expect.element(kind).toMatchTextContent('5')
    expect(kind.element().querySelector('[data-tone="due"]')).toBeNull()
  })

  it('is laid together by as many fields as somebody chooses, and always by one', async () => {
    const asked: Asked[] = []
    await open(`?item=${ITEM_ID}&tab=checks`, {
      round,
      stubs: {
        getQuestionFindings: ({ query }: { query: Asked }) => {
          asked.push(query)
          const by = String(query['by'] ?? 'field:name').split(',')
          return Effect.succeed({ ...differing, compared: { ...differing.compared!, by } })
        },
      },
    })
    const key = panel().getByRole('button', { name: '竞赛名称', exact: true })
    await key.click()
    const field = (name: string) => page.getByRole('checkbox', { name: new RegExp(`^${name}`) })
    await expect.element(field('竞赛名称')).toBeDisabled()
    await field('获奖级别').click()
    await expect.poll(() => said().get('by')).toBe('field:name,field:level')
    await expect.poll(() => asked.at(-1)).toMatchObject({ by: 'field:name,field:level' })
    await expect
      .element(panel())
      .toMatchTextContent('竞赛名称、获奖级别相同、获奖级别认定不同的申报')
    await field('竞赛名称').click()
    await expect.poll(() => said().get('by')).toBe('field:level')
  })

  it('says how else a name was written, and finds the records of all of them', async () => {
    await open(`?item=${ITEM_ID}&tab=checks`, {
      round,
      findings: {
        ...differing,
        differ: foundList(
          foundOf(1, { others: [['第十七届全国大学生数学竞赛'], ['数学竞赛（全国）']], ways: 2 }),
        ),
      },
    })
    await expect
      .element(panel())
      .toMatchTextContent('另有写法：第十七届全国大学生数学竞赛、数学竞赛（全国）')
    await panel().getByRole('button', { name: '在记录中查看' }).click()
    await expect.poll(() => said().get('tab')).toBeNull()
    expect(JSON.parse(said().get('f')!)).toEqual({
      'field:name': ['全国大学生数学竞赛', '第十七届全国大学生数学竞赛', '数学竞赛（全国）'],
    })
  })

  it('finds the records by what was determined, never by what was filed in the compared field', async () => {
    const by = (...keys: string[]) => ({
      ...differing,
      compared: { ...differing.compared!, by: keys },
      differ: foundList(
        foundOf(1, { words: keys.map((key) => (key === 'field:name' ? 'A' : 'national')) }),
      ),
    })
    await open(`?item=${ITEM_ID}&tab=checks&by=field:name,field:level`, {
      round,
      findings: by('field:name', 'field:level'),
    })
    await panel().getByRole('button', { name: '在记录中查看' }).click()
    await expect.poll(() => JSON.parse(said().get('f') ?? '{}')).toEqual({ 'field:name': ['A'] })
  })

  it('leads to no records where a filter would leave some of them out', async () => {
    await open(`?item=${ITEM_ID}&tab=checks`, {
      round,
      findings: {
        ...differing,
        differ: foundList(foundOf(1, { others: [['第十七届全国大学生数学竞赛']], ways: 30 })),
      },
    })
    await expect.element(panel()).toMatchTextContent('另有写法：第十七届全国大学生数学竞赛等 30 种')
    await expect.element(panel().getByRole('button', { name: '发起复查' })).toBeVisible()
    expect(panel().getByRole('button', { name: '在记录中查看' }).elements()).toEqual([])
  })

  it('lists as many as somebody asks for, whether those before were looked at or not', async () => {
    const asked: Asked[] = []
    const rooms = Array.from({ length: 194 }, (_, n) =>
      foundOf(n + 1, { words: [`寝室 ${String(n + 1)}`], claims: [] }),
    )
    await open(`?item=${ITEM_ID}&tab=checks`, {
      round,
      stubs: {
        getQuestionFindings: ({ query }: { query: Asked }) => {
          asked.push(query)
          const all = foundList(...rooms)
          return Effect.succeed({
            ...differing,
            differ: { ...all, items: all.items.slice(0, Number(query['limit'] ?? 100)) },
          })
        },
      },
    })
    const listed = () =>
      panel()
        .getByRole('button', { name: /^寝室 / })
        .elements().length
    await expect.poll(listed).toBe(100)
    await expect.element(panel()).toMatchTextContent('另有 94 组')
    await panel().getByRole('button', { name: '加载更多' }).click()
    await expect.poll(() => said().get('groups')).toBe('200')
    await expect.poll(listed).toBe(194)
    expect(asked.at(-1)).toMatchObject({ limit: '200' })
    expect(panel().getByRole('button', { name: '加载更多' }).elements()).toEqual([])
  })

  it('stands apart over the round where it asks for nobody, and marks no question', async () => {
    await open('', {
      round: {
        ...clearRound,
        differ: [onIt, { ...onIt, itemId: OTHER_ITEM_ID, many: 194, on: '寝室身份', calls: false }],
      },
      findings: differing,
    })
    await expect
      .poll(() => page.getByRole('img', { name: '有需要核对的内容' }).elements().length)
      .toBe(1)
    await page.getByRole('tab', { name: /数据核对/ }).click()
    await expect
      .element(page.getByRole('tab', { name: /^认定不一致/ }))
      .toMatchTextContent('1 个项目1')
    await expect.element(page.getByTestId('round-checks')).toMatchTextContent('获奖级别：数学竞赛')
    const others = page.getByRole('region', { name: '其他差异' })
    await expect.element(others).toMatchTextContent('寝室身份：数学竞赛等')
    await expect.element(others).toMatchTextContent('194 组')
  })

  it('is noted as looked at by whoever runs the round, as it stood', async () => {
    const checkFinding = vi.fn((_: unknown) => Effect.succeed({ ok: true as const }))
    let checked = false
    await open(`?item=${ITEM_ID}&tab=checks`, {
      round,
      stubs: {
        checkFinding: (input: unknown) => {
          checked = true
          return checkFinding(input)
        },
        getQuestionFindings: () =>
          Effect.succeed(
            findingsOf({
              ...differing,
              differ: foundList(
                foundOf(1, {
                  checked: checked ? { at: new Date().toISOString(), byName: '李老师' } : null,
                }),
              ),
            }),
          ),
      },
    })
    await panel().getByRole('button', { name: '标记为已核对' }).click()
    await expect.poll(() => checkFinding.mock.calls.length).toBe(1)
    expect(checkFinding.mock.calls[0]![0]).toMatchObject({
      payload: {
        itemId: ITEM_ID,
        kind: 'differ',
        finding: stampOf(1),
        stamp: stampOf(1),
        // by the fields it was found by, whoever chose them
        by: ['field:name'],
        on: 'field:level',
        checked: true,
      },
    })
    // put away with who looked at it, and brought back from there
    await expect.element(page.getByTestId('check-fine')).toHaveTextContent('全部核对完毕')
    await panel().getByRole('button', { name: '已核对 1 组' }).click()
    await expect.element(panel()).toMatchTextContent('李老师')
    await panel()
      .getByRole('button', { name: /全国大学生数学竞赛/ })
      .click()
    await expect.element(panel().getByRole('button', { name: '恢复核对' })).toBeVisible()
  })

  it('says when what was looked at is not what it was any more', async () => {
    await open(`?item=${ITEM_ID}&tab=checks`, {
      findings: differing,
      stubs: { checkFinding: () => Effect.fail(apiError('ASSESSMENT_FINDING_CHANGED')) },
    })
    await panel().getByRole('button', { name: '标记为已核对' }).click()
    await expect.element(page.getByText('相关申报已变化，请重新核对')).toBeVisible()
  })

  it('is only read by whoever does not run the round', async () => {
    await open(`?item=${ITEM_ID}&tab=checks`, {
      findings: differing,
      batch: managedBatch({
        capabilities: {
          personal: false,
          review: false,
          record: false,
          manage: false,
          redetermine: false,
          readAll: true,
          statistics: false,
        },
      }),
    })
    await expect.element(panel().getByRole('button', { name: '在记录中查看' })).toBeVisible()
    expect(panel().getByRole('button', { name: '标记为已核对' }).elements()).toHaveLength(0)
  })

  it('sends the odd ones to be looked at again', async () => {
    const reopenClaims = vi.fn((_: unknown) =>
      Effect.succeed({ results: [{ entryId: entryId(2), refused: null }] }),
    )
    await open(`?item=${ITEM_ID}&tab=checks`, { findings: differing, stubs: { reopenClaims } })
    await panel().getByRole('button', { name: '发起复查' }).click()
    const dialog = page.getByRole('dialog', { name: '发起复查' })
    await dialog.getByRole('textbox', { name: /复查原因/ }).fill('认定不一致')
    await dialog.getByRole('button', { name: '发起复查' }).click()
    await expect.poll(() => reopenClaims.mock.calls.length).toBe(1)
    expect(reopenClaims.mock.calls[0]![0]).toMatchObject({
      payload: { entryIds: [entryId(2)], reason: '认定不一致' },
    })
    await expect.poll(() => page.getByRole('dialog').elements().length).toBe(0)
  })

  it('goes one kind at a time in the hand', async () => {
    await open(`?item=${ITEM_ID}&tab=checks`, { round, findings: differing }, 390, 844)
    await page.getByRole('button', { name: /^认定不一致/ }).click()
    await expect.poll(() => said().get('check')).toBe('differ')
    await expect.element(page.getByTestId('found-claim')).toBeVisible()
    expect(document.documentElement.scrollWidth).toBe(390)
    await page.getByRole('button', { name: '全部核对项' }).click()
    await expect.element(page.getByRole('button', { name: /^重复申报/ })).toBeVisible()
  })
})

describe('what reviewers did', () => {
  const acts = [
    actOf(0, { entryId: entryId(1), at: new Date().toISOString() }),
    actOf(2, {
      verdict: 'refuse',
      reason: '证明材料无法清晰辨识',
      comment: '请重新拍摄',
      by: { id: 'reviewer-2', name: '赵老师' },
    }),
    actOf(5),
  ]
  const table = () => page.getByTestId('claims-table')

  it('is one table, whoever did it, with what each act came to', async () => {
    await open('?view=acts', { acts })
    await expect.poll(() => table().getByRole('row').elements().length).toBe(4)
    const refused = table().getByRole('row').nth(2)
    await expect.element(refused).toMatchTextContent('赵老师')
    await expect.element(refused).toMatchTextContent('证明材料无法清晰辨识：请重新拍摄')
    await expect.element(refused).toMatchTextContent('不通过')
    await expect
      .element(
        page.getByRole('group', { name: '按结论筛选' }).getByRole('button', { name: /^通过/ }),
      )
      .toMatchTextContent('2')
  })

  it('goes back as far as somebody asks', async () => {
    await open('?view=acts', { acts })
    await expect.poll(() => table().getByRole('row').elements().length).toBe(4)
    await page.getByRole('radio', { name: '近 3 天' }).click({ force: true })
    await expect.poll(() => said().get('when')).toBe('three')
    await expect.poll(() => table().getByRole('row').elements().length).toBe(3)
    await expect.element(page.getByTestId('narrowed')).toMatchTextContent('2')
  })

  it('is found by who did it, among the people it was done to', async () => {
    await open('?view=acts', { acts })
    await expect.poll(() => table().getByRole('row').elements().length).toBe(4)
    await page.getByRole('combobox', { name: '搜索审核记录' }).fill('赵老师')
    await page
      .getByRole('option', { name: /赵老师/ })
      .nth(1)
      .click()
    await expect.poll(() => said().get('f')).toBe(JSON.stringify({ by: ['reviewer-2'] }))
    await expect.poll(() => table().getByRole('row').elements().length).toBe(2)
  })

  it('opens the claim it was done to', async () => {
    await open('?view=acts', { acts })
    await table()
      .getByRole('row')
      .nth(2)
      .getByRole('button', { name: /赵老师/ })
      .click()
    await expect.element(page.getByTestId('claim-sheet')).toHaveAttribute('data-claim', entryId(2))
  })
})

describe('a copy of a list', () => {
  const bytes = () => Effect.succeed(Stream.make(new Uint8Array([80, 75, 3, 4])))

  it('holds what the list shows, or whatever else is chosen', async () => {
    const exportClaims = vi.fn((_: unknown) => bytes())
    const files: string[] = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      files.push(this.download)
    })
    try {
      await open(`?item=${ITEM_ID}&q=数学`, { stubs: { exportClaims } })
      await expect
        .poll(() => page.getByTestId('claims-table').getByRole('row').elements().length)
        .toBe(6)
      await page.getByRole('button', { name: '导出' }).click()
      const dialog = page.getByRole('dialog', { name: '导出申报记录' })
      await expect
        .element(dialog.getByRole('radiogroup', { name: '范围' }))
        .toMatchTextContent('符合条件的申报5')
      await dialog.getByRole('button', { name: '导出 Excel' }).click()
      await expect.poll(() => exportClaims.mock.calls.length).toBe(1)
      expect(exportClaims.mock.calls[0]![0]).toMatchObject({
        payload: {
          of: 'claims',
          itemId: ITEM_ID,
          search: '数学',
          columns: 'field:name,field:level',
          course: false,
          sheets: 'one',
        },
      })
      await expect.poll(() => files).toHaveLength(1)
      expect(files[0]).toMatch(/^2026 春季综测 - 学科竞赛 - \d{4}-\d{2}-\d{2}\.xlsx$/)

      await page.getByRole('button', { name: '导出' }).click()
      await dialog.getByRole('radio', { name: /全部项目/ }).click({ force: true })
      await dialog.getByRole('radio', { name: '全部字段和审核过程' }).click({ force: true })
      // no two questions have the same fields, so each has a sheet of its own
      await expect.element(dialog.getByRole('radio', { name: '每个项目一张' })).toBeVisible()
      await dialog.getByRole('button', { name: '导出 Excel' }).click()
      await expect.poll(() => exportClaims.mock.calls.length).toBe(2)
      const second = exportClaims.mock.calls[1]![0] as { payload: Record<string, unknown> }
      expect(second.payload).toEqual({ of: 'claims', course: true, sheets: 'one' })
    } finally {
      click.mockRestore()
    }
  })

  it('is refused where it would be too large, and says how to go on', async () => {
    await open('', {
      stubs: {
        exportClaims: () =>
          Effect.fail(apiError('ASSESSMENT_EXPORT_TOO_LARGE', { many: 81234, most: 50000 })),
      },
    })
    await page.getByRole('button', { name: '导出' }).click()
    const dialog = page.getByRole('dialog', { name: '导出申报记录' })
    await dialog.getByRole('button', { name: '导出 Excel' }).click()
    await expect.element(dialog).toMatchTextContent('共 81,234 条，超过单次导出上限 50,000 条')
  })

  it('takes the rows somebody chose by themselves', async () => {
    const exportClaims = vi.fn((_: unknown) => bytes())
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    try {
      await open(`?who=${participantId(1)}`, { stubs: { exportClaims } })
      const rows = page.getByTestId('claims-table').getByRole('row')
      await expect.poll(() => rows.elements().length).toBe(2)
      await rows.nth(1).getByRole('checkbox').click()
      await page.getByLabelText('已选 1 条').getByRole('button', { name: '导出' }).click()
      const dialog = page.getByRole('dialog', { name: '导出申报记录' })
      await expect
        .element(dialog.getByRole('radiogroup', { name: '范围' }))
        .toMatchTextContent('所选申报1')
      await dialog.getByRole('button', { name: '导出 Excel' }).click()
      await expect.poll(() => exportClaims.mock.calls.length).toBe(1)
      expect(exportClaims.mock.calls[0]![0]).toMatchObject({
        payload: { ids: [entryId(1)], columns: 'called' },
      })
    } finally {
      click.mockRestore()
    }
  })
})
