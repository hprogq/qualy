import { Effect } from 'effect'
import { afterEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import PublicationPage from '../src/client/PublicationPage.tsx'
import {
  addressNow,
  BATCH_ID,
  FIRST,
  pageOf,
  person,
  renderPage,
  SECOND,
  shown,
  SPORTS,
  CONDUCT,
} from './support/screen.tsx'

// What was published, as one of the people in it reads it.

afterEach(() => page.viewport(414, 896))

const listed = (over: Record<string, unknown> = {}) => ({
  id: FIRST,
  name: '第一次公示',
  state: 'open',
  opensAt: '2026-03-11T00:00:00.000Z',
  closesAt: null,
  ...over,
})

const open = async (
  had: {
    list?: readonly unknown[]
    shown?: Record<string, Parameters<typeof shown>[0]>
    people?: readonly unknown[]
    asked?: unknown[]
  } = {},
  query = '',
) => {
  await page.viewport(1280, 900)
  return renderPage(<PublicationPage />, `/assessment/batches/${BATCH_ID}/published${query}`, {
    listMyPublications: () =>
      Effect.succeed({ timezone: 'Asia/Shanghai', publications: had.list ?? [listed()] }),
    getMyPublication: ({ params }: { params: { publicationId: string } }) =>
      Effect.succeed(shown({ id: params.publicationId, ...had.shown?.[params.publicationId] })),
    listPublicationPeople: (call: unknown) => {
      had.asked?.push(call)
      return Effect.succeed({
        ...pageOf(had.people ?? [person()]),
        columns: [
          { id: CONDUCT, name: '品德' },
          { id: SPORTS, name: '文体' },
        ],
        ranked: true,
        rankedWithin: null,
        within: null,
      })
    },
  })
}

describe('a publication, read by somebody in it', () => {
  it('shows their own result line by line, as of the moment it says', async () => {
    await open()
    await expect.element(page.getByTestId('publication')).toHaveAttribute('data-state', 'open')
    // to the second, on the round's own clock: midnight there, four in the
    // afternoon the day before in the moment as it is stored
    await expect.element(page.getByText('2026年3月11日 00:00:00')).toBeVisible()
    await expect.element(page.getByTestId('result-total')).toHaveAttribute('data-total', '2.00')
    await expect
      .element(page.getByTestId('result-moving'))
      .toHaveAttribute('data-closed', 'published')
    // the claims in the words they were filed with
    await expect.element(page.getByRole('button', { name: /校运会百米/ })).toBeVisible()
    // nobody else's results, and no way to them
    expect(page.getByRole('tab').elements()).toHaveLength(0)
    expect(page.getByTestId('publication-place').elements()).toHaveLength(0)
  })

  it('lists the others as far as they were opened, and finds one of them', async () => {
    const asked: { query: Record<string, string> }[] = []
    await open({
      asked,
      shown: {
        [FIRST]: {
          others: { shown: 'groups', within: null },
          mine: { ...shown().mine!, rank: { place: 2, of: 3 } },
        },
      },
      people: [
        person({
          id: 'row-0',
          displayName: '张三',
          tag: '0001',
          self: false,
          total: '7.00',
          rank: { place: 1, of: 3 },
          values: ['5.00', null],
        }),
        person(),
      ],
    })
    await expect.element(page.getByTestId('publication-place')).toHaveAttribute('data-place', '2')
    await page.getByRole('tab', { name: '全部结果' }).click()
    const rows = page.getByTestId('publication-result')
    await expect.element(rows.first()).toBeVisible()
    expect(rows.elements().map((row) => row.getAttribute('data-self'))).toEqual([null, ''])
    // the parts that are shown, and a part nothing came of
    await expect.element(rows.first()).toMatchTextContent('5.00—')
    // two people of one name are told apart by the end of their number
    await expect.element(rows.first()).toMatchTextContent('0001')
    await page.getByRole('searchbox').fill('张')
    await expect.poll(() => asked.at(-1)?.query['q']).toBe('张')
    // and those around the reader are a choice away
    await page.getByTestId('publication-people-unit').click()
    await page.getByRole('option', { name: '软件学院' }).click()
    await expect.poll(() => asked.at(-1)?.query['unitId']).toBe('college-id')
  })

  it('opens on the reader’s own unit where places are counted within one', async () => {
    const asked: { query: Record<string, string> }[] = []
    const mine = shown().mine!
    await open({
      asked,
      shown: {
        [FIRST]: {
          others: { shown: 'total', within: null },
          mine: {
            ...mine,
            rank: { place: 1, of: 30 },
            rankWithin: { id: mine.units[0]!.id, name: mine.units[0]!.name },
          },
        },
      },
    })
    await expect.element(page.getByTestId('publication-place')).toMatchTextContent('软件一班')
    await page.getByRole('tab', { name: '全部结果' }).click()
    await expect.poll(() => asked.at(-1)?.query['unitId']).toBe(mine.units[0]!.id)
  })

  it('opens on the one on show, and keeps the ones before it a choice away', async () => {
    await open({
      list: [
        listed({ id: SECOND, name: '第二次公示' }),
        listed({ state: 'ended', closesAt: '2026-03-20T00:00:00.000Z' }),
      ],
      shown: {
        [SECOND]: { name: '第二次公示' },
        [FIRST]: { state: 'ended', closedBy: 'next' },
      },
    })
    await expect.element(page.getByRole('heading', { name: '第二次公示' })).toBeVisible()
    await page.getByTestId('publication-choice').click()
    await page.getByRole('option', { name: /^第一次公示/ }).click()
    await expect.element(page.getByRole('heading', { name: '第一次公示' })).toBeVisible()
    await expect.element(page.getByTestId('publication-replaced')).toBeVisible()
    expect(addressNow()).toContain(`publication=${FIRST}`)
  })

  it('says what they came to the time before, and how far that moved', async () => {
    await open({
      shown: {
        [SECOND]: {
          name: '第二次公示',
          mine: { ...shown().mine!, previous: { name: '第一次公示', total: '1.25' } },
        },
      },
      list: [listed({ id: SECOND, name: '第二次公示' })],
    })
    const previous = page.getByTestId('publication-previous')
    await expect.element(previous).toMatchTextContent('1.25')
    await expect.element(previous).toMatchTextContent('+0.75')
  })

  it('says why one was ended before its time, and closes the others’ results', async () => {
    await open({
      list: [listed({ state: 'ended', closesAt: '2026-03-12T00:00:00.000Z' })],
      shown: { [FIRST]: { state: 'ended', closedBy: 'hand', endReason: '规则有误，将重新公示' } },
    })
    await expect
      .element(page.getByTestId('publication-ended-why'))
      .toMatchTextContent('规则有误，将重新公示')
    await expect.element(page.getByTestId('result-total')).toHaveAttribute('data-total', '2.00')
    expect(page.getByRole('tab').elements()).toHaveLength(0)
  })

  it('tells what is on its way, and says so while there is nothing to read', async () => {
    await open({
      list: [listed({ state: 'scheduled', opensAt: '2099-01-01T00:00:00.000Z' })],
    })
    await expect.element(page.getByTestId('publication-coming')).toMatchTextContent('第一次公示')
    await expect.element(page.getByRole('heading', { name: '公示', exact: true })).toBeVisible()
    expect(page.getByTestId('publication').elements()).toHaveLength(0)
  })

  it('says so to somebody the round did not have at that moment', async () => {
    await open({ shown: { [FIRST]: { mine: null, others: { shown: 'total', within: null } } } })
    await expect.element(page.getByText('您不在本次公示名单中')).toBeVisible()
    expect(page.getByTestId('result-total').elements()).toHaveLength(0)
    expect(page.getByRole('tab').elements()).toHaveLength(0)
  })

  it('leads from a line to the claim, where an appeal is made', async () => {
    await open({
      shown: {
        [FIRST]: {
          appeals: true,
          mine: {
            ...shown().mine!,
            since: [
              {
                entryId: 'claim-race',
                itemTitle: '体育竞赛',
                was: 'approved',
                is: 'in_review',
                redetermined: false,
              },
            ],
          },
        },
      },
    })
    await expect.element(page.getByTestId('publication-appeals')).toBeVisible()
    // what has changed since is said, and is not in the figures
    await expect.element(page.getByTestId('publication-since')).toBeVisible()
    await page.getByRole('button', { name: /校运会百米/ }).click()
    await expect.poll(() => addressNow()).toContain('/my-entries?detail=claim-race')
  })
})
