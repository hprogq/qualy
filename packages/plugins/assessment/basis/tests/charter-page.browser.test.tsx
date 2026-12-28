import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import CharterPage from '../src/client/CharterPage.tsx'
import {
  BEFORE,
  CHARTER,
  charterServer,
  clause,
  doubt,
  edition,
  section,
} from './support/charter.tsx'
import { apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// One charter as whoever keeps it reads it and puts it right.

type Server = ReturnType<typeof charterServer>

const open = (server: Server, { search = '', more = {} } = {}) =>
  renderScreen({
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            pages: [
              { id: 'assessment-basis/charters', path: '/library/charters', layout: 'admin' },
              {
                id: 'assessment-basis/charter',
                path: '/library/charters/:charterId',
                layout: 'admin',
              },
            ],
          }),
      },
      assessmentBasis: { ...server.answers, ...more },
    }),
    route: `/library/charters/${CHARTER}${search}`,
    routes: [
      {
        path: '/library/charters/:charterId',
        element: (
          <div style={{ display: 'flex', flexDirection: 'column', height: '100dvh' }}>
            <CharterPage />
          </div>
        ),
      },
      { path: '/library/charters', element: <div data-testid="library" /> },
    ],
  })

const clauses = () => page.getByTestId('clause')
const words = (one: Element) => one.textContent
const rail = () => page.getByTestId('charter-rail')
const publish = () => page.getByTestId('charter-publish-open')

describe('the clauses of a charter', () => {
  it('are called by their numbers, and a passage nobody numbered by which it is', async () => {
    await open(
      charterServer({
        content: {
          clauses: [
            clause(1, { label: '', depth: 0, body: '开头的说明。' }),
            section(2, '第一章', '总则'),
            clause(3, { label: '第一条', topic: '目的' }),
            clause(4, { label: '', body: '中间的说明。' }),
            clause(5, { label: '', origin: 'drafted', body: '收入的要点。' }),
          ],
        },
      }),
    )
    await expect.element(clauses().first()).toBeVisible()
    expect(
      clauses()
        .elements()
        .map((one) => one.querySelector('button')?.textContent),
    ).toEqual(['第 1 段', '第一条', '第 2 段', '要点 1'])
    // the chapters stand in the rail with how much each holds
    await expect.element(rail().getByRole('button', { name: /第一章/ })).toBeVisible()
    await expect.element(page.getByRole('heading', { name: /第一章\s+总则/ })).toBeVisible()
  })

  it('show where they stand on the paper, and are found by what they say', async () => {
    await open(charterServer())
    await clauses().nth(1).click()
    await expect.poll(() => document.querySelectorAll('[data-mark="here"]').length).toBe(1)
    await expect.element(clauses().nth(1)).toHaveAttribute('data-chosen')
    await page.getByRole('searchbox').fill('第 1 条')
    await expect.poll(() => clauses().elements().map(words)).toHaveLength(1)
    expect(document.querySelector('mark')?.textContent).toBe('第 1 条')
  })

  it('are written on in their places, with whatever was refused said', async () => {
    const server = charterServer()
    await open(server)
    await clauses().first().click()
    await page.getByTestId('clause-edit').click()
    const editor = page.getByTestId('clause-editor')
    await editor.getByRole('textbox').nth(2).fill('改过的内容。')
    server.instead.set('changeCharterClause', Effect.fail(apiError('ASSESSMENT_CHARTER_CHANGED')))
    await editor.getByRole('button').last().click()
    // somebody else was faster: what was typed is still there
    await expect.element(editor.getByRole('textbox').nth(2)).toHaveValue('改过的内容。')
    await editor.getByRole('button').last().click()
    await expect.element(editor).not.toBeInTheDocument()
    await expect.poll(() => words(clauses().first().element())).toContain('改过的内容。')
    expect(server.sent.filter(({ to }) => to === 'changeCharterClause')).toEqual(
      [0, 1].map(() => ({
        to: 'changeCharterClause',
        payload: {
          revision: 3,
          act: {
            kind: 'write',
            clauseId: clause(1).id,
            as: 'clause',
            label: '第1条',
            topic: '',
            body: '改过的内容。',
          },
        },
      })),
    )
  })
})

describe('a charter read from pictures', () => {
  const scanned = () =>
    charterServer({
      content: {
        clauses: [clause(1, { body: '不少于 13 小时' }), clause(2, { body: '不少于 20 小时' })],
        doubts: [doubt(1, ['13', '18']), doubt(2, ['20', '26'])],
        pages: [
          { number: 1, width: 595, height: 842, read: true, unclear: false, confirmed: false },
        ],
      },
    })

  it('is put right a place at a time, and goes out only once every page was seen', async () => {
    const server = scanned()
    await open(server)
    const at = page.getByTestId('doubt')
    await expect.element(at).toBeVisible()
    await expect.element(publish()).toBeDisabled()
    // a key for each reading, and the next place comes by itself
    await userEvent.keyboard('2')
    await expect.poll(() => words(at.element())).toContain('20')
    expect(server.content.doubts.map(({ settled }) => settled)).toEqual(['18', null])
    await at.getByRole('textbox').fill('28')
    // a key pressed while words are written is part of the words
    expect(server.content.doubts[1]!.settled).toBeNull()
    await userEvent.keyboard('{Enter}')
    await expect.poll(() => server.content.doubts[1]!.settled).toBe('28')
    await expect.element(publish()).toBeDisabled()
    await page.getByTestId('page-confirm').click()
    await expect.element(publish()).toBeEnabled()
  })
})

describe('what is in none of the clauses', () => {
  it('is said once for every page it is printed on, and is taken in one by one', async () => {
    const server = charterServer({
      content: {
        dropped: [
          { lines: ['1-9'], text: '第 1 页', why: 'furniture' },
          { lines: ['2-9'], text: '第 2 页', why: 'furniture' },
          { lines: ['1-1'], text: '记录办法', why: 'title' },
        ],
      },
    })
    await open(server, { search: '?view=left' })
    const lines = page.getByRole('region', { name: '未收入的内容' }).getByRole('listitem')
    await expect.poll(() => lines.elements().length).toBe(2)
    await lines.nth(1).getByRole('button').click()
    await expect.poll(() => lines.elements().length).toBe(1)
    expect(server.sent.at(-1)).toEqual({
      to: 'changeCharterClause',
      payload: { revision: 3, act: { kind: 'take', dropped: 2 } },
    })
  })
})

describe('the points a model made of long passages', () => {
  const passage = (at: number) => clause(at, { label: '', depth: 0 })
  const drafted = () =>
    charterServer({
      charter: { assisted: true },
      content: {
        edition: edition({ tidying: 'drafted', paged: false }),
        clauses: [passage(1), passage(2)],
        drafts: {
          points: [
            {
              text: '每次记录 2 小时。',
              from: [{ clauseId: passage(1).id, words: '第 1 条' }],
              odd: false,
            },
            {
              text: '全年不超过 90 小时。',
              from: [{ clauseId: passage(2).id, words: '第 2 条' }],
              odd: true,
            },
          ],
          disputes: [
            {
              about: '一天算几小时',
              sides: [
                { clauseId: passage(1).id, words: '一天算 6 小时' },
                { clauseId: passage(2).id, words: '一天算 8 小时' },
              ],
            },
          ],
          open: [{ about: '周末怎么算', from: { clauseId: passage(2).id, words: '周末再议' } }],
        },
      },
    })

  it('are taken as somebody decides about each of them', async () => {
    const server = drafted()
    await open(server)
    const take = page.getByTestId('drafts-take')
    await expect.element(take).toBeEnabled()
    // one whose number is not in the file is not chosen by itself
    const ticks = page.getByRole('checkbox')
    await expect.element(ticks.nth(0)).toBeChecked()
    await expect.element(ticks.nth(1)).not.toBeChecked()
    // of two that contradict each other neither is
    await expect.element(ticks.nth(2)).not.toBeChecked()
    await page.getByRole('radio', { name: /8 小时/ }).click()
    await expect.element(ticks.nth(2)).toBeChecked()
    // and what was left open stays out until somebody writes down what came of it
    const settle = page.getByRole('radiogroup', { name: '周末怎么算' }).getByRole('radio').nth(1)
    await settle.click()
    await expect.element(ticks.nth(3)).not.toBeChecked()
    await userEvent.keyboard('周末按平日计算')
    await expect.element(ticks.nth(3)).toBeChecked()
    await take.click()
    await expect
      .poll(() => server.sent.at(-1))
      .toEqual({
        to: 'takeCharterDrafts',
        payload: {
          revision: 3,
          points: [{ at: 0, text: '每次记录 2 小时。' }],
          disputes: [{ at: 0, text: '一天算 8 小时' }],
          open: [{ at: 0, text: '周末按平日计算' }],
        },
      })
    await expect.element(take).not.toBeInTheDocument()
  })
})

describe('the versions of a charter', () => {
  it('say what each says otherwise than the one before it', async () => {
    const [draft, current] = [
      edition({ number: 2 }),
      edition({ id: BEFORE, state: 'published', publishedAt: '2026-01-05T02:00:00.000Z' }),
    ]
    const server = charterServer({
      charter: { draft, current, editions: [draft, current], uses: 3 },
      content: { edition: draft },
    })
    const says = (body: string) => clause(2, { label: '第二条', topic: '期限', body })
    await open(server, {
      search: '?view=versions',
      more: {
        compareCharterEditions: ({ query }: { query: { from: string; to: string } }) =>
          Effect.succeed({
            changes:
              query.from === BEFORE
                ? [
                    {
                      key: 'a',
                      was: says('应当在 15 日内答复。'),
                      now: says('应当在 10 日内答复。'),
                      uses: 3,
                    },
                    {
                      key: 'b',
                      was: null,
                      now: { ...says('可以延长一次。'), label: '第三条' },
                      uses: 0,
                    },
                  ]
                : [],
          }),
      },
    })
    const changes = page.getByTestId('clause-change')
    await expect.poll(() => changes.elements().length).toBe(2)
    expect(
      [...changes.first().element().querySelectorAll('s, ins')].map((one) => [
        one.tagName,
        one.textContent,
      ]),
    ).toEqual([
      ['S', '15'],
      ['INS', '10'],
    ])
  })
})
