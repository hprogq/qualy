import { Effect } from 'effect'
import { afterEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import PublicationsPage from '../src/client/PublicationsPage.tsx'
import type { PublicationDetail } from '../src/client/api.ts'
import {
  account,
  accountRow,
  addressNow,
  apiError,
  audience,
  BATCH_ID,
  COLLEGE,
  detail,
  FIRST,
  LI,
  pageOf,
  RACE,
  renderPage,
  SHOWING,
  shown,
  stages,
  summary,
} from './support/screen.tsx'

// Making a publication, deciding about it and letting it be seen.

afterEach(() => page.viewport(414, 896))

const open = async (
  had: {
    publication?: Partial<PublicationDetail>
    list?: readonly unknown[]
    sent?: { what: string; payload?: any }[]
    endpoints?: Record<string, unknown>
  } = {},
  query = '',
) => {
  await page.viewport(1280, 1100)
  const sent = had.sent ?? []
  const now = detail(had.publication)
  const answers =
    (what: string, become: Partial<PublicationDetail> = {}) =>
    ({ payload }: { payload?: unknown } = {}) => {
      sent.push({ what, payload })
      return Effect.succeed({ publication: { ...now, ...become } })
    }
  return renderPage(
    <PublicationsPage />,
    `/assessment/batches/${BATCH_ID}/publications${query}`,
    {
      listPublications: () =>
        Effect.succeed({
          ...pageOf(had.list ?? [summary(had.publication)], { pageSize: 20 }),
          from: '2026-03-01T00:00:00.000Z',
          timezone: 'Asia/Shanghai',
          stages,
          canMake: true,
        }),
      getPublication: () => Effect.succeed({ publication: now, stages }),
      makePublication: answers('make'),
      remakePublication: answers('remake'),
      changePublication: answers('change'),
      confirmPublication: answers('confirm', { state: 'open' }),
      endPublication: answers('end', { state: 'ended' }),
      deletePublication: () => {
        sent.push({ what: 'delete' })
        return Effect.succeed({ ok: true })
      },
      checkPublication: () => {
        sent.push({ what: 'check' })
        return Effect.succeed({ intact: true, frame: true, differences: 0, people: [] })
      },
      listPublicationDifferences: () =>
        Effect.succeed({ ...pageOf([]), at: '2026-03-20T00:00:00.000Z', frame: true }),
      listPublicationAccounts: () => Effect.succeed({ ...pageOf([accountRow()]), units: [] }),
      getPublicationAccount: () => Effect.succeed(account),
      getMyPublication: ({ query: { as } }: { query: { as?: string } }) => {
        sent.push({ what: 'preview', payload: as })
        return Effect.succeed(shown({ state: 'draft' }))
      },
      listPublicationEvents: () => Effect.succeed({ items: [], nextCursor: null }),
      ...had.endpoints,
    },
    { personal: false, manage: true },
  )
}
const at = (tab = '') => `?publication=${FIRST}${tab === '' ? '' : `&tab=${tab}`}`

describe('the publications of a round', () => {
  it('are a list, and one of them is a level down', async () => {
    await open()
    const row = page.getByTestId('publication-row')
    await expect.element(row).toHaveAttribute('data-state', 'draft')
    await row.click()
    await expect.element(page.getByTestId('publication-facts')).toBeVisible()
    expect(addressNow()).toContain(`publication=${FIRST}`)
    // back to the list, and not to wherever the reader was before
    await page.getByRole('button', { name: '返回公示管理' }).click()
    await expect.element(row).toBeVisible()
  })

  it('are made of the round as it is now, or as it was when a stage ended', async () => {
    const sent: { what: string; payload?: any }[] = []
    await open({ sent, list: [] })
    await page.getByTestId('publication-new').click()
    const name = page.getByRole('textbox', { name: '公示名称' })
    await expect.element(name).toHaveValue('第一次公示')
    await page.getByTestId('publication-make').click()
    await expect
      .poll(() => sent.at(-1))
      .toEqual({
        what: 'make',
        payload: { name: '第一次公示', asOf: null },
      })
    await page.getByRole('button', { name: '返回公示管理' }).click()

    await page.getByTestId('publication-new').click()
    await page.getByRole('radio', { name: /^指定时间/ }).click()
    // no moment yet, and nothing to make
    await expect.element(page.getByTestId('publication-make')).toBeDisabled()
    // exactly the moment the stage ended, without typing it
    await page.getByRole('button', { name: '「填报」结束时' }).click()
    await page.getByTestId('publication-make').click()
    await expect.poll(() => sent.at(-1)?.payload.asOf).toBe('2026-03-10T16:00:00.000Z')
  })

  it('are not made while somebody cannot be scored, and say who', async () => {
    await open({
      list: [],
      endpoints: {
        makePublication: () =>
          Effect.fail(
            apiError('ASSESSMENT_PUBLICATION_UNSCORED', {
              total: 1,
              people: [{ displayName: '王五', businessNo: '20260004', items: ['体育竞赛'] }],
            }),
          ),
      },
    })
    await page.getByTestId('publication-new').click()
    await page.getByTestId('publication-make').click()
    const refused = page.getByTestId('publication-unscored')
    await expect.element(refused).toMatchTextContent('王五')
    await expect.element(refused).toMatchTextContent('体育竞赛')
  })
})

describe('one publication', () => {
  it('says what is worth a thought, and is confirmed as it was looked at', async () => {
    const sent: { what: string; payload?: any }[] = []
    await open(
      {
        sent,
        publication: { revision: 4, contentHash: 'hash-4', appeals: false },
        endpoints: {
          listPublicationDifferences: () =>
            Effect.succeed({
              ...pageOf([], { total: 7 }),
              at: '2026-03-20T00:00:00.000Z',
              frame: false,
            }),
        },
      },
      at(),
    )
    const notes = page.getByTestId('publication-note')
    // undecided claims, results that moved on, rules that are not these any
    // more, a moment long past, no appeals: none of it stands in the way
    await expect.poll(() => notes.elements().length).toBe(5)
    expect(notes.elements().map((one) => one.getAttribute('data-tone'))).toEqual([
      'warn',
      'warn',
      'warn',
      'info',
      'info',
    ])
    await page.getByTestId('publication-ask-confirm').click()
    await page.getByTestId('publication-confirm').click()
    await expect
      .poll(() => sent.at(-1))
      .toEqual({
        what: 'confirm',
        payload: { contentHash: 'hash-4', revision: 4 },
      })
  })

  it('is told to look again when it was changed meanwhile', async () => {
    await open(
      {
        endpoints: {
          confirmPublication: () => Effect.fail(apiError('ASSESSMENT_PUBLICATION_CHANGED', {})),
        },
      },
      at(),
    )
    await page.getByTestId('publication-ask-confirm').click()
    await page.getByTestId('publication-confirm').click()
    await expect.element(page.getByText('内容已被他人更新，请核对后重试')).toBeVisible()
  })

  it('sends only the decisions that were changed', async () => {
    const sent: { what: string; payload?: any }[] = []
    await open({ sent, publication: { revision: 2 } }, at('settings'))
    const save = page.getByTestId('publication-save')
    await expect.element(save).toBeDisabled()
    await page.getByRole('radio', { name: '公开总分和项目得分' }).click()
    // what the office recorded starts off unticked
    await expect.element(page.getByRole('checkbox', { name: /违纪扣分/ })).not.toBeChecked()
    await page.getByRole('checkbox', { name: /志愿服务/ }).click()
    await page.getByRole('combobox', { name: '可见范围' }).click()
    await page.getByRole('option', { name: '同一学院的参评人' }).click()
    await page.getByRole('radio', { name: /^跟随批次阶段/ }).click()
    await page.getByTestId('publication-stage').click()
    await page.getByRole('option', { name: '结果公示' }).click()
    await save.click()
    await expect
      .poll(() => sent.at(-1))
      .toEqual({
        what: 'change',
        payload: {
          revision: 2,
          timing: { kind: 'stage', stageId: SHOWING },
          audience: { ...audience, others: 'items', items: [RACE], within: COLLEGE },
        },
      })
  })

  it('keeps the time it opened at once it is open, and is ended with a reason', async () => {
    const sent: { what: string; payload?: any }[] = []
    await open(
      {
        sent,
        publication: {
          state: 'open',
          opensAt: '2026-03-11T00:00:00.000Z',
          timing: { kind: 'times', opensAt: '2026-03-11T00:00:00.000Z', closesAt: null },
        },
      },
      at('settings'),
    )
    // it cannot begin to follow a stage any more
    await expect.element(page.getByRole('radio', { name: /^跟随批次阶段/ })).toBeDisabled()
    await page.getByTestId('publication-more').click()
    // neither made again nor taken back
    expect(page.getByRole('menuitem', { name: '重新生成' }).elements()).toHaveLength(0)
    expect(page.getByRole('menuitem', { name: '撤回确认' }).elements()).toHaveLength(0)
    await page.getByRole('menuitem', { name: '提前结束' }).click()
    const end = page.getByTestId('publication-end')
    await expect.element(end).toBeDisabled()
    await page.getByRole('textbox', { name: '结束原因' }).fill('规则有误')
    await end.click()
    await expect.poll(() => sent.at(-1)).toEqual({ what: 'end', payload: { reason: '规则有误' } })
  })

  it('opens somebody’s account, and the page as they have it', async () => {
    const sent: { what: string; payload?: any }[] = []
    await open({ sent }, at('people'))
    await page.getByRole('button', { name: '李四' }).click()
    const sheet = page.getByTestId('publication-account')
    await expect.element(sheet.getByTestId('result-total')).toHaveAttribute('data-total', '2.00')
    await sheet.getByRole('button', { name: '以此人身份预览' }).click()
    await expect.element(page.getByTestId('publication-preview')).toMatchTextContent('李四')
    expect(sent).toContainEqual({ what: 'preview', payload: LI })
    expect(addressNow()).toContain(`preview=${LI}`)
  })

  it('leads from a line of an account back to the claim behind it', async () => {
    await open({}, `${at('people')}&person=${LI}`)
    const sheet = page.getByTestId('publication-account')
    await sheet.getByRole('button', { name: /校运会百米/ }).click()
    await expect
      .poll(() => addressNow())
      .toContain(`/results?participant=${LI}&view=entries&entry=claim-race`)
  })

  it('is checked against the record of the round on request', async () => {
    const sent: { what: string; payload?: any }[] = []
    await open({ sent, publication: { state: 'ended', closedBy: 'time' } }, at())
    await page.getByTestId('publication-more').click()
    await page.getByRole('menuitem', { name: '核对数据' }).click()
    await expect.element(page.getByText('公示数据与批次记录一致')).toBeVisible()
    expect(sent.map(({ what }) => what)).toContain('check')
  })
})
