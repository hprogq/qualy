import { Effect } from 'effect'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { ListedFormula } from '../src/api.ts'
import FormulaListPage from '../src/client/FormulaListPage.tsx'
import FormulaTemplatesPage from '../src/client/FormulaTemplatesPage.tsx'
import { PARAMETERS, SOURCE, parametersOf, speakPlain } from './support/language.tsx'
import { formulaServer, type FormulaServer } from './support/server.tsx'
import { addressNow, apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The formulas of an author: all of them side by side, one of them to be read,
// and the ones that were put away; and the ones of others to start from.

let leave = () => {}
beforeAll(() => {
  leave = speakPlain()
})
afterAll(() => leave())
afterEach(async () => {
  await page.viewport(1280, 800)
})

const listed = (at: number, more: Partial<ListedFormula> = {}): ListedFormula => ({
  id: `01920000-0000-7000-8000-${String(at).padStart(12, '0')}`,
  name: `公式 ${String(at)}`,
  description: null,
  authorUserId: 'author',
  status: 'active',
  draftRevision: 1,
  detailsRevision: 1,
  latestVersionNo: null,
  latestReleaseName: null,
  updatedAt: '2026-10-01T00:00:00.000Z',
  parameters: PARAMETERS,
  standing: 'unpublished',
  uses: { count: 0, names: [] },
  ...more,
})
const pageOf = <T,>(items: readonly T[], more = {}) => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 50,
  ...more,
})

const open = (
  answers: Record<string, unknown>,
  { route = '', Page = FormulaListPage }: { route?: string; Page?: () => React.ReactNode } = {},
) =>
  renderScreen({
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            pages: [
              { id: 'assessment-formula/list', path: '/formulas', layout: 'admin' },
              { id: 'assessment-formula/editor', path: '/formulas/:functionId', layout: 'admin' },
            ],
          }),
      },
      assessmentFormula: answers,
    }),
    route: `/formulas${route}`,
    routes: [
      {
        path: '/formulas',
        element: (
          <div style={{ display: 'flex', flexDirection: 'column', height: '100dvh' }}>
            <Page />
          </div>
        ),
      },
      { path: '/formulas/:functionId', element: <div data-testid="editor-page" /> },
    ],
  })

const rows = () => page.getByTestId('formula-row')
const contents = () =>
  [...document.querySelectorAll('[data-slot="folio-contents"] [data-line-key]')].map(
    (one) => one.closest('[data-line]')!.textContent,
  )

describe('all of one’s formulas', () => {
  it('say what each is for, how it stands and where it is at work', async () => {
    await open({
      listFormulaFunctions: ({ query }: { query: { status?: string } }) =>
        Effect.succeed(
          pageOf(
            query.status === 'archived'
              ? [listed(9, { name: '旧规则', status: 'archived' })]
              : [
                  listed(1, {
                    name: '竞赛计分',
                    description: '按级别取分',
                    standing: 'ahead',
                    latestReleaseName: '秋季规则',
                    uses: { count: 2, names: ['学科竞赛', '科技竞赛'] },
                  }),
                  listed(2, { name: '全勤奖励', parameters: parametersOf({}) }),
                ],
          ),
        ),
    })
    await expect.element(rows().first()).toBeVisible()
    const [one, other] = rows()
      .elements()
      .map((row) => [...row.querySelectorAll('td')].map((cell) => cell.textContent))
    expect(one).toEqual([
      '竞赛计分待发布按级别取分',
      '2次数、奖项',
      '学科竞赛、科技竞赛',
      '秋季规则',
      expect.any(String),
    ])
    expect(other!.slice(0, 2)).toEqual(['全勤奖励草稿', '0无需参数'])
    // the contents have them too, with the ones put away folded at their foot
    await expect.poll(contents).toEqual(['全部公式2', '竞赛计分2', '全勤奖励草稿'])
    await page.getByRole('button', { name: /已归档/ }).click()
    await expect.poll(() => contents().join()).toContain('旧规则')
  })

  it('are looked for by what is typed, once it is a word', async () => {
    const list = vi.fn(({ query }: { query: Record<string, string> }) =>
      Effect.succeed(
        query['search'] === undefined
          ? pageOf([listed(1)])
          : pageOf([listed(Number(query['page']))], { total: 151, page: Number(query['page']) }),
      ),
    )
    await open({ listFormulaFunctions: list }, { route: '?search=旧&page=2' })
    await expect.element(rows()).toMatchTextContent('公式 2')
    const search = page.getByRole('searchbox')
    const input = search.element() as HTMLInputElement
    const asked = () => list.mock.calls.map(([{ query }]) => query['search']).filter(Boolean)
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    await search.fill('zhong')
    await new Promise((resolve) => setTimeout(resolve, 350))
    expect(new Set(asked())).toEqual(new Set(['旧']))
    await search.fill('中')
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '中' }))
    // from its first page on, and the keyboard stays where it was
    await expect
      .poll(() => list.mock.lastCall?.[0].query)
      .toMatchObject({ search: '中', page: '1' })
    expect(document.activeElement).toBe(input)
    await expect.poll(addressNow).toBe(`/formulas?search=${encodeURIComponent('中')}`)
  })

  it('come a page at a time only where they are looked for', async () => {
    const list = vi.fn(({ query }: { query: Record<string, string> }) => {
      const at = Number(query['page'])
      return Effect.succeed(pageOf([listed(at)], { total: 151, page: at }))
    })
    await open({ listFormulaFunctions: list }, { route: '?search=规则' })
    const next = page.getByRole('button', { name: '下一页' })
    await next.click()
    await expect.element(rows()).toMatchTextContent('公式 2')
    expect(addressNow()).toContain('page=2')
    await expect.element(page.getByText('第 51 至 51 个，共 151 个')).toBeVisible()
  })

  it('are begun with one, where there is none', async () => {
    const create = vi.fn(() => Effect.succeed({ function: listed(5) }))
    await open({
      listFormulaFunctions: pageOf([]),
      createFormulaFunction: create,
    })
    await expect.element(page.getByTestId('formula-list-empty')).toMatchTextContent('暂无公式')
    await page.getByTestId('formula-new').first().click()
    const dialog = page.getByRole('dialog')
    await expect.element(page.getByTestId('formula-create')).toBeDisabled()
    await dialog.getByRole('textbox').first().fill(' 新规则 ')
    await page.getByTestId('formula-create').click()
    await expect.element(page.getByTestId('editor-page')).toBeInTheDocument()
    expect(create).toHaveBeenCalledWith({ payload: { name: '新规则', language: 'plain' } })
  })

  it('that cannot be read are not said to be none', async () => {
    await open({
      listFormulaFunctions: () => Effect.fail(apiError('SERVICE_UNAVAILABLE')),
    })
    await expect
      .poll(() => document.querySelector('[data-slot="resource-state"]'), { timeout: 12_000 })
      .not.toBeNull()
    await expect.element(page.getByTestId('formula-list-empty')).not.toBeInTheDocument()
  }, 20_000)
})

describe('one formula among them', () => {
  const opened = async (server: FormulaServer, route = `?formula=${server.id}`) => {
    await open(server.client, { route })
    await expect.element(page.getByTestId('formula-source')).toMatchTextContent('give count')
  }

  it('is read beside them, and written on in a page of its own', async () => {
    const server = formulaServer({ description: '按级别取分' })
    server.published({ releaseName: '春季规则' })
    await opened(server)
    await expect.element(page.getByRole('heading', { name: /获奖计分/ })).toBeVisible()
    await expect.element(page.getByTestId('formula-parameters')).toMatchTextContent('奖项level')
    await page.getByTestId('formula-tab-versions').click()
    await expect.element(page.getByTestId('formula-versions')).toMatchTextContent('春季规则')
    // whether it comes to what it should is worked out for whoever stays with it
    await expect.element(page.getByTestId('formula-verdict')).toMatchTextContent('2 条示例全部通过')
    await page.getByTestId('formula-edit').click()
    await expect.element(page.getByTestId('editor-page')).toBeInTheDocument()
    expect(addressNow()).toBe(`/formulas/${server.id}`)
  })

  it('is put away, and taken back', async () => {
    const server = formulaServer()
    server.published()
    await opened(server)
    await page.getByTestId('formula-more').click()
    await page.getByRole('menuitem', { name: '归档公式' }).click()
    await page.getByTestId('confirm-accept').click()
    await expect.poll(() => server.now.status).toBe('archived')
    await expect.element(page.getByTestId('formula-edit')).toMatchTextContent('查看公式')
    await page.getByTestId('formula-more').click()
    await page.getByRole('menuitem', { name: '恢复公式' }).click()
    await expect.poll(() => server.now.status).toBe('active')
  })

  it('is taken away for good while nobody has published it', async () => {
    const server = formulaServer()
    await opened(server)
    await page.getByTestId('formula-more').click()
    await page.getByRole('menuitem', { name: '删除公式' }).click()
    await page.getByTestId('confirm-accept').click()
    await expect.poll(() => server.wrote.map(({ to }) => to)).toEqual(['deleteFormulaFunction'])
    // and the others are what is open then
    await expect.poll(addressNow).toBe('/formulas')
  })
})

it('is one list on a phone, each a press away from its page', async () => {
  await page.viewport(390, 844)
  const server = formulaServer()
  await open(server.client)
  await expect.element(rows()).toMatchTextContent('获奖计分')
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390)
  await rows().getByRole('link').click()
  await expect.element(page.getByTestId('editor-page')).toBeInTheDocument()
  expect(addressNow()).toBe(`/formulas/${server.id}`)
})

describe('the formulas of others', () => {
  const template = (at: number) => ({
    versionId: `version-${String(at)}`,
    functionId: `formula-${String(at)}`,
    functionName: `模板 ${String(at)}`,
    description: null,
    versionNo: 1,
    releaseName: '初版',
    publishedAt: '2026-10-01T00:00:00.000Z',
    authorUserId: 'author',
    authorName: '林知远',
    parameters: PARAMETERS,
    source: SOURCE,
    sourceStatus: 'active',
  })

  it('come a page at a time, and from the first one once they are looked for', async () => {
    const list = vi.fn(({ query }: { query: Record<string, string> }) => {
      const at = Number(query['page'])
      return Effect.succeed(
        pageOf([template(at)], { total: query['search'] === undefined ? 151 : 1, page: at }),
      )
    })
    await open({ listFormulaTemplates: list }, { route: '?page=2', Page: FormulaTemplatesPage })
    const pager = page.getByTestId('formula-pager')
    await expect.element(pager).toHaveAttribute('data-page', '2')
    await pager.getByRole('button', { name: '4', exact: true }).click()
    await expect.element(pager).toHaveAttribute('data-page', '4')
    await page.getByRole('searchbox').fill('竞赛')
    await expect.poll(() => list.mock.lastCall?.[0].query).toEqual({ page: '1', search: '竞赛' })
    expect(addressNow()).not.toContain('page=')
    await userEvent.keyboard('{Escape}')
  })

  it('keep every key within the narrowest window', async () => {
    await page.viewport(320, 740)
    await open(
      { listFormulaTemplates: pageOf([template(4)], { page: 4, total: 151 }) },
      { route: '?page=999', Page: FormulaTemplatesPage },
    )
    const pager = page.getByTestId('formula-pager')
    await expect.element(pager).toHaveAttribute('data-page', '4')
    for (const button of pager.getByRole('button').elements()) {
      const bounds = button.getBoundingClientRect()
      expect(bounds.left).toBeGreaterThanOrEqual(0)
      expect(bounds.right).toBeLessThanOrEqual(320)
    }
  })
})
