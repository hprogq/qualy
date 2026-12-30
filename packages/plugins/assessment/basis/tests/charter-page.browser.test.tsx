import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { registerUploadDriver } from '@qualy/plugin-storage/client'
import { leave_discard, leave_stay } from '@qualy/web-i18n/messages'
import { usePageQueryUpdate } from '@qualy/web-runtime'
import type { Charter, Content, Edition } from '../src/client/api.ts'
import CharterPage from '../src/client/CharterPage.tsx'
import {
  BEFORE,
  CHARTER,
  charterServer,
  clause,
  contentOf,
  COPY,
  doubt,
  edition,
  EDITION,
  NEXT,
  section,
} from './support/charter.tsx'
import { addressNow, apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'
import * as m from '#messages'

// One charter as whoever keeps it reads it and puts it right.

type Server = ReturnType<typeof charterServer>

afterEach(() => page.viewport(1280, 800))

/** the way out of writing that the history of a browser has */
function OutOfWriting() {
  const write = usePageQueryUpdate()
  return <button type="button" data-testid="out-of-writing" onClick={() => write({ edit: '' })} />
}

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
            <div hidden>
              <OutOfWriting />
            </div>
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

/** the same as one keeps the hand down on a key: what the page listens to, whatever is under it */
const press = (keys: string) => userEvent.keyboard(keys)
const bodyOf = (at: number) =>
  clauses().nth(at).element().querySelector<HTMLElement>('[data-from]')!
/** puts the caret into a clause as a press on its words does */
const writeIn = async (at: number) => {
  await userEvent.click(bodyOf(at))
  await expect.element(page.getByRole('textbox', { name: /的内容$/ })).toHaveFocus()
}
/** the caret before a letter of what is written on; after the last of them where nobody says which */
const caretAt = (letter?: number) => {
  const area = document.activeElement as HTMLTextAreaElement
  area.setSelectionRange(letter ?? area.value.length, letter ?? area.value.length)
}
const save = () => page.getByTestId('charter-save')
const sentText = (server: Server) =>
  server.sent.findLast(({ to }) => to === 'saveCharterText')?.payload as {
    readonly editionId: string
    readonly revision: number
    readonly clauses: readonly { readonly id: string | null; readonly body?: string }[]
    readonly dropped: readonly { readonly why: string }[]
  }

/** an article with a list in it, and one after it */
const LEVELS = [
  section(1, '第一章', '计分'),
  clause(2, { label: '第一条', body: '加分标准如下：', topic: '加分标准', topicDrafted: true }),
  clause(3, { label: '（一）', depth: 2, body: '国家级加 3 分；' }),
  clause(4, { label: '（二）', depth: 2, body: '省级加 2 分。校级加 1 分。' }),
  clause(5, { label: '第二条', body: '加分不累计。' }),
]
const shown = () =>
  clauses()
    .elements()
    .map(
      (one) =>
        `${'.'.repeat(Number((one as HTMLElement).dataset['depth']))}${one.querySelector('[data-number]')?.textContent ?? ''} ${[
          ...one.querySelectorAll('[data-from], [data-topic]'),
        ]
          .map((line) => line.textContent)
          .join('/')}`,
    )

describe('the text of a charter', () => {
  it('stands under its headings by the level of each number, and is counted by its articles', async () => {
    await open(charterServer({ content: { clauses: LEVELS } }))
    await expect.element(clauses().first()).toBeVisible()
    expect(shown()).toEqual([
      '第一章 计分',
      '.第一条 加分标准如下：',
      '..（一） 国家级加 3 分；',
      '..（二） 省级加 2 分。校级加 1 分。',
      '.第二条 加分不累计。',
    ])
    await expect.element(page.getByText(m.view_clauses(), { exact: true }).first()).toBeVisible()
    // what stands under a clause begins where its words do
    const from = (at: number) => bodyOf(at).getBoundingClientRect().left
    const number = clauses().nth(2).element().querySelector('[data-number]')!
    expect(Math.abs(number.getBoundingClientRect().left - from(1))).toBeLessThan(9)
    expect(from(2)).toBe(from(3))
    // the list of what stands in it has headings and articles, by what a model says they are about
    const contents = page.getByRole('navigation', { name: m.contents_title() })
    expect(contents.getByTestId('contents-entry').elements().map(words)).toEqual([
      '第一章计分',
      '第一条加分标准',
      '第二条加分不累计。',
    ])
    await expect.element(contents.getByText(m.contents_made())).toBeVisible()
    // one of a list is called from its article on
    await clauses().nth(3).hover()
    await expect.element(page.getByText('第一条（二）')).toBeVisible()
  })

  it('has its contents scroll by themselves, with the present article in sight and the foot of the rail in place', async () => {
    await page.viewport(1440, 700)
    const many = Array.from({ length: 60 }, (_, at) =>
      clause(at + 1, { body: `第 ${String(at + 1)} 条的内容。`.repeat(30), topic: '某项规定' }),
    )
    await open(charterServer({ content: { clauses: many } }))
    const contents = page.getByRole('navigation', { name: m.contents_title() })
    await expect.element(contents.getByTestId('contents-entry').first()).toBeVisible()
    const fold = rail().getByTestId('rail-fold').element().getBoundingClientRect()
    expect(fold.bottom).toBeLessThanOrEqual(700)
    // the last of them is there to be reached
    const last = contents.getByTestId('contents-entry').last().element()
    const room = last.parentElement!.parentElement!
    expect(room.scrollHeight).toBeGreaterThan(room.clientHeight)
    expect(room.getBoundingClientRect().bottom).toBeLessThanOrEqual(fold.top)
    // and as the text goes by, the one it is at stays in sight
    clauses().nth(45).element().scrollIntoView({ block: 'start' })
    const present = () => contents.element().querySelector('[aria-current]')!
    await expect.poll(() => Number(/\d+/.exec(present().textContent)?.[0])).toBeGreaterThan(40)
    const inside = () => {
      const [at, within] = [present().getBoundingClientRect(), room.getBoundingClientRect()]
      return at.top >= within.top && at.bottom <= within.bottom
    }
    await expect.poll(inside).toBe(true)
  })

  it('is lit on the paper where it is chosen, and what is left out is veiled there', async () => {
    await open(
      charterServer({
        content: {
          clauses: LEVELS,
          dropped: [{ why: 'furniture', lines: ['1-1'], text: '- 1 -' }],
        },
      }),
    )
    await clauses()
      .nth(4)
      .getByRole('button', { name: /第二条/ })
      .first()
      .click()
    await expect.element(clauses().nth(4)).toHaveAttribute('data-chosen')
    await expect.poll(() => document.querySelectorAll('[data-mark="here"]').length).toBe(1)
    expect(document.querySelectorAll('[data-mark="left"]')).toHaveLength(1)
  })

  it('is written on where it is read, and saved as a whole', async () => {
    const server = charterServer({ content: { clauses: LEVELS } })
    await open(server)
    await expect.element(clauses().nth(4)).toBeVisible()
    await expect.element(save()).toBeDisabled()
    await writeIn(4)
    caretAt()
    await press('同一事项取最高分。')
    // the caret leaves it, and it is written
    await press('{Escape}')
    expect(shown()[4]).toBe('.第二条 加分不累计。同一事项取最高分。')
    await expect.element(save()).toBeEnabled()
    await press('{Meta>}s{/Meta}')
    await expect.element(save()).toBeDisabled()
    // those nobody touched go by their ids alone
    expect(sentText(server)).toMatchObject({
      editionId: EDITION,
      revision: 3,
      clauses: [
        { id: LEVELS[0]!.id },
        { id: LEVELS[1]!.id },
        { id: LEVELS[2]!.id },
        { id: LEVELS[3]!.id },
        { id: LEVELS[4]!.id, body: '加分不累计。同一事项取最高分。' },
      ],
    })
    expect(Object.keys(sentText(server).clauses[0]!)).toEqual(['id'])
  })

  it('is cut at the caret and joined before its first letter, and every act is taken back', async () => {
    await open(charterServer({ content: { clauses: LEVELS } }))
    await expect.element(clauses().nth(3)).toBeVisible()
    await writeIn(3)
    caretAt('省级加 2 分。'.length)
    await press('{Enter}')
    await expect.poll(() => clauses().elements().length).toBe(6)
    // the caret is in the new one, which is of the same level and has no number
    await press('第一句。{Escape}')
    expect(shown().slice(3, 5)).toEqual(['..（二） 省级加 2 分。', '.. 第一句。校级加 1 分。'])
    await writeIn(4)
    caretAt(0)
    await press('{Backspace}')
    await expect.poll(() => clauses().elements().length).toBe(5)
    await press('{Escape}')
    expect(shown()[3]).toBe('..（二） 省级加 2 分。/第一句。校级加 1 分。')
    await page.getByTestId('text-undo').click()
    await page.getByTestId('text-undo').click()
    await page.getByTestId('text-undo').click()
    expect(shown()[3]).toBe('..（二） 省级加 2 分。校级加 1 分。')
    await expect.element(page.getByTestId('text-undo')).toBeDisabled()
    await page.getByTestId('text-redo').click()
    await expect.poll(() => clauses().elements().length).toBe(6)
  })

  it('has several clauses changed at once, by the keys and by the line over it', async () => {
    await open(charterServer({ content: { clauses: LEVELS } }))
    const number = (at: number) => clauses().nth(at).getByRole('button').first()
    await number(2).click()
    await number(3).click({ modifiers: ['Shift'] })
    await expect.element(page.getByText(m.clauses_chosen({ count: 2 }))).toBeVisible()
    await page.getByTestId('chosen-out').click()
    expect(shown().slice(2, 4)).toEqual([
      '.（一） 国家级加 3 分；',
      '.（二） 省级加 2 分。校级加 1 分。',
    ])
    // the first of them can go in again under the article before it, and the other with it
    await press('{Tab}')
    expect(shown().slice(2, 4)).toEqual([
      '..（一） 国家级加 3 分；',
      '..（二） 省级加 2 分。校级加 1 分。',
    ])
    await page.getByTestId('chosen-merge').click()
    await expect.poll(() => clauses().elements().length).toBe(4)
    await press('{Escape}')
    expect(page.getByTestId('chosen-out').elements()).toHaveLength(0)
  })

  it('gives back what was left out of it, by what that is', async () => {
    const server = charterServer({
      content: {
        clauses: LEVELS,
        dropped: [
          { why: 'title', lines: [], text: '记录办法' },
          {
            why: 'letter',
            lines: ['0-1'],
            text: '关于印发《记录办法》的通知\n请遵照执行。',
            clauses: [
              {
                kind: 'clause',
                depth: 0,
                label: '',
                topic: '',
                body: '关于印发《记录办法》的通知',
                lines: ['0-1'],
              },
              {
                kind: 'clause',
                depth: 0,
                label: '',
                topic: '',
                body: '请遵照执行。',
                lines: ['0-2'],
              },
            ],
          },
          { why: 'furniture', lines: ['1-90'], text: '- 1 -' },
          { why: 'furniture', lines: ['2-90'], text: '- 2 -' },
        ],
      },
    })
    await open(server)
    // what it is called is in none of its clauses, and is nothing that was left out
    await expect.element(page.getByTestId('left-out')).toHaveTextContent(m.left_count({ count: 3 }))
    await clauses().nth(4).hover()
    await page.getByTestId('row-leave').click()
    await expect.element(page.getByTestId('left-out')).toHaveTextContent(m.left_count({ count: 4 }))
    await page.getByTestId('left-out').click()
    const lines = page.getByRole('dialog').getByRole('listitem')
    expect(lines.elements().map((one) => one.firstElementChild!.textContent)).toEqual([
      m.left_letter(),
      m.left_numbers(),
      '第二条 加分不累计。',
    ])
    await lines.nth(0).getByRole('button', { name: m.left_back() }).click()
    expect(shown().slice(0, 2)).toEqual([' 关于印发《记录办法》的通知', ' 请遵照执行。'])
    await lines.nth(1).getByRole('button', { name: m.left_back() }).click()
    await expect.poll(() => shown().at(-1)).toBe('.第二条 加分不累计。')
  })

  it('has its tables written on cell by cell', async () => {
    const server = charterServer({
      content: {
        clauses: [
          clause(1, {
            label: '第一条',
            body: '标准如下：\n| 级别 | 分值 |\n| --- | --- |\n| 省级 | 2 |\n未列明的不计分。',
          }),
        ],
      },
    })
    await open(server)
    await userEvent.click(page.getByRole('cell', { name: '2', exact: true }).getByText('2'))
    await press('.5{Enter}')
    await expect.element(page.getByRole('cell', { name: '2.5' })).toBeVisible()
    await save().click()
    await expect
      .poll(() => sentText(server)?.clauses[0]?.body)
      .toBe('标准如下：\n| 级别 | 分值 |\n| --- | --- |\n| 省级 | 2.5 |\n未列明的不计分。')
  })

  it('says that somebody else has changed it, and can be kept as one of its own', async () => {
    const server = charterServer({ content: { clauses: LEVELS } })
    server.instead.set('saveCharterText', Effect.fail(apiError('ASSESSMENT_CHARTER_CHANGED')))
    await open(server)
    await clauses().nth(4).hover()
    await page.getByTestId('row-leave').click()
    await save().click()
    const late = page.getByRole('alertdialog')
    await expect.element(late.getByText(m.charter_lateTitle())).toBeVisible()
    await late.getByRole('button', { name: m.copy_title() }).click()
    const copy = page.getByRole('dialog', { name: m.copy_title() })
    await expect
      .element(copy.getByRole('textbox').first())
      .toHaveValue(m.copy_nameOf({ name: '记录办法' }))
    await page.getByTestId('charter-copy').click()
    await expect.poll(() => addressNow()).toContain(COPY)
    // with what is on the page, which the one it was read from never had
    expect(server.sent.at(-1)).toMatchObject({
      to: 'copyCharter',
      payload: { editionId: EDITION, text: { clauses: { length: 4 } } },
    })
  })
})

describe('what could not be read for sure', () => {
  const scanned = (more: Partial<Content> = {}) =>
    charterServer({
      content: {
        clauses: [
          clause(1, { label: '第一条', body: '不少于 40 小时。' }),
          clause(2, { label: '第二条', body: '每次不少于 2 小时。' }),
        ],
        doubts: [
          doubt(1, ['40', '10'], { before: '不少于 ', after: ' 小时' }),
          doubt(2, ['2', ''], { before: '不少于 ', after: ' 小时' }),
        ],
        pages: [
          { number: 1, width: 595, height: 842, read: true, unclear: false, pictureId: null },
        ],
        ...more,
      },
    })
  const asked = () => page.getByTestId('doubt')

  it('is asked about where it stands, one place after another, before it can go out', async () => {
    const server = scanned()
    await open(server)
    await expect
      .element(page.getByTestId('charter-state'))
      .toHaveTextContent(m.left_doubts({ count: 2 }))
    await expect.element(publish()).toBeDisabled()
    expect(document.querySelectorAll('[data-doubt]')).toHaveLength(2)
    await page.getByRole('button', { name: m.proof_next() }).click()
    await expect.element(asked().getByRole('radio', { name: '40' })).toBeChecked()
    expect(document.querySelector('[data-now]')!.textContent).toBe('40')
    // the other one is a key away
    await asked().getByRole('radio', { name: '10' }).click()
    await page.getByTestId('doubt-confirm').click()
    await expect.element(asked().getByRole('radio', { name: '2', exact: true })).toBeChecked()
    expect(shown()[0]).toBe('.第一条 不少于 10 小时。')
    await asked().getByRole('radio', { name: m.proof_nothing() }).click()
    await page.getByTestId('doubt-confirm').click()
    await expect.element(asked()).not.toBeInTheDocument()
    await expect.element(page.getByText(m.proof_clean())).toBeVisible()
    await expect.element(publish()).toBeEnabled()
    expect(server.sent.map(({ payload }) => (payload as { settled?: string }).settled)).toEqual([
      '10',
      '',
    ])
    // both are with the server by now, and there is nothing left to be saved
    await expect.element(save()).toBeDisabled()
  })

  it('is written by somebody where neither of the two is right', async () => {
    await open(scanned())
    await expect.element(clauses().first()).toBeVisible()
    await userEvent.click(document.querySelector<HTMLElement>('[data-doubt]')!)
    await page.getByTestId('doubt-write').click()
    await expect.element(page.getByRole('textbox', { name: /第一条/ })).toHaveFocus()
    const area = document.activeElement as HTMLTextAreaElement
    expect(area.value.slice(area.selectionStart)).toBe('40 小时。')
  })
})

describe('a charter that goes out', () => {
  it('has a name for each of its editions, the first of them out of the file', async () => {
    const server = charterServer({
      content: {
        clauses: LEVELS,
        dropped: [{ why: 'closing', lines: [], text: '办公室 2026年1月10日印发' }],
      },
    })
    await open(server)
    await publish().click()
    const window = page.getByRole('dialog', { name: m.charter_publishFirst() })
    await expect
      .element(window.getByRole('textbox'))
      .toHaveValue(m.version_ofMonth({ when: '2026年1月' }))
    await page.getByTestId('charter-publish').click()
    await expect
      .poll(() => server.sent.at(-1))
      .toEqual({
        to: 'publishCharter',
        payload: {
          editionId: EDITION,
          revision: 3,
          label: m.version_ofMonth({ when: '2026年1月' }),
        },
      })
    // it is read from then on, and nothing is written on it before somebody asks for that
    await expect.element(page.getByTestId('charter-edit')).toBeVisible()
    expect(save().elements()).toHaveLength(0)
  })

  it('stays in force while it is written on, and what is saved is its next edition', async () => {
    const current = edition({ state: 'published', label: '首次发布' })
    const server = charterServer({
      charter: { current, draft: null, editions: [current], uses: 2 },
      content: { edition: current, clauses: LEVELS },
    })
    await open(server)
    await expect.element(clauses().nth(4)).toBeVisible()
    // a press chooses a clause that is only read
    await userEvent.click(bodyOf(4))
    expect(page.getByRole('textbox', { name: /的内容$/ }).elements()).toHaveLength(0)
    await page.getByTestId('charter-edit').click()
    await expect.element(publish()).toBeDisabled()
    await writeIn(4)
    caretAt()
    await press('另行通知。{Escape}')
    await publish().click()
    const window = page.getByRole('dialog', { name: m.dictionary_publishNew() })
    await expect.element(window.getByText(m.charter_usesKeep())).toBeVisible()
    await window.getByRole('textbox').fill('勘误')
    await page.getByTestId('charter-publish').click()
    await expect
      .poll(() => server.sent.map(({ to }) => to))
      .toEqual(['saveCharterText', 'publishCharter'])
    expect(server.sent.at(-1)!.payload).toMatchObject({ editionId: NEXT, label: '勘误' })
  })

  /** one in force that is being written on, with its last clause changed and not saved */
  const written = async (more: Partial<Charter> = {}) => {
    const current = edition({ number: 2, state: 'published' })
    const server = charterServer({
      charter: { current, draft: null, editions: [current], ...more },
      content: { edition: current, clauses: LEVELS },
    })
    await open(server, { search: '?edit=1' })
    await expect.element(clauses().nth(4)).toBeVisible()
    await writeIn(4)
    caretAt()
    await press('另行通知。{Escape}')
    await expect.element(save()).toBeEnabled()
    return server
  }
  const MINE = '.第二条 加分不累计。另行通知。'

  it('goes on where it was written once what was saved has begun its next edition', async () => {
    const server = await written()
    const line = clauses().nth(4).element()
    await save().click()
    await expect.element(save()).toBeDisabled()
    // it is the same page, and every act on it can still be taken back
    await expect
      .element(page.getByTestId('charter-state'))
      .toHaveTextContent(m.dictionary_changedSince())
    expect(clauses().nth(4).element()).toBe(line)
    await page.getByTestId('text-undo').click()
    expect(shown()[4]).toBe('.第二条 加分不累计。')
    await save().click()
    // the clauses go by the ids they have in the edition that was begun
    await expect
      .poll(() => sentText(server))
      .toMatchObject({
        editionId: NEXT,
        clauses: server.content.clauses.map(({ id }) => ({ id })),
      })
    expect(clauses().nth(4).element()).toBe(line)
  })

  it('is not written over by what somebody else has begun, and is left as they say', async () => {
    const server = await written()
    server.begin({ clauses: [clause(9, { label: '第一条', body: '别人的修改。' })] })
    await save().click()
    const late = page.getByRole('alertdialog')
    await late.getByRole('button', { name: m.common_cancel() }).click()
    // what was written is still there, whatever the charter has come to meanwhile
    await expect.element(late).not.toBeInTheDocument()
    expect(shown()[4]).toBe(MINE)
    await save().click()
    await late.getByRole('button', { name: m.sheet_reload() }).click()
    await expect.poll(shown).toEqual(['.第一条 别人的修改。'])
    await expect.element(save()).toBeDisabled()
  })

  it('is asked about before it is left for another edition, or for reading', async () => {
    const before = edition({ id: BEFORE, state: 'replaced' })
    const current = edition({ number: 2, state: 'published' })
    await written({ current, editions: [current, before] })
    await rail().getByRole('button', { name: m.view_versions() }).click()
    await page
      .getByRole('button', { name: new RegExp(`^${m.version_name({ number: 1 })}`) })
      .click()
    await page.getByRole('button', { name: m.version_open() }).click()
    const asked = page.getByRole('alertdialog')
    await asked.getByRole('button', { name: leave_stay() }).click()
    await rail().getByRole('button', { name: m.view_text() }).click()
    await expect.poll(() => shown()[4]).toBe(MINE)
    ;(page.getByTestId('out-of-writing').element() as HTMLElement).click()
    await asked.getByRole('button', { name: leave_discard() }).click()
    await expect.element(page.getByTestId('charter-edit')).toBeVisible()
    await expect.poll(() => shown()[4]).toBe('.第二条 加分不累计。')
  })

  it('is read beside its file where somebody wants to see it, and is searched', async () => {
    const current = edition({ state: 'published' })
    await open(
      charterServer({
        charter: { current, draft: null, editions: [current] },
        content: { edition: current, clauses: [clause(1, { uses: 2 }), clause(2)] },
      }),
    )
    await expect.element(clauses().first()).toBeVisible()
    expect(document.querySelectorAll('[data-page-no]')).toHaveLength(0)
    await clauses().nth(1).hover()
    await page.getByTestId('clause-original').click()
    await expect.poll(() => document.querySelectorAll('[data-page-no]').length).toBe(1)
    await page.getByRole('searchbox', { name: m.text_find() }).fill('第 2 条')
    await expect.poll(() => document.querySelectorAll('mark').length).toBe(1)
  })
})

describe('a text without numbers', () => {
  const SAID = [
    '下午碰头的时候意见基本一致，我整理一下。',
    '每次按两个小时记，不满的不记。',
    '一天算六个小时，原来是这么说的。',
    '一天算八个小时，按新的来。',
    '周末怎么算再议。',
  ]
  const paragraph = (at: number) => ({
    id: `1-${String(at)}`,
    path: '',
    seat: at,
    lines: [`1-${String(at)}`],
    text: SAID[at - 1]!,
  })
  const talk = (more: Partial<Content> = {}, charter: Partial<Charter> = {}) =>
    charterServer({
      charter: { assisted: true, ...charter },
      content: {
        edition: edition({ tidying: 'proposed', paged: false }),
        clauses: SAID.map((body, at) => clause(at + 1, { label: '', depth: 0, body })),
        paragraphs: SAID.map((_, at) => paragraph(at + 1)),
        ...more,
      },
    })
  const DRAFTS: NonNullable<Content['drafts']> = {
    points: [
      {
        text: '每次按 2 小时记录。',
        from: [
          { passage: '1-2', words: '每次按两个小时记' },
          { passage: '1-3', words: '原来是这么说的' },
        ],
        odd: false,
      },
      { text: '全年不超过 90 小时。', from: [{ passage: '1-2', words: '不满的不记' }], odd: true },
    ],
    disputes: [
      {
        about: '一天算几小时',
        sides: [
          { passage: '1-3', words: '一天算六个小时' },
          { passage: '1-4', words: '一天算八个小时' },
        ],
      },
    ],
    open: [{ about: '周末怎么算', from: { passage: '1-5', words: '周末怎么算再议' } }],
  }
  const key = () => page.getByTestId('arrange')

  it('has its paragraphs counted as they stand in the file, and is asked about once', async () => {
    const server = talk()
    await open(server)
    await expect.element(clauses().first()).toBeVisible()
    expect(shown().slice(0, 2)).toEqual([`1 ${SAID[0]!}`, `2 ${SAID[1]!}`])
    // beside a flow of words it would only say the same twice
    expect(document.querySelectorAll('[data-sheet]')).toHaveLength(0)
    await page.getByTestId('text-beside').click()
    await expect.poll(() => document.querySelectorAll('[data-sheet]').length).toBe(1)
    const says = page.getByTestId('arrange-says')
    await expect.element(says).toHaveTextContent(m.arrange_suggest())
    await says.getByRole('button', { name: m.arrange_shut() }).click()
    await expect.element(says).not.toBeInTheDocument()
    expect(server.sent.map(({ to }) => to)).toEqual(['leaveCharterDrafts'])
    // the way to it stays
    await key().click()
    await expect.element(key()).toHaveTextContent(m.arrange_working())
    await expect.element(key()).toBeDisabled()
  })

  it('is put in order as somebody decides about each point, and can have its own words back', async () => {
    const server = talk({
      edition: edition({ tidying: 'drafted', paged: false }),
      drafts: DRAFTS,
    })
    await open(server)
    const points = page.getByTestId('arranged-point')
    await expect
      .poll(() => points.elements().map((one) => one.dataset['way']))
      .toEqual(['take', undefined])
    const go = page.getByTestId('arrange-take')
    // a number that is nowhere in the file, and two that say different things, wait for somebody
    await expect.element(go).toBeDisabled()
    await expect.element(page.getByText(m.arrange_waits({ count: 2 }))).toBeVisible()
    await expect
      .element(page.getByRole('button', { name: `周末怎么算 ${m.clause_passage({ number: 5 })}` }))
      .toBeVisible()
    await points.nth(1).getByRole('radio', { name: m.arrange_change() }).click()
    await page
      .getByRole('textbox', { name: m.arrange_words({ number: 2 }) })
      .fill('不满两小时的不记录。')
    await page.getByRole('radio', { name: /八个小时/ }).click()
    await expect.element(go).toBeEnabled()
    // where a point is from is lit in the file while it is looked at
    await expect.poll(() => clauses().nth(3).element().hasAttribute('data-chosen')).toBe(true)
    await go.click()
    await expect
      .poll(shown)
      .toEqual(['1. 每次按 2 小时记录。', '2. 不满两小时的不记录。', '3. 一天算八个小时'])
    await expect
      .element(
        clauses()
          .first()
          .getByText(m.clause_passages({ from: 2, to: 3 })),
      )
      .toBeVisible()
    await expect.element(page.getByTestId('left-out')).toHaveTextContent(m.left_count({ count: 1 }))
    // it is an act on the page like every other one
    await page.getByTestId('text-undo').click()
    await expect.poll(() => points.elements().length).toBe(2)
    await points.nth(1).getByRole('radio', { name: m.arrange_refuse() }).click()
    await page.getByRole('radio', { name: m.arrange_neither() }).click()
    await go.click()
    await expect.poll(shown).toEqual(['1. 每次按 2 小时记录。'])
    await save().click()
    await expect
      .poll(() => sentText(server))
      .toMatchObject({
        clauses: [
          {
            id: null,
            label: '1.',
            body: '每次按 2 小时记录。',
            lines: ['1-2', '1-3'],
            drafted: true,
          },
        ],
        dropped: [{ why: 'arranged' }],
        arranged: true,
      })
    await expect.element(save()).toBeDisabled()
    // and what was proposed is done with
    expect(points.elements()).toHaveLength(0)
    await expect.element(key()).toBeEnabled()
  })

  it('goes out only in spite of that', async () => {
    const server = talk()
    await open(server)
    await publish().click()
    const dialog = page.getByRole('dialog')
    await expect.element(dialog.getByText(m.publish_looseAdvice())).toBeVisible()
    await expect.element(page.getByTestId('charter-publish')).toHaveTextContent(m.publish_anyway())
    await dialog.getByRole('button', { name: m.arrange_title() }).click()
    await expect.element(dialog).not.toBeInTheDocument()
    expect(server.sent.map(({ to }) => to)).toEqual(['tidyCharter'])
  })

  it('is said to be without numbers where no model may be asked, and nothing is offered', async () => {
    await open(talk({}, { assisted: false }))
    await expect.element(clauses().first()).toBeVisible()
    expect(key().elements()).toHaveLength(0)
    await publish().click()
    await expect.element(page.getByText(m.publish_loose())).toBeVisible()
  })
})

describe('the versions of a charter', () => {
  it('say what each says otherwise than the one before it', async () => {
    const [draft, current] = [
      edition({ number: 2 }),
      edition({ id: BEFORE, state: 'published', label: '2026年1月印发', publishedBy: '宋澄' }),
    ]
    const server = charterServer({
      charter: { draft, current, editions: [draft, current], uses: 3 },
      content: { edition: draft },
    })
    const says = (body: string) => clause(2, { label: '第二条', topic: '期限', body })
    await open(server, {
      search: '?view=versions',
      more: {
        compareCharterEditions: ({
          query,
        }: {
          query: { from: string; to: string; all?: 'true' }
        }) =>
          Effect.succeed({
            changes:
              query.from === BEFORE
                ? [
                    ...(query.all === 'true'
                      ? [
                          {
                            key: 'c',
                            how: 'same',
                            was: clause(1, { label: '第一条' }),
                            now: clause(1, { label: '第一条' }),
                            uses: 0,
                          },
                        ]
                      : []),
                    {
                      key: 'a',
                      how: 'changed',
                      was: says('应当在 15 日内答复。'),
                      now: says('应当在 10 日内答复。'),
                      uses: 3,
                    },
                    {
                      key: 'b',
                      how: 'added',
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
    const marked = () =>
      [...changes.first().element().querySelectorAll('s, ins')].map((one) => [
        one.tagName,
        one.textContent,
      ])
    await expect.poll(marked).toEqual([
      ['S', '15'],
      ['INS', '10'],
    ])
    await expect.element(changes.nth(1).getByText(m.change_added())).toBeVisible()
    // each by its name, with the day it went out and who published it
    await expect.element(page.getByText('2026年1月印发', { exact: true })).toBeVisible()
    await expect.element(page.getByText(/，宋澄$/)).toBeVisible()
    // and the whole of it with what is otherwise in it
    await page.getByRole('radio', { name: m.version_all() }).click()
    await expect
      .poll(() => changes.elements().map((one) => one.dataset['how']))
      .toEqual(['same', 'changed', 'added'])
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
    await page.getByTestId('text-beside').click()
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
    // beside where it stands in the file, which is what somebody makes it out of
    await page.getByRole('button', { name: m.paper_title() }).click()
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
    await more.click()
    await expect.element(page.getByRole('menuitem', { name: m.view_uses() })).toBeVisible()
    expect(page.getByRole('menuitem', { name: m.view_sharing() }).elements()).toHaveLength(0)
  })
})

describe('a charter in the hand', () => {
  const long = () => {
    const current = edition({ state: 'published', code: '记委〔2026〕7 号' })
    return charterServer({
      charter: { current, draft: null, editions: [current] },
      content: {
        edition: current,
        clauses: Array.from({ length: 24 }, (_, at) =>
          clause(at + 1, { topic: `主题 ${String(at + 1)}`, topicDrafted: true }),
        ),
      },
    })
  }
  const heading = () => page.getByRole('heading', { level: 1 }).first()

  it('says which clause one is at, and goes to another out of its contents', async () => {
    await page.viewport(390, 780)
    await open(long())
    await expect.element(clauses().first()).toBeVisible()
    await expect.poll(() => heading().element().textContent).toBe('记录办法')
    await page.getByRole('button', { name: m.contents_title() }).click()
    const lines = page.getByTestId('hand-contents').getByRole('button')
    await expect.poll(() => lines.elements().length).toBe(24)
    await lines.nth(17).click()
    await expect.poll(() => heading().element().textContent).toMatch(/第18条.*主题 18/u)
    await expect.element(clauses().nth(17)).toBeInViewport()
  })

  it('shows where a clause that was pressed stands in the file', async () => {
    await page.viewport(390, 780)
    await open(long())
    await clauses().nth(1).click()
    await expect.element(clauses().nth(1)).toHaveAttribute('data-chosen')
    await page.getByRole('button', { name: m.paper_title() }).click()
    await expect.element(page.getByTestId('hand-paper')).toBeVisible()
    await expect
      .poll(() => document.querySelectorAll('[data-testid="hand-paper"] [data-mark]').length)
      .toBe(1)
  })

  it('has its versions and who goes by it behind the other acts, with a way back to the text', async () => {
    await page.viewport(390, 780)
    await open(long())
    await page.getByRole('button', { name: m.act_more() }).click()
    await page.getByRole('menuitem', { name: m.act_versions() }).click()
    await expect.poll(() => heading().element().textContent).toBe(m.view_versions())
    await page.getByRole('button', { name: m.charter_backToText() }).click()
    await expect.element(clauses().first()).toBeVisible()
  })
})

describe('a clause somebody came for from a search', () => {
  it('is chosen and in sight as the charter opens, with the words lit', async () => {
    const current = edition({ state: 'published' })
    const clauses_ = Array.from({ length: 40 }, (_, at) => clause(at + 1))
    await open(
      charterServer({
        charter: { current, draft: null, editions: [current] },
        content: { edition: current, clauses: clauses_ },
      }),
      { search: `?clause=${clauses_[33]!.id}&find=${encodeURIComponent('34 条')}` },
    )
    await expect.element(clauses().nth(33)).toHaveAttribute('data-chosen')
    await expect.element(clauses().nth(33)).toBeInViewport()
    await expect.poll(() => clauses().nth(33).element().querySelectorAll('mark').length).toBe(1)
    await expect.element(page.getByRole('searchbox', { name: m.text_find() })).toHaveValue('34 条')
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

  /** another file is asked for among the acts of the page */
  const offered = () => page.getByRole('menuitem', { name: m.edition_upload() })
  const askForFile = async () => {
    await page.getByTestId('charter-more').click()
    await offered().click()
  }
  /** whether the page would take one */
  const offersFile = async () => {
    const acts = page.getByTestId('charter-more')
    if (acts.elements().length === 0) return false
    await acts.click()
    await expect.element(page.getByRole('menuitem').first()).toBeVisible()
    const found = offered().elements().length > 0
    await userEvent.keyboard('{Escape}')
    return found
  }

  it('becomes its next edition, which the page goes on to as it is read', async () => {
    const { server, sent, more, becomes } = inForce()
    await open(server, { more })
    await askForFile()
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
    await open(server, { more })
    await expect.element(clauses().first()).toBeVisible()
    expect(await offersFile()).toBe(false)
  })

  it('is refused in words, and another one is taken in its place', async () => {
    const { server, sent, more } = inForce()
    const refused = [
      Effect.fail(apiError('ASSESSMENT_CHARTER_UPLOAD_REFUSED', { reason: 'empty' })),
    ]
    await open(server, {
      more: {
        ...more,
        prepareCharterUpload: (request: { payload: unknown }) =>
          refused.shift() ?? more.prepareCharterUpload(request),
      },
    })
    await askForFile()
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
      more: {
        ...more,
        importCharterEdition: () => {
          becomes({ state: 'proofreading' })
          return Effect.fail(apiError('ASSESSMENT_CHARTER_REFUSED', { reason: 'draft-there' }))
        },
      },
    })
    await askForFile()
    await hand('记录办法修订.pdf')
    await expect.element(page.getByText(m.refused_draftThere())).toBeVisible()
    await expect.element(dialog()).not.toBeInTheDocument()
    expect(await offersFile()).toBe(false)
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
    await expect.element(page.getByText(m.arrange_working())).toBeVisible()
    working = false
    await expect.element(page.getByText(m.arrange_failed()), { timeout: 6_000 }).toBeVisible()
  })
})
