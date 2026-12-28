import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { registerUploadDriver } from '@qualy/plugin-storage/client'
import type { Charter, Edition } from '../src/client/api.ts'
import CharterPage from '../src/client/CharterPage.tsx'
import {
  BEFORE,
  CHARTER,
  charterServer,
  clause,
  contentOf,
  doubt,
  edition,
  EDITION,
  section,
} from './support/charter.tsx'
import { addressNow, apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'
import * as m from '#messages'

// One charter as whoever keeps it reads it and puts it right.

type Server = ReturnType<typeof charterServer>

afterEach(() => page.viewport(1280, 800))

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
              {
                id: 'assessment-basis/dictionary',
                path: '/library/dictionaries/:dictionaryId',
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
      {
        path: '/library/dictionaries/:dictionaryId',
        element: <div data-testid="dictionary-page" />,
      },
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

describe('a table that stands in a clause', () => {
  const HEAD = '| 机构名称 | 级别 |\n| --- | --- |'
  const listed = (more: Partial<Charter> = {}) => {
    const current = edition({ state: 'published' })
    return charterServer({
      charter: { current, draft: null, editions: [current], ...more },
      content: {
        edition: current,
        clauses: [
          clause(1, { label: '第一条', body: '按下列目录认定。' }),
          clause(2, { label: '第二条', topic: '认定标准', body: `${HEAD}\n| 甲级 | 5 |` }),
          section(3, '附件', '合作机构目录'),
          clause(4, { label: '', topic: '甲中心', body: `${HEAD}\n| 甲中心 | 一级 |` }),
          clause(5, { label: '', topic: '乙中心', body: `${HEAD}\n| 乙中心 | 二级 |` }),
        ],
      },
    })
  }
  const key = () => page.getByTestId('clause-dictionary')
  const made = (server: Server) => {
    const names: unknown[] = []
    return {
      names,
      more: {
        createDictionaryFromClause: ({ payload }: { payload: { name: string } }) => {
          names.push(payload.name)
          return names.length === 1
            ? Effect.fail(apiError('ASSESSMENT_DICTIONARY_REFUSED', { reason: 'too-many' }))
            : Effect.succeed({ dictionaryId: '01920000-0000-7000-8000-0000000000d1' })
        },
      },
      server,
    }
  }

  it('becomes a dictionary, called by what stands over it, which is opened', async () => {
    const { names, more, server } = made(listed())
    await open(server, { more })
    await clauses().nth(0).click()
    await expect.element(clauses().nth(0)).toHaveAttribute('data-chosen')
    expect(key().elements()).toHaveLength(0)
    await clauses().nth(1).click()
    await key().click()
    await expect.element(page.getByText(m.dictionary_refusedTooMany())).toBeVisible()
    // one that was cut into several clauses is one table, whichever of them is open
    await clauses().nth(3).click()
    await key().click()
    await expect.element(page.getByTestId('dictionary-page')).toBeInTheDocument()
    expect(names).toEqual([
      m.dictionary_ofCharter({ name: '认定标准', title: '记录办法' }),
      m.dictionary_ofCharter({ name: '合作机构目录', title: '记录办法' }),
    ])
  })

  it('says once what is set across the whole of it, on the paper as well', async () => {
    const across = '合作机构目录'
    const current = edition({ paged: false, state: 'published' })
    await open(
      charterServer({
        charter: { current, draft: null, editions: [current] },
        content: {
          edition: current,
          clauses: [
            clause(1, {
              body: `| ${across} | ${across} |\n| --- | --- |\n| 甲中心 | 甲中心 |\n|  |  |\n| 乙中心 | 乙 |`,
            }),
          ],
        },
      }),
      {
        more: {
          getCharterPages: () =>
            Effect.succeed({
              pages: [
                {
                  number: 1,
                  lines: [
                    { id: '1-1', text: '', place: null, cells: [across, across] },
                    { id: '1-2', text: '', place: null, cells: ['乙中心', '乙'] },
                  ],
                },
              ],
            }),
        },
      },
    )
    await expect.element(clauses().first()).toBeVisible()
    const cells = [...clauses().first().element().querySelectorAll('tr')].map((row) =>
      [...row.children].map((cell) => [cell.textContent, (cell as HTMLTableCellElement).colSpan]),
    )
    expect(cells).toEqual([
      [[across, 2]],
      [['甲中心', 2]],
      [
        ['', 1],
        ['', 1],
      ],
      [
        ['乙中心', 1],
        ['乙', 1],
      ],
    ])
    await expect
      .poll(() =>
        [...document.querySelectorAll('[data-line]')].map(
          (line) => line.lastElementChild!.childElementCount,
        ),
      )
      .toEqual([1, 2])
  })

  it('is not asked for by somebody it only comes to, and is in the hand as well', async () => {
    const screen = await open(listed({ keeps: false }))
    await clauses().nth(1).click()
    await expect.element(clauses().nth(1)).toHaveAttribute('data-chosen')
    expect(key().elements()).toHaveLength(0)
    await screen.unmount()
    await page.viewport(390, 780)
    await open(listed())
    await clauses().nth(1).click()
    await expect.element(key()).toBeVisible()
  })
})

describe('whom a charter is offered to', () => {
  const NORTH = { id: '01920000-0000-7000-c000-000000000002', name: '北区' }
  const offered = (more: Partial<Charter> = {}) => {
    const current = edition({ state: 'published' })
    return charterServer({
      charter: { current, draft: null, editions: [current], shares: 1, ...more },
      content: { edition: current },
      shared: [NORTH],
    })
  }
  const dialog = () => page.getByRole('dialog', { name: m.view_sharing() })
  const original = () => dialog().getByRole('switch', { name: m.original_open() })
  const save = () => dialog().getByRole('button', { name: m.common_save(), exact: true })
  const letGo = () => dialog().getByRole('group').getByRole('button').first().click()
  const opened = async (server: Server) => {
    await open(server)
    await rail()
      .getByRole('button', { name: new RegExp(`^${m.view_sharing()}`) })
      .click()
    await expect.element(original()).toBeVisible()
  }

  it('may open the file it came as with it, which is kept only where it was changed', async () => {
    const server = offered()
    await opened(server)
    await expect.element(original()).not.toBeChecked()
    await expect.element(save()).toBeDisabled()
    await original().click()
    await expect.element(save()).toBeEnabled()
    // back as it was there is nothing to keep
    await original().click()
    await expect.element(save()).toBeDisabled()
    await original().click()
    await save().click()
    await expect.element(dialog()).not.toBeInTheDocument()
    expect(server.sent).toEqual([{ to: 'openCharterOriginal', payload: { open: true } }])
    // the page knows of it, and so does the next look at it
    await rail()
      .getByRole('button', { name: new RegExp(`^${m.view_sharing()}`) })
      .click()
    await expect.element(original()).toBeChecked()
  })

  it('are kept with it in one go, and neither where somebody else has changed the units', async () => {
    const server = offered()
    await opened(server)
    await letGo()
    await original().click()
    server.instead.set(
      'putCharterSharing',
      Effect.fail(apiError('ASSESSMENT_CHARTER_SHARING_CHANGED')),
    )
    await save().click()
    await expect.element(dialog().getByRole('alert')).toHaveTextContent(m.refused_sharingChanged())
    const units = {
      to: 'putCharterSharing',
      payload: { token: 'first', unitIds: [] as readonly string[] },
    }
    expect(server.sent).toEqual([units])
    await save().click()
    await expect.element(dialog()).not.toBeInTheDocument()
    expect(server.sent).toEqual([
      units,
      units,
      { to: 'openCharterOriginal', payload: { open: true } },
    ])
  })

  it('are asked for again where they could not be read', async () => {
    const server = offered()
    server.instead.set('listCharterUnits', Effect.fail(apiError('INTERNAL_ERROR')))
    await open(server)
    await rail()
      .getByRole('button', { name: new RegExp(`^${m.view_sharing()}`) })
      .click()
    await expect.element(dialog()).toBeVisible()
    expect(original().elements()).toHaveLength(0)
    await dialog().getByRole('button').first().click()
    await expect.element(original()).toBeVisible()
  })

  it('are asked for from the other acts in the hand, by whoever keeps it', async () => {
    await page.viewport(390, 780)
    const screen = await open(offered())
    const more = page.getByRole('button', { name: m.act_more() })
    await more.click()
    await page.getByRole('menuitem', { name: m.view_sharing() }).click()
    await expect.element(original()).toBeVisible()
    await screen.unmount()
    await open(offered({ keeps: false }))
    await expect.element(clauses().first()).toBeVisible()
    expect(more.elements()).toHaveLength(0)
  })
})

describe('another file for a charter that is there', () => {
  let unregister: () => void = () => {}
  /** the way to the store, which a test may close */
  let way: () => Promise<void> = () => Promise.resolve()
  beforeEach(() => {
    way = () => Promise.resolve()
    unregister = registerUploadDriver({ driver: 'browser-suite', upload: () => way() })
  })
  afterEach(() => unregister())

  /** one that is in force, and what becomes of the file somebody brings */
  const inForce = (more: Partial<Charter> = {}) => {
    const current = edition({ id: BEFORE, state: 'published', title: '记录办法' })
    const charter = { current, draft: null, editions: [current], ...more }
    const server = charterServer({ charter, content: { edition: current } })
    const sent: { readonly to: string; readonly payload: unknown }[] = []
    let next: Edition | null = null
    const answers = {
      getCharter: () =>
        Effect.map(server.answers.getCharter({}) as Effect.Effect<Charter>, (one) =>
          next === null ? one : { ...one, draft: next, editions: [next, ...one.editions] },
        ),
      getCharterContent: ({ params }: { params: { editionId: string } }) =>
        next !== null && params.editionId === next.id
          ? Effect.succeed(
              contentOf(
                next.state === 'proofreading'
                  ? { edition: next }
                  : { edition: next, clauses: [], pages: [] },
              ),
            )
          : server.answers.getCharterContent({}),
      prepareCharterUpload: ({ payload }: { payload: unknown }) => {
        sent.push({ to: 'prepare', payload })
        return Effect.succeed({
          reservationId: '01920000-0000-7000-8000-0000000000a1',
          attachmentId: '01920000-0000-7000-8000-0000000000a2',
          grant: { driver: 'browser-suite', payload: {} },
          expiresAt: '2099-01-01T00:00:00.000Z',
        })
      },
      importCharterEdition: ({ payload }: { payload: unknown }) => {
        sent.push({ to: 'import', payload })
        next = edition({ number: 2, state: 'reading', title: '记录办法修订', pagesTotal: 4 })
        return Effect.succeed({ charterId: CHARTER, editionId: EDITION })
      },
      unlockCharter: ({ payload }: { payload: unknown }) => {
        sent.push({ to: 'unlock', payload })
        next = { ...next!, state: 'reading', reason: null }
        return Effect.succeed(undefined)
      },
    }
    return {
      server,
      sent,
      more: answers,
      /** how it goes on with the one that was brought */
      becomes: (change: Partial<Edition>) => {
        next = { ...(next ?? edition({ number: 2 })), ...change }
      },
    }
  }
  const dialog = () => page.getByRole('dialog', { name: m.edition_upload() })
  const arriving = () => page.getByTestId('charter-arriving')
  const hand = async (name: string) => {
    const input = dialog().element().querySelector<HTMLInputElement>('input[type="file"]')!
    await userEvent.upload(input, new File(['x'], name))
  }

  it('becomes its next edition, which the page goes on to as it is read', async () => {
    const { server, sent, more, becomes } = inForce()
    await open(server, { search: '?view=versions', more })
    await page.getByTestId('edition-upload').click()
    await expect.element(dialog()).toBeVisible()
    await hand('记录办法修订.pdf')
    await expect.element(arriving()).toBeVisible()
    expect(arriving().element().textContent).toContain(m.reads_pages({ done: 2, of: 4 }))
    await expect.element(dialog()).not.toBeInTheDocument()
    expect(addressNow()).not.toContain('view=')
    // it is a file of the unit that keeps the charter, and nobody is asked for which
    expect(sent).toEqual([
      {
        to: 'prepare',
        payload: {
          orgNodeId: '01920000-0000-7000-c000-000000000001',
          fileName: '记录办法修订.pdf',
          declaredMime: 'application/pdf',
          size: '1',
        },
      },
      { to: 'import', payload: { reservationId: '01920000-0000-7000-8000-0000000000a1' } },
    ])
    // and there is no other one while that is in hand
    await rail()
      .getByRole('button', { name: new RegExp(`^${m.view_versions()}`) })
      .click()
    await expect.element(page.getByText(m.version_unread())).toBeVisible()
    expect(page.getByTestId('edition-upload').elements()).toHaveLength(0)
    await rail()
      .getByRole('button', { name: new RegExp(`^${m.view_text()}`) })
      .click()
    // nobody has to ask again: what was read is there once it is
    becomes({ state: 'proofreading' })
    await expect.poll(() => clauses().elements().length, { timeout: 6_000 }).toBe(2)
    await expect.element(publish()).toBeEnabled()
  })

  it.each([
    ['another one is in hand', { draft: edition({ number: 2 }) }],
    ['somebody else keeps it', { keeps: false }],
    ['it is out of use', { withdrawn: true }],
  ] as const)('is not asked for where %s', async (_, how) => {
    const { server, more } = inForce(how)
    await open(server, { search: '?view=versions&edition=1', more })
    await expect.element(page.getByText(m.version_first())).toBeVisible()
    expect(page.getByTestId('edition-upload').elements()).toHaveLength(0)
  })

  it('is refused in words, and another one is taken in its place', async () => {
    const { server, sent, more } = inForce()
    const refused = [
      Effect.fail(apiError('ASSESSMENT_CHARTER_UPLOAD_REFUSED', { reason: 'empty' })),
    ]
    await open(server, {
      search: '?view=versions',
      more: {
        ...more,
        prepareCharterUpload: (request: { payload: unknown }) =>
          refused.shift() ?? more.prepareCharterUpload(request),
      },
    })
    await page.getByTestId('edition-upload').click()
    await hand('没有内容.pdf')
    const wrong = dialog().getByRole('alert')
    await expect.element(wrong).toHaveTextContent(m.upload_empty())
    // the way to the store may break as well
    way = () => Promise.reject(new Error('broken'))
    await hand('记录办法修订.pdf')
    await expect.element(wrong).toHaveTextContent(m.upload_failed())
    way = () => Promise.resolve()
    await hand('记录办法修订.pdf')
    await expect.element(arriving()).toBeVisible()
    expect(sent.map(({ to }) => to)).toEqual(['prepare', 'prepare', 'import'])
  })

  it('leads to the one somebody else has begun in the meantime', async () => {
    const { server, more, becomes } = inForce()
    await open(server, {
      search: '?view=versions',
      more: {
        ...more,
        importCharterEdition: () => {
          becomes({ state: 'proofreading' })
          return Effect.fail(apiError('ASSESSMENT_CHARTER_REFUSED', { reason: 'draft-there' }))
        },
      },
    })
    await page.getByTestId('edition-upload').click()
    await hand('记录办法修订.pdf')
    await expect.element(page.getByText(m.refused_draftThere())).toBeVisible()
    await expect.element(dialog()).not.toBeInTheDocument()
    await expect.element(page.getByTestId('edition-upload')).not.toBeInTheDocument()
  })

  it('asks for the password of one that is locked', async () => {
    const { server, sent, more, becomes } = inForce()
    becomes({ state: 'locked', reason: null })
    await open(server, { more })
    await expect.element(arriving()).toHaveAttribute('data-state', 'locked')
    await expect.element(page.getByTestId('charter-state')).toHaveTextContent(m.way_locked())
    await arriving().getByLabelText(m.locked_password()).fill('open')
    await userEvent.keyboard('{Enter}')
    await expect.element(arriving()).toHaveAttribute('data-state', 'reading')
    expect(sent).toEqual([{ to: 'unlock', payload: { password: 'open' } }])
  })

  it('is asked for from the other acts in the hand', async () => {
    await page.viewport(390, 780)
    const { server, more } = inForce()
    await open(server, { more })
    await expect.element(clauses().first()).toBeVisible()
    await page.getByRole('button', { name: m.act_more() }).click()
    await page.getByRole('menuitem', { name: m.edition_upload() }).click()
    await hand('记录办法修订.pdf')
    await expect.element(arriving()).toBeVisible()
    expect(page.getByRole('searchbox').elements()).toHaveLength(0)
  })
})

describe('what a model is at work on', () => {
  it('is there by itself once it is done', async () => {
    let working = true
    const at = () => edition({ tidying: working ? 'working' : 'failed', paged: false })
    const server = charterServer({ charter: { assisted: true }, content: { edition: at() } })
    await open(server, {
      more: {
        getCharter: () =>
          Effect.map(server.answers.getCharter({}) as Effect.Effect<Charter>, (one) => ({
            ...one,
            draft: at(),
            editions: [at()],
          })),
        getCharterContent: () => Effect.succeed(contentOf({ edition: at() })),
      },
    })
    await expect.element(page.getByText(m.drafts_working())).toBeVisible()
    working = false
    await expect.element(page.getByText(m.drafts_failed()), { timeout: 6_000 }).toBeVisible()
  })
})
