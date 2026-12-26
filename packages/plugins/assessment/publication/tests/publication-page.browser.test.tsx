import { Effect } from 'effect'
import { afterEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { Seen, SeenPeople, SeenStanding } from '../src/client/api.ts'
import PublicationPage from '../src/client/PublicationPage.tsx'
import {
  addressNow,
  BATCH_ID,
  CLAIM_RACE,
  CLAIM_SERVICE,
  CLASS,
  COLLEGE,
  FIRST,
  list,
  mine,
  moment,
  ONE,
  owned,
  people,
  person,
  places,
  RACE,
  renderPage,
  SECOND,
  seen,
  standing,
  TWO,
} from './support/screen.tsx'

// What was published, as one of the people in it reads it.

afterEach(() => page.viewport(414, 896))

interface Asked {
  readonly standing: { readonly query: { readonly level: string } }[]
  readonly people: { readonly query: Record<string, string> }[]
  readonly seen: string[]
}

const open = async (
  had: {
    list?: readonly ReturnType<typeof owned>[]
    seen?: Record<string, Partial<Seen>>
    standing?: Partial<SeenStanding>
    people?: Partial<SeenPeople>
    assessment?: Record<string, unknown>
    size?: readonly [number, number]
  } = {},
  query = '',
) => {
  const asked: Asked = { standing: [], people: [], seen: [] }
  await page.viewport(...(had.size ?? [1280, 900]))
  await renderPage(
    <PublicationPage />,
    `/assessment/batches/${BATCH_ID}/published${query}`,
    {
      listMyPublications: () =>
        Effect.succeed({ timezone: 'Asia/Shanghai', publications: had.list ?? [owned()] }),
      getMyPublication: ({ params }: { params: { publicationId: string } }) =>
        Effect.succeed(seen({ id: params.publicationId, ...had.seen?.[params.publicationId] })),
      seePublication: ({ params }: { params: { publicationId: string } }) => {
        asked.seen.push(params.publicationId)
        return Effect.succeed({ seenAt: '2026-03-12T02:00:05.000Z' })
      },
      getMyStanding: (call: Asked['standing'][number]) => {
        asked.standing.push(call)
        return Effect.succeed(standing(had.standing))
      },
      listPublicationPeople: (call: Asked['people'][number]) => {
        asked.people.push(call)
        return Effect.succeed(people({ page: Number(call.query['page'] ?? 1), ...had.people }))
      },
    },
    had.assessment === undefined ? {} : { assessment: had.assessment },
  )
  await expect
    .element(page.getByTestId('publication').or(page.getByTestId('publication-none')).first())
    .toBeVisible()
  return asked
}

const own = () => page.getByRole('region', { name: '本人结果' })
const rows = () =>
  page
    .getByTestId('published-person')
    .elements()
    .map((row) => row.textContent)

describe('one’s own result', () => {
  it('stands with what it is of, and what it came to out of what can be had', async () => {
    const asked = await open({
      seen: { [FIRST]: { notes: '请核对**本人**得分', seenAt: '2026-03-11T01:02:03.000Z' } },
    })
    await expect.element(page.getByTestId('publication')).toHaveAttribute('data-state', 'open')
    // to the second, on the round's own clock: midnight there, four in the
    // afternoon the day before in the moment as it is stored
    await expect.element(page.getByText('数据截止 2026年3月11日 00:00:00')).toBeVisible()
    await expect.element(page.getByText(/^请核对/)).toBeVisible()
    await expect.element(own().getByRole('img', { name: '总分 2.00，满分 100.00' })).toBeVisible()
    const sports = own().getByRole('row', { name: /文体/ })
    await expect.element(sports).toMatchTextContent('文体2.00 / 10.0020.0%')
    // no places are told, so nothing is said of how the others did
    await expect.element(own().getByText('平均分')).not.toBeInTheDocument()
    expect(asked.standing).toHaveLength(0)
    // and nobody else is listed: what is left is what it is made of
    expect(page.getByRole('tab').elements()).toHaveLength(0)
    await expect.element(page.getByRole('heading', { name: '得分明细' })).toBeVisible()
    // they had looked before: that is not noted twice
    expect(asked.seen).toEqual([])
  })

  it('is noted as seen the first time it is on the page, and says when', async () => {
    const asked = await open({ seen: { [FIRST]: { seenAt: null } } })
    await expect
      .element(page.getByTestId('first-seen'))
      .toMatchTextContent('首次查看 2026年3月12日 10:00:05')
    expect(asked.seen).toEqual([FIRST])
  })

  it('stands among the others of any unit places are told in', async () => {
    const asked = await open({ seen: { [FIRST]: { mine: mine({ places }) } } })
    await expect.element(own().getByRole('img', { name: '班级第 2 名，共 12 人' })).toBeVisible()
    await expect.element(own().getByText('软件一班得分分布')).toBeVisible()
    await expect.element(own().getByRole('row', { name: /总分/ })).toMatchTextContent('1.25+0.75')
    await expect.element(own().getByRole('row', { name: /品德/ })).toMatchTextContent('0.75−0.75')
    const levels = page.getByTestId('levels')
    await expect
      .element(levels.getByRole('button', { name: /软件学院/ }))
      .toMatchTextContent('前 13.4%')
    await levels.getByRole('button', { name: /软件学院/ }).click()
    await expect.element(own().getByRole('img', { name: '学院第 40 名，共 300 人' })).toBeVisible()
    await expect.element(own().getByText('软件学院得分分布')).toBeVisible()
    expect(asked.standing[0]!.query.level).toBe(CLASS)
    await expect.poll(() => asked.standing.at(-1)!.query.level).toBe(COLLEGE)
    expect(addressNow()).toContain(`level=${COLLEGE}`)
  })

  it('says nothing of how a unit did that is too small to say it', async () => {
    await open({
      seen: { [FIRST]: { mine: mine({ places: places.slice(0, 1) }) } },
      standing: { people: 3, rows: null },
    })
    await expect.element(own().getByRole('img', { name: /班级第 2 名/ })).toBeVisible()
    // one unit is no choice
    await expect.element(page.getByTestId('levels')).not.toBeInTheDocument()
    await expect.element(own().getByText('得分率')).toBeVisible()
    await expect.element(own().getByText('平均分')).not.toBeInTheDocument()
  })

  it('finds a unit by name among many of them', async () => {
    const many = Array.from({ length: 12 }, (_, at) => ({
      level: `01920000-0000-7000-8000-0000000002${String(at).padStart(2, '0')}`,
      unit: { id: `unit-${String(at)}`, name: `单位${String(at + 1)}` },
      kind: `第${String(at + 1)}级`,
      place: at + 1,
      of: 20 * (at + 1),
    }))
    await open({ seen: { [FIRST]: { mine: mine({ places: many }) } } })
    const levels = page.getByTestId('levels')
    await expect.element(levels.getByPlaceholder('12 级单位')).toBeVisible()
    await levels.getByRole('searchbox').fill('第12级')
    await expect.poll(() => levels.getByRole('button').elements().length).toBe(1)
    await levels.getByRole('button').click()
    await expect.element(own().getByRole('img', { name: /第12级第 12 名/ })).toBeVisible()
  })
})

describe('the others', () => {
  const ranked = { mine: mine({ places }), list: list() }

  it('are listed as far as they are opened, and are the pieces of the ring', async () => {
    const asked = await open({
      seen: { [FIRST]: { ...ranked, mine: mine({ places: [{ ...places[0]!, of: 2 }] }) } },
    })
    await expect.poll(rows).toEqual(['1张三尾号 00015.002.007.00', '2李四本人0.002.002.00'])
    expect(asked.people.at(-1)!.query).toMatchObject({ level: CLASS, page: '1' })
    // whoever is under the pointer is told in the ring as well
    await page.getByRole('row', { name: /张三/ }).hover()
    await expect.element(own().getByText('第 1 名')).toBeVisible()
    await expect.element(own().getByText('张三')).toBeVisible()
  })

  it('are found by name, narrowed to a unit and put in another order', async () => {
    const asked = await open({
      seen: { [FIRST]: ranked },
      people: {
        parts: [
          { id: ONE, name: '软件一班' },
          { id: TWO, name: '软件二班' },
        ],
        partsOf: '班级',
        unitsOf: '班级',
      },
    })
    await expect.element(page.getByRole('columnheader', { name: '班级' }).first()).toBeVisible()
    await page.getByRole('searchbox', { name: '搜索公示名单' }).fill('张')
    await expect.poll(() => asked.people.at(-1)?.query['q']).toBe('张')
    await page.getByRole('combobox', { name: '班级' }).click()
    await page.getByRole('option', { name: '软件二班' }).click()
    await expect.poll(() => asked.people.at(-1)?.query['unitId']).toBe(TWO)
    await page.getByRole('combobox', { name: '排列方式' }).click()
    await page.getByRole('option', { name: '按姓名' }).click()
    await expect.poll(() => asked.people.at(-1)?.query['order']).toBe('name')
    // turning to another unit of one's own drops what the list was narrowed to
    await page.getByRole('button', { name: /软件学院/ }).click()
    await expect.poll(() => asked.people.at(-1)?.query['level']).toBe(COLLEGE)
    expect(asked.people.at(-1)?.query['unitId']).toBeUndefined()
  })

  it('go on for pages, with one’s own line over them and a way to it', async () => {
    const asked = await open({
      seen: { [FIRST]: ranked },
      people: {
        items: [person({ id: 'row-9', displayName: '赵六', self: false, place: 51 })],
        own: person(),
        ownPage: 3,
        total: 300,
      },
    })
    await expect.poll(() => rows()[0]).toContain('李四')
    await page.getByRole('button', { name: '定位到本人' }).click()
    await expect.poll(() => asked.people.at(-1)?.query['page']).toBe('3')
  })

  it('stand beside each other where there is no more to them than a total', async () => {
    await open({
      seen: {
        [FIRST]: {
          list: list({
            shows: 'total',
            columns: [],
            numbers: true,
            order: 'number',
            orders: ['number', 'name'],
          }),
        },
      },
      people: {
        items: Array.from({ length: 12 }, (_, at) =>
          person({
            id: `row-${String(at)}`,
            displayName: `人员${String(at + 1)}`,
            businessNo: `2026${String(at).padStart(4, '0')}`,
            self: at === 3,
            place: null,
            values: [],
          }),
        ),
      },
    })
    await expect.poll(() => rows().length).toBe(12)
    // read down one column and on to the next
    const lefts = page
      .getByTestId('published-person')
      .elements()
      .map((row) => Math.round(row.getBoundingClientRect().left))
    expect(new Set(lefts).size).toBeGreaterThan(1)
    // no places are told, so there is no order by them
    await page.getByRole('combobox', { name: '排列方式' }).click()
    expect(
      page
        .getByRole('option')
        .elements()
        .map((one) => one.textContent),
    ).toEqual(['按学工号', '按姓名'])
  })
})

describe('what a result is made of', () => {
  const history = {
    entry: { id: CLAIM_RACE, capabilities: { appeal: { state: 'available', reason: null } } },
    files: [],
    reviewersShown: false,
    revisions: [
      {
        id: `${CLAIM_RACE}-1`,
        revisionNo: 1,
        itemRevisionId: 'revision-1',
        payload: { name: '校运会百米', place: '东操场' },
        formConfig: {
          fields: [
            { id: 'name', key: 'name', type: 'text', label: '名称' },
            { id: 'place', key: 'place', type: 'text', label: '地点' },
          ],
        },
        note: null,
        source: 'self',
        actorId: 'li',
        subjectId: 'li',
        attachments: [],
        createdAt: '2026-03-02T00:00:00.000Z',
      },
    ],
    recognitions: [],
    events: [],
    rounds: [
      {
        id: 'round-1',
        roundNo: 1,
        origin: 'initial',
        state: 'completed',
        outcome: 'approved',
        effect: 'approved',
        revisionId: `${CLAIM_RACE}-1`,
        submittedAt: '2026-03-02T00:00:00.000Z',
        completedAt: '2026-03-05T00:00:00.000Z',
        waitingSince: null,
        expectedAt: null,
        steps: [],
        events: [
          {
            id: 'event-1',
            kind: 'approved',
            at: '2026-03-05T00:00:00.000Z',
            route: 'normal',
            stageId: null,
            stageLabel: null,
            actorName: null,
            byRound: false,
            reason: null,
            comment: '材料齐全',
            suggestedPayload: null,
          },
        ],
        supplements: [],
      },
      {
        id: 'round-2',
        roundNo: 2,
        origin: 'appeal',
        state: 'active',
        outcome: null,
        effect: null,
        revisionId: `${CLAIM_RACE}-1`,
        // it was contested after the publication was taken
        submittedAt: '2026-03-12T00:00:00.000Z',
        completedAt: null,
        waitingSince: null,
        expectedAt: null,
        steps: [],
        events: [
          {
            id: 'event-2',
            kind: 'submitted',
            at: '2026-03-12T00:00:00.000Z',
            route: 'normal',
            stageId: null,
            stageLabel: null,
            actorName: null,
            byRound: false,
            reason: null,
            comment: '名次有误',
            suggestedPayload: null,
          },
        ],
        supplements: [],
      },
    ],
  }

  it('says what is not the same as the time before, and what has changed since', async () => {
    await open({
      seen: {
        [FIRST]: {
          mine: mine({
            previous: {
              name: '预公示',
              total: '1.25',
              moves: [
                {
                  entryId: CLAIM_RACE,
                  itemId: RACE,
                  from: '1.25',
                  to: '2.00',
                  redetermined: true,
                  status: 'approved',
                  source: 'self',
                  by: 'appeal',
                },
              ],
            },
            since: [
              {
                entryId: CLAIM_RACE,
                itemId: RACE,
                itemTitle: '体育竞赛',
                was: 'approved',
                is: 'approved',
                redetermined: false,
                round: 'appeal',
              },
            ],
          }),
        },
      },
    })
    const news = page.getByTestId('news')
    // only whether anything is different is said over the statement
    await expect.element(news).toMatchTextContent('与「预公示」相比有 1 处变动，见下方标记')
    await expect.element(news).toMatchTextContent('数据截止后有 1 处变动，不计入本次公示')
    // what it is stands on the claim itself, and the group says how many there are
    const race = page.getByTestId('statement-claim').filter({ hasText: '校运会百米' })
    await expect.element(race.getByTestId('moved')).toHaveAttribute('data-how', 'changed')
    await expect.element(race).toMatchTextContent('1.25')
    await expect.element(race).toMatchTextContent('得分调整申诉后重新认定截止后已提出申诉')
    await expect.element(page.getByTestId('moved-in')).toMatchTextContent('1 处变动')
    // a claim that does not count says so instead of a figure
    await expect
      .element(page.getByTestId('statement-claim').filter({ hasText: '图书馆志愿服务' }))
      .toMatchTextContent('未通过')
  })

  it('opens a claim as it stood at that moment, and lets a conclusion be contested', async () => {
    const appealed: unknown[] = []
    await open({
      seen: { [FIRST]: { appeals: { open: true, until: '2026-03-20T16:00:00.000Z' } } },
      assessment: {
        getEntryHistory: () => Effect.succeed(history),
        appealEntry: (call: unknown) => {
          appealed.push(call)
          return Effect.succeed({ entry: {} })
        },
      },
    })
    await expect
      .element(page.getByTestId('publication-hint'))
      .toMatchTextContent(moment('3月21日 00:00'))
    await page.getByTestId('statement-claim').filter({ hasText: '校运会百米' }).click()
    const sheet = page.getByRole('dialog')
    await expect.element(sheet.getByText('东操场').last()).toBeVisible()
    await expect.element(sheet.getByText('材料齐全')).toBeVisible()
    // what came after the moment the publication is of is not in it
    await expect.element(sheet.getByText('名次有误')).not.toBeInTheDocument()
    expect(addressNow()).toContain(`claim=${CLAIM_RACE}`)
    await sheet.getByRole('button', { name: '申诉' }).click()
    const asking = page.getByRole('dialog', { name: /申诉/ })
    await asking.getByRole('textbox').fill('成绩认定有误')
    await asking
      .getByRole('button', { name: /提交|申诉/ })
      .last()
      .click()
    await expect
      .poll(() => appealed)
      .toEqual([{ params: { entryId: CLAIM_RACE }, payload: { reason: '成绩认定有误' } }])
  })

  it('goes from one claim to the next without closing', async () => {
    await open(
      { assessment: { getEntryHistory: () => Effect.succeed(history) } },
      `?claim=${CLAIM_RACE}`,
    )
    const sheet = page.getByRole('dialog')
    await expect.element(sheet.getByRole('heading', { name: /校运会百米/ })).toBeVisible()
    await userEvent.keyboard('{Tab}')
    await sheet.getByRole('button', { name: '下一条' }).click()
    await expect.element(sheet.getByRole('heading', { name: /图书馆志愿服务/ })).toBeVisible()
    expect(addressNow()).toContain(`claim=${CLAIM_SERVICE}`)
  })
})

describe('which of them is open', () => {
  it('is the one on show, with the ones before it behind its name', async () => {
    await open({
      list: [
        owned({ id: SECOND, name: '第二次公示' }),
        owned({ state: 'ended', closesAt: '2026-03-20T00:00:00.000Z', total: '1.25' }),
      ],
      seen: { [SECOND]: { name: '第二次公示' }, [FIRST]: { state: 'ended', closedBy: 'time' } },
    })
    await expect.element(page.getByRole('heading', { name: /第二次公示/ })).toBeVisible()
    await page.getByTestId('publication-choice').click()
    const before = page.getByRole('button', { name: /^第一次公示/ })
    await expect.element(before).toMatchTextContent('1.25')
    await before.click()
    await expect.element(page.getByRole('heading', { name: /第一次公示/ })).toBeVisible()
    expect(addressNow()).toContain(`publication=${FIRST}`)
  })

  it('says why one was ended before its time, and that the list went with it', async () => {
    await open({
      list: [owned({ state: 'ended', closesAt: '2026-03-12T00:00:00.000Z' })],
      seen: {
        [FIRST]: {
          state: 'ended',
          closesAt: '2026-03-12T00:00:00.000Z',
          closedBy: 'hand',
          endReason: '规则有误，将重新公示',
          listOver: true,
        },
      },
    })
    await expect
      .element(page.getByTestId('publication-ended-why'))
      .toMatchTextContent('规则有误，将重新公示')
    await expect.element(page.getByTestId('time-left')).toMatchTextContent('公示期已结束')
    await expect.element(page.getByText('公示期已结束，名单不再展示')).toBeVisible()
    // what they came to stays theirs to read
    await expect.element(own().getByRole('img', { name: /总分 2.00/ })).toBeVisible()
  })

  it('tells what is on its way while there is nothing to read', async () => {
    await open({
      list: [owned({ state: 'scheduled', opensAt: '2099-01-01T00:00:00.000Z', total: null })],
    })
    await expect
      .element(page.getByTestId('publication-none'))
      .toMatchTextContent('「第一次公示」将于 2099年1月1日 08:00 开始')
    expect(page.getByTestId('publication').elements()).toHaveLength(0)
  })

  it('says so to somebody the round did not have at that moment', async () => {
    const asked = await open({ seen: { [FIRST]: { mine: null, seenAt: null } } })
    await expect.element(page.getByTestId('publication-absent')).toBeVisible()
    expect(own().elements()).toHaveLength(0)
    // there is nothing of theirs on it to have seen
    expect(asked.seen).toEqual([])
  })
})

describe('on a phone', () => {
  it('has one key for the units, and a card for each person', async () => {
    const asked = await open({
      size: [390, 844],
      seen: { [FIRST]: { mine: mine({ places }), list: list() } },
    })
    await expect.element(page.getByTestId('levels')).toMatchTextContent('班级，软件一班共 2 级名次')
    await page.getByTestId('levels').click()
    await page.getByRole('button', { name: /软件学院/ }).click()
    await expect.poll(() => asked.standing.at(-1)?.query.level).toBe(COLLEGE)
    await expect.element(own().getByText('平均 1.25')).toBeVisible()
    const card = page.getByRole('listitem').filter({ hasText: '李四' })
    await expect.element(card).toMatchTextContent('品德 0.00文体 2.00')
    // nothing is wider than the screen it is read on
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390)
  })
})
