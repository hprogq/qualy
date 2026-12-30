import { Effect, Stream } from 'effect'
import { afterEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import PublicationsPage from '../src/client/PublicationsPage.tsx'
import type {
  PublicationAccounts,
  PublicationChecks,
  PublicationDetail,
  PublicationEvent,
  PublicationResults,
  PublicationSince,
} from '../src/client/api.ts'
import {
  accountRow,
  accounts,
  addressNow,
  apiError,
  APPEALING,
  audience,
  BATCH_ID,
  checks,
  CLASS,
  COLLEGE,
  CADRES,
  CONDUCT,
  detail,
  FIRST,
  LI,
  list,
  mine,
  moment,
  ONE,
  pageOf,
  people,
  places,
  RACE,
  renderPage,
  results,
  SECOND,
  seen,
  SHOWING,
  SPORTS,
  stages,
  standing,
  summary,
  TWO,
  units,
  ZHANG,
} from './support/screen.tsx'

// Making a publication, reading what came of it, looking it over, deciding
// what people see of it, and letting it be seen.

afterEach(() => page.viewport(414, 896))

type Payload = Record<string, any>

const open = async (
  had: {
    publication?: Partial<PublicationDetail>
    list?: readonly ReturnType<typeof summary>[]
    results?: (unit: string | undefined) => Partial<PublicationResults>
    accounts?: (query: Record<string, string>) => Partial<PublicationAccounts>
    units?: typeof units
    checks?: Partial<PublicationChecks>
    since?: Partial<PublicationSince>
    events?: readonly PublicationEvent[]
    canMake?: boolean
    endpoints?: Record<string, unknown>
    size?: readonly [number, number]
  } = {},
  query = '',
) => {
  await page.viewport(...(had.size ?? [1440, 1000]))
  const sent: { what: string; payload?: Payload }[] = []
  const asked: { what: string; query: Record<string, string> }[] = []
  let now = detail(had.publication)
  const answers =
    (what: string, become: Partial<PublicationDetail> = {}) =>
    ({ payload }: { payload?: Payload } = {}) => {
      sent.push({ what, ...(payload === undefined ? {} : { payload }) })
      const { revision, contentHash, ...changed } = payload ?? {}
      now = { ...now, ...(what === 'change' ? changed : {}), ...become, revision: now.revision + 1 }
      return Effect.succeed({ publication: now })
    }
  const reads =
    <A,>(what: string, answer: (query: Record<string, string>) => A) =>
    ({ query: q = {} }: { query?: Record<string, string> } = {}) => {
      asked.push({ what, query: q })
      return Effect.succeed(answer(q))
    }
  await renderPage(
    <PublicationsPage />,
    `/assessment/batches/${BATCH_ID}/publications${query}`,
    {
      listPublications: () =>
        Effect.succeed({
          ...pageOf(had.list ?? [summary(had.publication)], { pageSize: 100 }),
          from: '2026-03-01T00:00:00.000Z',
          timezone: 'Asia/Shanghai',
          stages,
          canMake: had.canMake ?? true,
        }),
      getPublication: ({ params }: { params: { publicationId: string } }) =>
        Effect.succeed({
          publication: { ...now, id: params.publicationId },
          stages: stages.slice(1),
        }),
      getMoments: () =>
        Effect.succeed({
          span: {
            from: '2026-03-01T00:00:00.000Z',
            to: '2026-03-15T00:00:00.000Z',
            timezone: 'Asia/Shanghai',
            stages,
            steps: Array.from({ length: 14 }, (_, at) => ({
              at: new Date(Date.UTC(2026, 2, 1 + at)).toISOString(),
              reviewing: at,
            })),
          },
        }),
      getMomentCounts: reads('counts', ({ at }) => ({
        people: 3,
        counted: at === undefined ? 6 : 4,
        reviewing: at === undefined ? 0 : 2,
        unsent: 1,
      })),
      getMomentMoves: reads('moves', () => ({ people: 2 })),
      listPublicationUnits: reads('units', () => ({
        units: had.units ?? units,
        all: true,
        ring: CLASS,
      })),
      getPublicationResults: reads('results', ({ unitId }) => results(had.results?.(unitId))),
      listPublicationAccounts: reads('accounts', (asking) => accounts(had.accounts?.(asking))),
      getPublicationAppeals: () => Effect.succeed({ appeals: 2 }),
      getPublicationChecks: () => Effect.succeed(checks(had.checks)),
      getPublicationSince: () =>
        Effect.succeed({
          people: 0,
          up: 0,
          down: 0,
          at: '2026-03-15T00:00:00.000Z',
          rules: [],
          ...had.since,
        }),
      listPublicationEvents: () => Effect.succeed({ items: had.events ?? [], nextCursor: null }),
      previewPublication: ({ payload }: { payload: Payload }) => {
        sent.push({ what: 'preview', payload })
        const { ranks, others, numbers, order } = payload['audience'] ?? now.audience
        return Effect.succeed(
          seen({
            state: now.state,
            seenAt: now.state === 'open' ? '2026-03-12T02:00:05.000Z' : null,
            mine: mine({
              displayName: payload['participantId'] === ZHANG ? '张三' : '李四',
              places: places.filter(({ level }) => ranks.includes(level)),
            }),
            list: others === 'none' ? null : list({ shows: others, numbers, order }),
          }),
        )
      },
      previewStanding: () => Effect.succeed(standing()),
      previewPeople: () => Effect.succeed(people()),
      makePublication: answers('make', { id: SECOND, name: '第二次公示' }),
      remakePublication: answers('remake'),
      changePublication: answers('change'),
      confirmPublication: answers('confirm', { state: 'open' }),
      withdrawPublication: answers('withdraw', { state: 'draft' }),
      endPublication: answers('end', { state: 'ended' }),
      deletePublication: () => {
        sent.push({ what: 'delete' })
        return Effect.succeed({ ok: true })
      },
      checkPublication: () => {
        sent.push({ what: 'check' })
        return Effect.succeed({ intact: true, frame: true, differences: 0, people: [] })
      },
      exportPublication: ({ payload }: { payload: Payload }) => {
        sent.push({ what: 'export', payload })
        return Effect.succeed(Stream.fromIterable([new Uint8Array([1])]))
      },
      ...had.endpoints,
    },
    { personal: false, manage: true },
  )
  return {
    sent,
    asked,
    last: (what: string) => asked.findLast((one) => one.what === what)?.query,
    of: (what: string) => sent.filter((one) => one.what === what).map(({ payload }) => payload),
  }
}

const more = async (name: string) => {
  await page.getByRole('button', { name: '更多操作' }).click()
  await page.getByRole('menuitem', { name }).click()
}
const dialog = () => page.getByRole('dialog').last()
/** a fold of the settings, opened */
const fold = (name: RegExp) =>
  page.getByTestId('publication-settings').getByRole('button', { name })

describe('making one', () => {
  it('is how a round begins to be published, as of now or of any moment before', async () => {
    const { of, last } = await open({ list: [] })
    await expect.element(page.getByTestId('publications-none')).toBeVisible()
    await page.getByTestId('publication-to-make').click()
    await expect.element(dialog().getByText('6 条')).toBeVisible()
    // nothing has changed since this very moment
    await expect.element(dialog().getByText('0 人')).toBeVisible()
    await dialog().getByRole('button', { name: '「结果申诉」开始' }).click()
    await expect.poll(() => last('counts')?.['at']).toBe('2026-03-10T16:00:00.000Z')
    await expect.poll(() => last('moves')?.['at']).toBe('2026-03-10T16:00:00.000Z')
    await expect.element(dialog().getByText('2 条申报仍在审核中，不计入得分')).toBeVisible()
    await dialog().getByRole('textbox', { name: '公示名称' }).fill('结果公示')
    await dialog().getByTestId('publication-make').click()
    await expect
      .poll(() => of('make'))
      .toEqual([{ name: '结果公示', asOf: '2026-03-10T16:00:00.000Z', like: null }])
    await expect.poll(() => addressNow()).toContain(`publication=${SECOND}`)
  })

  it('moves along the round by the hour from the keyboard', async () => {
    const { last } = await open({ list: [] })
    await page.getByTestId('publication-to-make').click()
    const slide = dialog().getByRole('slider', { name: '数据截止时间' })
    await expect.element(slide).toHaveValue('336')
    slide.element().focus()
    await slide.fill('335')
    await expect.poll(() => last('counts')?.['at']).toBe('2026-03-14T23:00:00.000Z')
    // pulled back to the end it is whatever time it is then
    await expect.element(dialog().getByText('4 条')).toBeVisible()
    await slide.fill('336')
    await expect.element(dialog().getByText('6 条')).toBeVisible()
  })

  it('takes the settings of the last one along, or begins with the usual ones', async () => {
    const { of } = await open({ publication: { state: 'ended' } })
    await page.getByTestId('publication-to-make').click()
    await expect
      .element(dialog().getByRole('textbox', { name: '公示名称' }))
      .toHaveValue('第二次公示')
    await dialog().getByTestId('publication-make').click()
    await expect.poll(() => of('make')).toEqual([{ name: '第二次公示', asOf: null, like: FIRST }])
    await page.getByTestId('publication-to-make').click()
    await dialog().getByRole('radio', { name: '默认设置' }).click()
    await dialog().getByTestId('publication-make').click()
    await expect.poll(() => of('make')?.at(-1)?.['like']).toBeNull()
  })

  it('is not done while somebody cannot be scored, and says who', async () => {
    await open({
      list: [],
      endpoints: {
        makePublication: () =>
          Effect.fail(
            apiError('ASSESSMENT_PUBLICATION_UNSCORED', {
              total: 1,
              people: [{ displayName: '王五', businessNo: null, items: ['体育竞赛'] }],
            }),
          ),
      },
    })
    await page.getByTestId('publication-to-make').click()
    await dialog().getByTestId('publication-make').click()
    await expect
      .element(page.getByTestId('publication-unscored'))
      .toMatchTextContent('王五体育竞赛')
  })

  it('takes a draft’s copy again over the one that was looked at', async () => {
    const { of } = await open()
    await more('重新生成')
    await dialog().getByRole('button', { name: '当前时间' }).click()
    await dialog().getByTestId('publication-make').click()
    await expect.poll(() => of('remake')).toEqual([{ asOf: null, contentHash: 'hash-1' }])
  })
})

describe('how one came out', () => {
  const watched = {
    publication: { state: 'open', opensAt: '2026-03-11T00:00:00.000Z', seen: 1 } as const,
    units: units.map((unit) => ({ ...unit, unseen: 1 })),
    results: () => ({ seen: 1 }),
    accounts: (query: Record<string, string>) => ({
      unseen: 2,
      ...(query['only'] === 'unseen' ? { items: [accountRow()] } : {}),
    }),
  }

  it('opens on the draft that is still to be confirmed, before the one on show', async () => {
    await open({
      list: [
        summary({ id: SECOND, name: '第二次公示' }),
        summary({ state: 'open', opensAt: '2026-03-11T00:00:00.000Z' }),
      ],
      publication: { name: '第二次公示' },
    })
    await expect.element(page.getByRole('heading', { name: /第二次公示/ })).toBeVisible()
    await page.getByTestId('publication-choice').click()
    const rows = page.getByTestId('publication-row')
    expect(rows.elements().map((row) => row.textContent)).toEqual([
      expect.stringMatching(/^第二次公示.*3月11日 00:00草稿3 人$/),
      expect.stringMatching(/^第一次公示.*3月11日 00:00公示中3 人$/),
    ])
    await rows.last().click()
    await expect.poll(() => addressNow()).toContain(`publication=${FIRST}`)
  })

  it('is told for everybody, or for a unit pressed on the ring or found in the menu', async () => {
    const { last } = await open({
      results: (unit) =>
        unit === undefined
          ? {}
          : {
              unit: { id: unit, name: unit === ONE ? '软件一班' : '软件二班', kind: '班级' },
              people: 2,
            },
    })
    const ring = page.getByRole('img', { name: '2 个班级，共 3 人' })
    await expect.element(ring).toBeVisible()
    await expect
      .element(page.getByRole('row', { name: /^总分/ }).first())
      .toMatchTextContent('3.17')
    ring
      .element()
      .querySelector(`[data-unit="${ONE}"]`)!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await expect.poll(() => last('results')?.['unitId']).toBe(ONE)
    await expect.poll(() => last('accounts')?.['unitId']).toBe(ONE)
    await expect.element(page.getByTestId('unit-menu')).toMatchTextContent('软件一班')
    await page.getByTestId('unit-menu').click()
    await page.getByRole('searchbox', { name: '搜索单位' }).fill('二班')
    await page.getByRole('button', { name: /^软件二班/ }).click()
    await expect.poll(() => last('results')?.['unitId']).toBe(TWO)
    expect(addressNow()).toContain(`unit=${TWO}`)
  })

  it('says who has looked at it while it is on show, and lists those who have not', async () => {
    const { last } = await open(watched)
    await expect.element(page.getByTestId('results-seen')).toMatchTextContent('已查看1未查看2')
    await page.getByTestId('unit-menu').click()
    await expect
      .element(page.getByRole('button', { name: /^软件一班/ }))
      .toMatchTextContent('未查看 12 人')
    await page
      .getByRole('button', { name: /^全部参评人/ })
      .last()
      .click()
    await page.getByRole('button', { name: /^未查看 2/ }).click()
    await expect.poll(() => last('accounts')?.['only']).toBe('unseen')
    await expect.poll(() => page.getByTestId('account-row').elements().length).toBe(1)
    await page.getByRole('combobox', { name: '排列方式' }).click()
    await page.getByRole('option', { name: '按查看时间' }).click()
    await expect.poll(() => last('accounts')?.['sort']).toBe('seen')
  })

  it('opens the page somebody has before them, and goes on to the next of the list', async () => {
    const { of } = await open(watched)
    await page.getByRole('button', { name: '查看张三的公示页面' }).click()
    await expect.element(dialog().getByRole('heading', { name: '张三' }).first()).toBeVisible()
    await expect
      .element(page.getByTestId('person-facts'))
      .toMatchTextContent(moment('3月12日 10:00'))
    await expect.element(page.getByTestId('person-facts')).toMatchTextContent('公示期内申诉2 条')
    expect(addressNow()).toContain(`person=${ZHANG}`)
    await dialog().getByRole('button', { name: '下一人' }).click()
    await expect.poll(() => of('preview').at(-1)?.['participantId']).toBe(LI)
    // with the settings that are saved
    expect(of('preview').at(-1)?.['audience']).toBeNull()
    await dialog().getByRole('button', { name: '关闭' }).click()
    await expect.poll(() => addressNow()).not.toContain('person=')
  })

  it('leaves with whose results, how much of them and on how many sheets', async () => {
    const { of } = await open({ ...watched })
    await more('导出公示结果')
    await dialog()
      .getByRole('radio', { name: /^未查看的参评人/ })
      .click()
    await dialog().getByRole('checkbox', { name: '申报明细' }).click()
    await dialog()
      .getByRole('radio', { name: /^按班级/ })
      .click()
    await expect.element(dialog().getByText('共 2 张工作表')).toBeVisible()
    await dialog().getByTestId('publication-export').click()
    await expect
      .poll(() => of('export'))
      .toEqual([
        {
          unitId: null,
          unseen: true,
          ranks: true,
          numbers: true,
          units: true,
          groups: true,
          items: false,
          claims: true,
          seen: true,
          split: CLASS,
        },
      ])
  })
})

describe('looking it over', () => {
  const worth = {
    checks: {
      uncounted: { reviewing: 2, unsent: 1 },
      ties: { people: 4, groups: 2 },
      checked: { at: '2026-03-11T01:00:00.000Z', fine: true },
    },
    since: { people: 1, up: 1, down: 0 },
    publication: { audience: { ...audience, ranks: [CLASS] } },
  }

  it('counts on its tab what is worth a look, while it is a draft', async () => {
    await open(worth)
    await expect
      .element(page.getByRole('tab', { name: /数据核对/ }))
      .toMatchTextContent('数据核对3')
  })

  it('says of each how it stands, and lists what is behind it', async () => {
    const { sent } = await open(
      {
        ...worth,
        endpoints: {
          listPublicationUncounted: () =>
            Effect.succeed(
              pageOf([
                {
                  entryId: RACE,
                  displayName: '李四',
                  unit: '软件一班',
                  itemTitle: '体育竞赛',
                  status: 'in_review',
                  savedAt: '2026-03-09T01:00:00.000Z',
                },
              ]),
            ),
        },
      },
      '?tab=checks',
    )
    const states = () =>
      [...document.querySelectorAll('[data-check]')].map(
        (one) => `${one.getAttribute('data-check')!} ${one.getAttribute('data-state')!}`,
      )
    await expect
      .poll(states)
      .toEqual(['uncounted warn', 'since warn', 'ties warn', 'rules ok', 'whole ok'])
    // the first that is worth a look is open by itself
    await expect.element(page.getByRole('row', { name: /体育竞赛/ })).toMatchTextContent('审核中')
    await page.getByRole('button', { name: /数据一致性/ }).click()
    await expect
      .element(page.getByText('按批次记录重新计算 3 人，结果与公示数据一致'))
      .toBeVisible()
    await page.getByTestId('publication-check').click()
    await expect.poll(() => sent.some(({ what }) => what === 'check')).toBe(true)
    // what tells people of one total apart is decided among the settings
    await page.getByRole('button', { name: /名次并列/ }).click()
    await page.getByRole('button', { name: '设置同分规则' }).click()
    await expect.element(page.getByRole('group', { name: '总分相同时依次比较' })).toBeVisible()
  })

  it('makes nothing of equal totals where no places are told', async () => {
    await open({ ...worth, publication: {} }, '?tab=checks')
    await expect
      .poll(() => document.querySelector('[data-check="ties"]')?.getAttribute('data-state'))
      .toBe('info')
  })

  it('tells people whose results are not the same as the time before, and why', async () => {
    await open(
      {
        checks: {
          previous: {
            id: SECOND,
            name: '预公示',
            people: 1,
            up: 1,
            down: 2,
            rules: [{ kind: 'item-added', name: '体育竞赛', from: null, to: null }],
          },
        },
        endpoints: {
          listPublicationDifferences: () =>
            Effect.succeed(
              pageOf([
                {
                  participantId: LI,
                  displayName: '李四',
                  businessNo: '20260003',
                  unit: '软件一班',
                  kind: 'changed',
                  from: '1.25',
                  to: '2.00',
                  placeFrom: 3,
                  placeTo: 2,
                  items: [{ title: '体育竞赛', from: '0.00', to: '0.75' }],
                },
              ]),
            ),
        },
      },
      '?tab=checks&check=previous',
    )
    await expect
      .element(page.getByRole('row', { name: /李四/ }))
      .toMatchTextContent('李四软件一班1.25 → 2.00+0.753 → 2升 1体育竞赛0.00 → 0.75')
    await expect.element(page.getByText('新增项目')).toBeVisible()
  })
})

describe('what people see of it', () => {
  it('is one of four ways, and the page beside it follows each change', async () => {
    const { of } = await open({}, '?tab=settings')
    await expect.poll(() => of('preview').length).toBeGreaterThan(0)
    await expect.element(page.getByRole('radio', { name: '本人得分', exact: true })).toBeChecked()
    await page.getByRole('radio', { name: '公示名单和名次' }).click()
    await expect
      .poll(() => of('preview').at(-1)?.['audience'])
      .toMatchObject({ others: 'groups', ranks: [CLASS, COLLEGE], order: 'rank' })
    await expect
      .element(page.getByTestId('preview').getByRole('img', { name: /班级第 2 名/ }))
      .toBeVisible()
    // nobody confirms over settings that are not saved
    await expect.element(page.getByTestId('publication-to-confirm')).toBeDisabled()
    await page.getByTestId('publication-save').click()
    await expect
      .poll(() => of('change'))
      .toEqual([
        {
          revision: 1,
          audience: { ...audience, others: 'groups', ranks: [CLASS, COLLEGE], order: 'rank' },
        },
      ])
    await expect.element(page.getByTestId('publication-to-confirm')).toBeEnabled()
  })

  it('tells places in the kinds of unit that are ticked, one of them at least', async () => {
    const { of } = await open(
      { publication: { audience: { ...audience, ranks: [CLASS, COLLEGE], order: 'rank' } } },
      '?tab=settings&part=ranks',
    )
    const college = page.getByRole('checkbox', { name: /学院/ })
    await expect.element(college).toBeChecked()
    await expect.element(page.getByText('学校的人员与学院相同，不重复显示')).toBeVisible()
    await college.click()
    await expect.element(page.getByRole('checkbox', { name: /班级/ })).toBeDisabled()
    await page.getByRole('button', { name: '品德', exact: true }).click()
    // a group inside another may come before the one that holds it
    await page.getByRole('button', { name: '文体 / 学生工作', exact: true }).click()
    await page.getByRole('button', { name: '文体', exact: true }).click()
    await page.getByTestId('publication-save').click()
    await expect
      .poll(() => of('change').at(-1)?.['audience'])
      .toMatchObject({
        ranks: [CLASS],
        // in the order they were pressed
        ties: [CONDUCT, CADRES, SPORTS],
      })
  })

  it('lists the others to whom it is decided, in an order they can follow', async () => {
    const { of } = await open(
      { publication: { audience: { ...audience, others: 'total' } } },
      '?tab=settings&part=list',
    )
    await expect.element(page.getByRole('radio', { name: '按名次' })).toBeDisabled()
    await page.getByRole('radio', { name: '按学工号' }).click()
    // nobody can follow an order they are not told
    await expect.element(page.getByRole('switch', { name: '显示学工号' })).toBeChecked()
    await page.getByRole('combobox', { name: '可见范围' }).click()
    await page.getByRole('option', { name: '同一班级' }).click()
    await page.getByRole('radio', { name: '项目得分' }).click()
    await page.getByRole('checkbox', { name: '志愿服务' }).click()
    await page.getByTestId('publication-save').click()
    await expect
      .poll(() => of('change').at(-1)?.['audience'])
      .toEqual({
        ...audience,
        others: 'items',
        items: [RACE],
        within: CLASS,
        order: 'number',
        numbers: true,
      })
  })

  it('goes with a stage or between two times, and only its end once it is open', async () => {
    const { of } = await open({}, '?tab=settings&part=time')
    await page.getByRole('radio', { name: '跟随批次阶段' }).click()
    await expect.element(page.getByText('结果申诉', { exact: false }).last()).toBeVisible()
    await page.getByRole('radio', { name: /^结果公示/ }).click()
    await page.getByTestId('publication-save').click()
    await expect
      .poll(() => of('change').at(-1)?.['timing'])
      .toEqual({ kind: 'stage', stageId: SHOWING })
  })

  it('keeps the time it opened at', async () => {
    await open(
      {
        publication: {
          state: 'open',
          opensAt: '2026-03-11T00:00:00.000Z',
          closesAt: '2026-03-20T00:00:00.000Z',
          timing: {
            kind: 'times',
            opensAt: '2026-03-11T00:00:00.000Z',
            closesAt: '2026-03-20T00:00:00.000Z',
          },
        },
      },
      '?tab=settings&part=time',
    )
    await expect.element(page.getByRole('radio', { name: '跟随批次阶段' })).toBeDisabled()
    await expect
      .element(page.getByTestId('publication-settings').getByText(moment('3月11日 08:00')))
      .toBeVisible()
    await expect.element(page.getByText('保存后立即生效')).toBeVisible()
  })

  it('is looked at as anybody in it, at a desk, on a phone or by itself', async () => {
    const { of } = await open({}, '?tab=settings')
    await page.getByTestId('preview-person').click()
    await page.getByRole('button', { name: /李四/ }).click()
    await expect.poll(() => of('preview').at(-1)?.['participantId']).toBe(LI)
    await page.getByRole('radio', { name: '手机' }).click()
    await expect.element(page.getByTestId('preview')).toHaveAttribute('data-device', 'hand')
    await page.getByRole('button', { name: '全屏预览' }).click()
    await expect.element(dialog().getByTestId('publication')).toBeVisible()
  })

  it('is left as it was when the changes are given up', async () => {
    const { of } = await open({}, '?tab=settings&part=words')
    const name = page.getByRole('textbox', { name: '公示名称' })
    await name.fill('结果公示')
    await expect.element(page.getByText('有未保存的更改')).toBeVisible()
    await page.getByRole('button', { name: '放弃更改' }).click()
    await expect.element(name).toHaveValue('第一次公示')
    expect(of('change')).toEqual([])
  })
})

describe('letting it be seen', () => {
  it('says once more what is shown to whom and what is worth a look', async () => {
    const { of } = await open({
      publication: {
        audience: {
          ...audience,
          others: 'groups',
          ranks: [CLASS, COLLEGE],
          order: 'rank',
          within: CLASS,
        },
        replaces: { id: SECOND, name: '预公示' },
      },
      checks: { uncounted: { reviewing: 2, unsent: 0 } },
    })
    await expect.element(page.getByRole('tab', { name: /数据核对/ })).toMatchTextContent('1')
    await page.getByTestId('publication-to-confirm').click()
    await expect.element(dialog()).toMatchTextContent('公开内容公示名单和名次名次班级、学院')
    await expect.element(dialog()).toMatchTextContent('同一班级可见，显示姓名、分组得分、总分')
    await expect.element(dialog()).toMatchTextContent('申诉公示期间开放')
    const notes = page.getByTestId('confirm-notes')
    await expect.element(notes).toMatchTextContent('「预公示」将同时结束')
    await expect.element(notes).toMatchTextContent('2 条申报仍在审核中，不计入得分')
    await dialog().getByTestId('publication-confirm').click()
    // the copy and the settings that were on the screen
    await expect.poll(() => of('confirm')).toEqual([{ contentHash: 'hash-1', revision: 1 }])
  })

  it('leads to what is worth a look, and leaves it unconfirmed', async () => {
    const { of } = await open({ checks: { uncounted: { reviewing: 2, unsent: 0 } } })
    await expect.element(page.getByRole('tab', { name: /数据核对/ })).toMatchTextContent('1')
    await page.getByTestId('publication-to-confirm').click()
    await page.getByTestId('confirm-notes').getByRole('button').click()
    await expect.poll(() => addressNow()).toContain('check=uncounted')
    expect(of('confirm')).toEqual([])
  })

  it('is told to look again when it was changed meanwhile', async () => {
    await open({
      endpoints: {
        confirmPublication: () => Effect.fail(apiError('ASSESSMENT_PUBLICATION_CHANGED', {})),
      },
    })
    await page.getByTestId('publication-to-confirm').click()
    await dialog().getByTestId('publication-confirm').click()
    await expect.element(page.getByText('内容已被他人更新，请核对后重试')).toBeVisible()
  })

  it('is taken back while nobody has seen it', async () => {
    const first = await open({
      publication: { state: 'scheduled', opensAt: '2099-01-01T00:00:00.000Z' },
    })
    await more('撤回确认')
    await expect.poll(() => first.sent.some(({ what }) => what === 'withdraw')).toBe(true)
  })

  it('ends with a reason people can read', async () => {
    const { of } = await open({
      publication: { state: 'open', opensAt: '2026-03-11T00:00:00.000Z', seen: 0 },
    })
    await more('提前结束')
    await expect.element(page.getByTestId('publication-end')).toBeDisabled()
    await dialog().getByRole('textbox', { name: '结束原因' }).fill('规则有误')
    await page.getByTestId('publication-end').click()
    await expect.poll(() => of('end')).toEqual([{ reason: '规则有误' }])
  })

  it('is deleted only as a draft, once somebody says so', async () => {
    const { sent } = await open()
    await more('删除草稿')
    await page.getByRole('alertdialog').getByRole('button', { name: '删除草稿' }).click()
    await expect.poll(() => sent.some(({ what }) => what === 'delete')).toBe(true)
  })
})

describe('what was done to it', () => {
  const event = (over: Partial<PublicationEvent>): PublicationEvent => ({
    id: 'event-1',
    kind: 'made',
    actorName: '李老师',
    occurredAt: '2026-03-11T01:00:00.000Z',
    changes: {},
    asOf: null,
    people: null,
    timing: null,
    reason: null,
    check: null,
    ...over,
  })

  it('is told in lines, what each decision was and became, with when it opened by itself', async () => {
    await open(
      {
        publication: {
          state: 'open',
          opensAt: '2026-03-12T00:00:00.000Z',
          timing: { kind: 'stage', stageId: APPEALING },
          stage: stages[1]!,
        },
        events: [
          event({
            id: 'event-3',
            kind: 'changed',
            occurredAt: '2026-03-11T03:00:00.000Z',
            changes: {
              audience: {
                from: audience,
                to: {
                  ...audience,
                  others: 'total',
                  ranks: [CLASS],
                  order: 'rank',
                  within: CLASS,
                  ties: [CADRES, SPORTS],
                },
              },
              timing: {
                from: { kind: 'times', opensAt: null, closesAt: null },
                to: { kind: 'stage', stageId: APPEALING },
              },
            },
          }),
          event({ asOf: '2026-03-10T16:00:00.000Z', people: 3 }),
        ],
      },
      '?tab=events',
    )
    const rows = page.getByTestId('publication-event')
    await expect
      .poll(() => rows.elements().map((row) => row.getAttribute('data-kind')))
      .toEqual(['opened', 'changed', 'made'])
    await expect.element(rows.nth(0)).toMatchTextContent('随「结果申诉」阶段开始')
    const changed = rows.nth(1)
    await expect.element(changed).toMatchTextContent('公开内容本人得分 → 公示名单和名次')
    await expect.element(changed).toMatchTextContent('可见范围全部参评人 → 同一班级')
    await expect.element(changed).toMatchTextContent('名次并列 → 文体 / 学生工作、文体')
    await expect.element(changed).toMatchTextContent('公示时间确认后开始 → 随「结果申诉」阶段')
    await expect.element(rows.nth(2)).toMatchTextContent('数据截止2026年3月11日 00:00:00')
  })
})

describe('on a phone', () => {
  it('has the next step at its foot, and the settings to be saved there', async () => {
    const { of } = await open({ size: [390, 844] })
    await expect.element(page.getByTestId('publication-to-confirm')).toBeVisible()
    await expect.element(page.getByRole('button', { name: '查看张三的公示页面' })).toBeVisible()
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390)
    await page.getByRole('tab', { name: '公示设置' }).click()
    await page.getByRole('radio', { name: '本人得分和名次' }).click()
    await page.getByRole('button', { name: '预览', exact: true }).click()
    await expect.poll(() => of('preview').at(-1)?.['audience']).toMatchObject({ others: 'none' })
    await dialog().getByRole('button', { name: '关闭' }).click()
    await page.getByTestId('publication-save').click()
    await expect.poll(() => of('change').at(-1)?.['audience']).toMatchObject({ order: 'rank' })
  })

  it('ends above the bar at the foot of the window, and not under it', async () => {
    await open({ size: [390, 500] })
    await expect.element(page.getByTestId('publication-to-confirm')).toBeVisible()
    // the bar stands under the room of the page, whose sheet scrolls within that
    const room = page.getByTestId('page-room').element() as HTMLElement
    room.style.height = '444px'
    const sheet = room.querySelector<HTMLElement>('[data-slot="folio-scroll"]')!
    await expect.poll(() => sheet.scrollHeight).toBeGreaterThan(500)
    sheet.scrollTop = sheet.scrollHeight
    expect(sheet.scrollTop).toBeGreaterThan(0)
    expect(sheet.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      room.getBoundingClientRect().bottom + 0.5,
    )
  })

  it('opens a check in the place of the list of them', async () => {
    await open({ size: [390, 844] }, '?tab=checks')
    await page.getByRole('button', { name: /计分规则/ }).click()
    await expect.element(page.getByText('数据截止后，项目和分组没有调整')).toBeVisible()
    await page.getByRole('button', { name: '全部核对项' }).click()
    await expect.element(page.getByRole('button', { name: /名次并列/ })).toBeVisible()
  })

  it('says of a round with nothing to publish any more that it is over', async () => {
    await open({ list: [], canMake: false, size: [390, 844] })
    await expect
      .element(page.getByTestId('publications-none'))
      .toMatchTextContent('批次尚未开始或已归档')
    expect(page.getByTestId('publication-to-make').elements()).toHaveLength(0)
  })
})

it('keeps to folds that are there', async () => {
  await open({}, '?tab=settings')
  // no places are told and nobody is listed, so there is nothing to decide about either
  await expect.element(fold(/公开内容/)).toBeVisible()
  expect(fold(/^名次/).elements()).toHaveLength(0)
  expect(fold(/^公示名单/).elements()).toHaveLength(0)
})

it('opens a fold without shutting another, and one of them shut leaves the rest', async () => {
  await open({}, '?tab=settings')
  const way = fold(/公开内容/)
  const time = fold(/^公示时间/)
  await expect.element(way).toHaveAttribute('aria-expanded', 'true')
  await time.click()
  await expect.element(time).toHaveAttribute('aria-expanded', 'true')
  await expect.element(way).toHaveAttribute('aria-expanded', 'true')
  await way.click()
  await expect.element(way).toHaveAttribute('aria-expanded', 'false')
  await expect.element(time).toHaveAttribute('aria-expanded', 'true')
})
