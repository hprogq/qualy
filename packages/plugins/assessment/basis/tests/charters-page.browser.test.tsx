import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { registerUploadDriver } from '@qualy/plugin-storage/client'
import type { FoundCharter, ListedCharter, PendingCharter } from '../src/client/api.ts'
import ChartersPage from '../src/client/ChartersPage.tsx'
import { idOf } from './support/charter.tsx'
import { addressNow, apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'
import * as m from '#messages'

// The library of regulations: what is in force, what was brought in and waits,
// and what is looked for in all of it.

afterEach(() => page.viewport(1280, 800))

const UNIT = { id: idOf('c000', 1), name: '记录委员会' }
const OTHER = { id: idOf('c000', 2), name: '东区分会' }

const charter = (at: number, more: Partial<ListedCharter> = {}): ListedCharter => ({
  id: idOf('8000', at),
  title: `记录办法 ${String(at)}`,
  code: null,
  unit: UNIT,
  withdrawn: false,
  upcoming: false,
  revising: false,
  clauses: 17,
  uses: 0,
  publishedAt: '2026-01-09T02:00:00.000Z',
  ...more,
})

const file = (at: number, more: Partial<PendingCharter> = {}): PendingCharter => ({
  charterId: idOf('8100', at),
  title: `补充规定 ${String(at)}`,
  code: null,
  fileName: `补充规定 ${String(at)}.pdf`,
  unit: UNIT,
  state: 'proofreading',
  reason: null,
  pagesRead: 1,
  pagesTotal: 1,
  doubts: 0,
  broughtAt: '2026-01-09T02:00:00.000Z',
  likely: null,
  ...more,
})

const open = async ({
  charters = [],
  pending = [],
  found = [],
  units = [{ ...UNIT, parentId: null, depth: 0 }],
  search = '',
  more = {},
}: {
  readonly charters?: readonly ListedCharter[]
  readonly pending?: readonly PendingCharter[]
  readonly found?: readonly FoundCharter[]
  readonly units?: readonly object[]
  readonly search?: string
  readonly more?: object
} = {}) => {
  let waits = pending
  const asked: Record<string, unknown>[] = []
  const done: (readonly [string, unknown])[] = []
  const did = (what: string) => (request: { params?: object; payload?: unknown }) => {
    done.push([what, request.payload ?? request.params])
    return Effect.succeed(undefined)
  }
  const paged = <A,>(items: readonly A[]) => ({
    items,
    total: items.length,
    page: 1,
    pageSize: 50,
  })
  await renderScreen({
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            pages: [
              { id: 'assessment-basis/charters', path: '/library/charters', layout: 'a' },
              { id: 'assessment-basis/charter', path: '/library/charters/:charterId', layout: 'a' },
            ],
          }),
      },
      assessmentBasis: {
        charterOverview: () =>
          Effect.succeed({
            all: charters.length,
            units: charters.length === 0 ? [] : [{ ...UNIT, depth: 0, many: charters.length }],
            offered: 0,
            pending: {
              all: waits.length,
              due: waits.filter(({ state }) => state !== 'reading' && state !== 'waiting').length,
            },
          }),
        listCharters: ({ query }: { query: Record<string, unknown> }) => {
          asked.push(query)
          return Effect.succeed(
            paged(query['order'] === 'oldest' ? charters.toReversed() : charters),
          )
        },
        searchCharters: ({ query }: { query: Record<string, unknown> }) => {
          asked.push(query)
          return Effect.succeed({
            ...paged(found),
            clauses: found.reduce((sum, { many }) => sum + many, 0),
          })
        },
        listPendingCharters: ({ query }: { query: Record<string, unknown> }) => {
          asked.push(query)
          return Effect.succeed(paged(waits))
        },
        listCharterUnits: () => Effect.succeed({ units }),
        prepareCharterUpload: ({ payload }: { payload: { fileName: string } }) => {
          done.push(['prepare', payload.fileName])
          return Effect.succeed({
            reservationId: payload.fileName,
            attachmentId: idOf('d000', 1),
            grant: { driver: 'browser-suite', payload: {} },
            expiresAt: '2036-01-01T00:00:00.000Z',
          })
        },
        importCharter: ({ payload }: { payload: { reservationId: string; orgNodeId: string } }) => {
          done.push(['import', payload])
          waits = [
            file(900 + done.length, { title: payload.reservationId, state: 'waiting' }),
            ...waits,
          ]
          return Effect.succeed({ charterId: idOf('8100', 900), editionId: idOf('8200', 900) })
        },
        unlockCharter: did('unlock'),
        readCharterAgain: did('again'),
        decideCharterLikeness: did('decide'),
        dropCharterDraft: ({ params }: { params: { charterId: string } }) => {
          done.push(['drop', params.charterId])
          waits = waits.filter(({ charterId }) => charterId !== params.charterId)
          return Effect.succeed(undefined)
        },
        ...more,
      },
    }),
    route: `/library/charters${search}`,
    routes: [
      {
        path: '/library/charters',
        element: (
          <div style={{ display: 'flex', flexDirection: 'column', height: '100dvh' }}>
            <ChartersPage />
          </div>
        ),
      },
      { path: '/library/charters/:charterId', element: <div data-testid="one-of-them" /> },
    ],
  })
  return { asked, done }
}

const lines = () => page.getByTestId('charter')
const waiting = () => page.getByTestId('pending-charter')
/** what an element says by now, for as long as it takes to say it */
const says = (what: { readonly element: () => Element }) =>
  expect.poll(() => what.element().textContent ?? '')
const there = () => expect.element(page.getByTestId('one-of-them')).toBeInTheDocument()

describe('the charters in force', () => {
  it('say how each of them stands, how much is in it and who goes by it', async () => {
    await page.viewport(1600, 900)
    await open({
      charters: [
        charter(1, { code: '记委〔2026〕7 号', uses: 5 }),
        charter(2, { revising: true }),
        charter(3, { upcoming: true }),
        charter(4, { withdrawn: true, revising: true, unit: OTHER }),
      ],
    })
    await expect.poll(() => lines().elements().length).toBe(4)
    const said = lines()
      .elements()
      .map((one) => one.textContent)
    expect(said[0]).toContain('记委〔2026〕7 号')
    expect(said[0]).toContain(m.charter_current())
    expect(said[0]).toMatch(/17.*5.*2026/u)
    expect(said[1]).toContain(m.dictionary_changedSince())
    expect(said[2]).toContain(m.charter_upcoming())
    // nobody goes by it any more, whatever else there is to say of it
    expect(said[3]).toContain(m.charter_withdrawn())
    expect(said[3]).not.toContain(m.dictionary_changedSince())
    expect(said[3]).toContain(OTHER.name)
    await expect.element(page.getByText(m.list_all({ count: 4 }))).toBeVisible()
  })

  it('stand with the newest on top, and the other way round once the day is pressed', async () => {
    const { asked } = await open({ charters: [charter(1), charter(2)] })
    const day = page.getByRole('columnheader', { name: m.charter_published() })
    await expect.element(day).toHaveAttribute('aria-sort', 'descending')
    await day.getByRole('button').click()
    await expect.element(day).toHaveAttribute('aria-sort', 'ascending')
    await expect.poll(() => lines().first().element().textContent).toContain('记录办法 2')
    expect(asked.at(-1)).toMatchObject({ order: 'oldest' })
    expect(addressNow()).toContain('order=oldest')
    await day.getByRole('button').click()
    await expect.poll(addressNow).not.toContain('order')
  })

  it('say over the list that something waits, and lead to it', async () => {
    await open({ charters: [charter(1)], pending: [file(1), file(2, { state: 'reading' })] })
    const notice = page.getByTestId('pending-notice')
    await says(notice).toContain(m.pending_waits({ count: 2 }))
    await notice.getByRole('button').click()
    await expect.poll(() => waiting().elements().length).toBe(2)
    expect(addressNow()).toContain('at=pending')
    expect(notice.elements()).toHaveLength(0)
  })

  it('say nothing of files that are still being read and wait for nobody', async () => {
    await open({ charters: [charter(1)], pending: [file(1, { state: 'waiting' })] })
    await expect.poll(() => lines().elements().length).toBe(1)
    expect(page.getByTestId('pending-notice').elements()).toHaveLength(0)
  })

  it('are none yet, and are brought in from there', async () => {
    await open()
    const empty = page.getByTestId('charters-empty')
    await says(empty).toContain(m.library_none())
    await empty.getByRole('button').click()
    await expect.element(page.getByRole('dialog', { name: m.import_title() })).toBeVisible()
  })

  it('offer nothing to somebody who keeps none', async () => {
    await open({ units: [] })
    await expect.element(page.getByTestId('charters-empty')).toBeVisible()
    expect(page.getByTestId('charters-empty').getByRole('button').elements()).toHaveLength(0)
    expect(page.getByTestId('charter-import-open').elements()).toHaveLength(0)
  })
})

describe('words that are looked for in all of them', () => {
  const hit = (at: number, label: string, words: string) => ({
    id: idOf('9000', at),
    label,
    path: label,
    seat: null,
    origin: 'file' as const,
    topic: '',
    words,
  })

  it('are shown in the clauses they stand in, and a press opens the charter there', async () => {
    const { asked } = await open({
      charters: [charter(1)],
      found: [
        {
          id: idOf('8000', 1),
          title: '记录办法 1',
          code: null,
          unit: UNIT,
          withdrawn: false,
          many: 7,
          clauses: [hit(1, '第四条', '寝室每周检查，按学期计算平均分。')],
        },
      ],
    })
    await page.getByRole('searchbox').fill('平均分 寝室')
    const clause = page.getByTestId('found-clause')
    await says(clause).toContain('第四条')
    const marked = [...clause.element().querySelectorAll('mark')].map((one) => one.textContent)
    expect(marked).toEqual(['寝室', '平均分'])
    expect(asked.at(-1)).toMatchObject({ q: '平均分 寝室' })
    await expect.element(page.getByText(m.found_clauses({ charters: 1, clauses: 7 }))).toBeVisible()
    await expect.element(page.getByText(m.found_rest({ count: 6 }))).toBeVisible()
    await clause.click()
    await there()
    const address = decodeURIComponent(addressNow())
    expect(address).toContain(`clause=${idOf('9000', 1)}`)
    expect(address).toMatch(/find=平均分[ +]寝室/u)
  })

  it('are in none of them, and that is said', async () => {
    await open({ charters: [charter(1)], search: '?search=停车' })
    await expect.element(page.getByText(m.library_noMatch())).toBeVisible()
  })
})

describe('a file that waits', () => {
  const pending = async (one: Partial<PendingCharter>, more: object = {}) => {
    const given = await open({ pending: [file(1, one)], search: '?at=pending', more })
    await expect.element(waiting()).toBeVisible()
    return given
  }

  it('says how far it has been read', async () => {
    await pending({ state: 'reading', pagesRead: 4, pagesTotal: 12 })
    const way = waiting().getByRole('progressbar')
    await expect.element(way).toHaveAttribute('aria-valuenow', '4')
    await expect.element(way).toHaveAttribute('aria-valuemax', '12')
    await says(waiting()).toContain(m.pending_reading({ done: 5, of: 12 }))
    expect(waiting().getByRole('link').elements()).toHaveLength(0)
  })

  it('is looked over where something is not sure, and otherwise goes on to be published', async () => {
    await pending({ doubts: 3 })
    await says(waiting()).toContain(m.left_doubts({ count: 3 }))
    await waiting().getByRole('button', { name: m.act_look() }).click()
    await there()
  })

  it('opens wherever its line is pressed', async () => {
    await pending({})
    await expect.element(waiting().getByRole('button', { name: m.act_lookPublish() })).toBeVisible()
    await waiting().getByText(m.state_unpublished()).click()
    await there()
  })

  it('is asked for its password there, and says that one was wrong', async () => {
    const { done } = await pending({ state: 'locked', reason: 'wrong-password' })
    await says(waiting()).toContain(m.locked_wrong())
    await waiting().getByRole('button', { name: m.act_password() }).click()
    await page.getByLabelText(m.locked_password()).fill('open sesame')
    await page.getByRole('button', { name: m.locked_go() }).click()
    await expect.poll(() => done).toEqual([['unlock', { password: 'open sesame' }]])
    // what is asked over the line is no press on the line
    expect(page.getByTestId('one-of-them').elements()).toHaveLength(0)
  })

  it('is what is there already, and leads to that or goes', async () => {
    const likely = { id: idOf('8000', 7), title: '记录办法 7', how: 'same', kept: true } as const
    const { done } = await pending({ likely })
    await says(waiting()).toContain(m.likely_same())
    await waiting().getByRole('button', { name: m.act_drop() }).click()
    await expect.poll(() => done).toEqual([['drop', idOf('8100', 1)]])
    await expect.element(page.getByText(m.pending_none())).toBeVisible()
  })

  it('may be the next edition of what is there, which somebody has to say', async () => {
    const likely = { id: idOf('8000', 7), title: '记录办法 7', how: 'later', kept: true } as const
    const { done } = await pending({ likely })
    await says(waiting()).toContain(m.likely_later({ title: '记录办法 7' }))
    await waiting().getByRole('button', { name: m.act_asEdition() }).click()
    await expect.poll(() => done).toEqual([['decide', { as: 'edition' }]])
  })

  it('is read again where it could not be read for no reason of its own', async () => {
    const { done } = await pending({ state: 'unreadable', reason: 'gave-up:busy' })
    await waiting().getByRole('button', { name: m.act_readAgain() }).click()
    await expect.poll(() => done).toEqual([['again', { charterId: idOf('8100', 1) }]])
  })
})

describe('files that are brought in', () => {
  let unregister = () => {}
  let send: () => Promise<void> = () => Promise.resolve()
  beforeEach(() => {
    send = () => Promise.resolve()
    unregister = registerUploadDriver({ driver: 'browser-suite', upload: () => send() })
  })
  afterEach(() => unregister())

  const files = (...names: readonly string[]) => names.map((name) => new File(['x'], name))
  const dialog = () => page.getByRole('dialog', { name: m.import_title() })
  const choose = async (...names: readonly string[]) => {
    await expect.element(dialog()).toBeVisible()
    const input = dialog().element().querySelector<HTMLInputElement>('input[type="file"]')!
    await userEvent.upload(input, files(...names))
  }
  const go = () => page.getByTestId('charter-import')

  it('are chosen first, one taken out again, and sent for one unit together', async () => {
    const { done } = await open({
      charters: [charter(1)],
      units: [
        { ...UNIT, parentId: null, depth: 0 },
        { ...OTHER, parentId: UNIT.id, depth: 1 },
      ],
    })
    await page.getByTestId('charter-import-open').click()
    await expect.element(go()).toBeDisabled()
    await choose('甲.pdf', '乙.docx', '丙.txt')
    await dialog()
      .getByRole('button', { name: m.import_dropFile({ name: '乙.docx' }) })
      .click()
    await says(go()).toContain(m.import_many({ count: 2 }))
    expect(done).toEqual([])
    await go().click()
    // the page goes on to where they are followed
    await expect.poll(addressNow).toContain('at=pending')
    await expect
      .poll(() => done.filter(([what]) => what === 'import').map(([, payload]) => payload))
      .toEqual([
        { reservationId: '甲.pdf', orgNodeId: UNIT.id },
        { reservationId: '丙.txt', orgNodeId: UNIT.id },
      ])
    await expect.poll(() => waiting().elements().length).toBe(2)
  })

  it('stand on top while they are on their way, and are sent once more where that broke off', async () => {
    send = () => Promise.reject(new Error('the network is gone'))
    const { done } = await open({ pending: [file(1)], search: '?at=pending' })
    await page.getByTestId('charter-import-open').click()
    await choose('甲.pdf')
    await go().click()
    await expect.poll(() => waiting().elements().length).toBe(2)
    const first = waiting().first()
    await says(first).toContain('甲.pdf')
    await says(first).toContain(m.upload_failed())
    send = () => Promise.resolve()
    await first.getByRole('button', { name: m.act_tryAgain() }).click()
    await expect.poll(() => done.some(([what]) => what === 'import')).toBe(true)
  })

  it('take the place of one nobody could read', async () => {
    const { done } = await open({
      pending: [file(1, { state: 'unreadable', reason: 'kind:old-office', fileName: '通知.doc' })],
      search: '?at=pending',
    })
    await says(waiting()).toContain(m.unreadable_oldOffice({ ending: '.docx' }))
    await userEvent.upload(page.getByTestId('another-file'), files('通知.docx'))
    await expect.poll(() => done.map(([what]) => what)).toEqual(['prepare', 'import', 'drop'])
    expect(done.at(-1)).toEqual(['drop', idOf('8100', 1)])
  })

  it('may be let go anywhere on the page, and wait in the window to be sent', async () => {
    await open({ charters: [charter(1)] })
    await expect.poll(() => lines().elements().length).toBe(1)
    const brings = new DataTransfer()
    for (const one of files('甲.pdf', '乙.pdf', '丙.pdf')) brings.items.add(one)
    const say = (type: string) =>
      lines()
        .first()
        .element()
        .dispatchEvent(
          new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: brings }),
        )
    say('dragenter')
    await says(page.getByTestId('drop-over')).toContain(m.import_letGoMany({ count: 3 }))
    say('drop')
    await says(go()).toContain(m.import_many({ count: 3 }))
    expect(page.getByTestId('drop-over').elements()).toHaveLength(0)
  })
})

describe('the library in the hand', () => {
  beforeEach(() => page.viewport(393, 852))

  it('says a line of facts of each, with what waits over them', async () => {
    await open({
      charters: [
        charter(1, { code: '记委〔2026〕7 号' }),
        charter(2),
        charter(3, { revising: true }),
      ],
      pending: [file(1)],
    })
    await expect.poll(() => lines().elements().length).toBe(3)
    const said = lines()
      .elements()
      .map((one) => one.textContent)
    const count = m.clauses_many({ count: 17 })
    expect(said[0]).toContain(m.charter_facts({ state: m.charter_current(), clauses: count }))
    expect(said[0]).toContain('记委〔2026〕7 号')
    expect(said[1]).toContain(UNIT.name)
    expect(said[2]).toContain(m.dictionary_changedSince())
    await page.getByTestId('pending-notice').click()
    await expect.poll(() => waiting().elements().length).toBe(1)
    // a page of its own, with the way back to the list
    await page.getByRole('link', { name: m.library_back() }).click()
    await expect.poll(() => lines().elements().length).toBe(3)
  })

  it('has a field to search in once it is asked for', async () => {
    const { asked } = await open({ charters: [charter(1)] })
    await expect.poll(() => lines().elements().length).toBe(1)
    expect(page.getByRole('searchbox').elements()).toHaveLength(0)
    await page.getByRole('button', { name: m.library_search() }).click()
    const field = page.getByRole('searchbox')
    await expect.element(field).toHaveFocus()
    await field.fill('寝室')
    await expect.poll(() => asked.at(-1)).toMatchObject({ q: '寝室' })
    await page.getByRole('button', { name: m.library_search() }).click()
    await expect.poll(addressNow).not.toContain('search')
  })

  it('has a key for what cannot be done on the page of a file, and none for what can', async () => {
    const likely = { id: idOf('8000', 7), title: '记录办法 7', how: 'same', kept: true } as const
    await open({ pending: [file(1), file(2, { likely })], search: '?at=pending' })
    await expect.poll(() => waiting().elements().length).toBe(2)
    expect(waiting().first().getByRole('button').elements()).toHaveLength(0)
    await expect.element(waiting().nth(1).getByRole('button', { name: m.act_drop() })).toBeVisible()
    await waiting().first().getByRole('link').click()
    await there()
  })
})

describe('what the library refuses', () => {
  it('is said in words, and the file stays where it was', async () => {
    await open({
      pending: [file(1, { state: 'locked' })],
      search: '?at=pending',
      more: { unlockCharter: () => Effect.fail(apiError('ASSESSMENT_CHARTER_NOT_FOUND')) },
    })
    await waiting().getByRole('button', { name: m.act_password() }).click()
    await page.getByLabelText(m.locked_password()).fill('x')
    await page.getByRole('button', { name: m.locked_go() }).click()
    await expect.element(page.getByText(m.refused_notFound())).toBeVisible()
    await says(waiting()).toContain(m.way_locked())
  })
})
