import { Effect, Stream } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import {
  actOf,
  type Asked,
  claimOf,
  claimsPageOf,
  type ClaimsScene,
  clearRound,
  DEFAULT_VIEWPORT,
  entryId,
  findingsOf,
  foundOf,
  ITEM_ID,
  managedBatch,
  openClaims,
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
  await expect.element(page.getByText('申报记录').first()).toBeVisible()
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
  const differing = findingsOf({ differing: 1, differ: { items: [foundOf(1)], many: 1 } })
  const round = { ...clearRound, differ: [{ itemId: ITEM_ID, many: 1, names: ['数学竞赛'] }] }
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

  it('is found by the fields somebody chooses', async () => {
    const asked: Asked[] = []
    const { on } = differing
    await open(`?item=${ITEM_ID}&tab=checks`, {
      stubs: {
        getQuestionFindings: ({ query }: { query: Asked }) => {
          asked.push(query)
          return Effect.succeed({
            ...differing,
            on: [...on, { ...on[0]!, key: 'field:rank', name: '获奖序位', kind: 'number' }],
          })
        },
      },
    })
    await page.getByRole('combobox', { name: '核对字段' }).click()
    await page.getByRole('option', { name: '获奖序位' }).click()
    await expect.poll(() => said().get('on')).toBe('field:rank')
    expect(said().get('by')).toBe('field:name')
    await expect.poll(() => asked.at(-1)).toMatchObject({ by: 'field:name', on: 'field:rank' })
  })

  it('is not raised where most of them differ anyway, and can be seen all the same', async () => {
    await open(`?item=${ITEM_ID}&tab=checks`, {
      findings: findingsOf({ compared: 6, differing: 5 }),
    })
    await expect.element(page.getByTestId('check-fine')).toMatchTextContent('本就不同')
    await page.getByRole('button', { name: '查看认定不同的 5 组' }).click()
    await expect.poll(() => said().get('by')).toBe('field:name')
    expect(said().get('on')).toBe('field:level')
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
              differing: 1,
              differ: {
                items: [
                  foundOf(1, {
                    checked: checked ? { at: new Date().toISOString(), byName: '李老师' } : null,
                  }),
                ],
                many: 1,
              },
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
