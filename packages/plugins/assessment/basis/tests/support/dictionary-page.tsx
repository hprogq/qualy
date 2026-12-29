import { Effect } from 'effect'
import { expect } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { PageLink } from '@qualy/web-runtime'
import DictionaryPage from '../../src/client/DictionaryPage.tsx'
import { COLUMNS, DICTIONARY, dictionaryServer, type DictionaryServer, row } from './dictionary.tsx'
import { emptyManifest, fakeClient, renderScreen } from './screen.tsx'

// One dictionary opened as whoever keeps it has it, and the hand in its grid.

export const openDictionary = (server: DictionaryServer, { search = '', more = {} } = {}) =>
  renderScreen({
    client: fakeClient({
      app: {
        getManifest: () =>
          Effect.succeed({
            ...emptyManifest(),
            pages: [
              { id: 'assessment-basis/dictionaries', path: '/library/dictionaries', layout: 'a' },
              {
                id: 'assessment-basis/dictionary',
                path: '/library/dictionaries/:dictionaryId',
                layout: 'a',
              },
            ],
          }),
      },
      assessmentBasis: { ...server.answers, ...more },
    }),
    route: `/library/dictionaries/${DICTIONARY}${search}`,
    routes: [
      {
        path: '/library/dictionaries/:dictionaryId',
        element: (
          <div style={{ display: 'flex', flexDirection: 'column', height: '100dvh' }}>
            <DictionaryPage />
          </div>
        ),
      },
      {
        path: '/library/dictionaries',
        element: (
          <div data-testid="dictionaries-page">
            <PageLink page="assessment-basis/dictionary" params={{ dictionaryId: DICTIONARY }}>
              back to it
            </PageLink>
          </div>
        ),
      },
    ],
  })

const ROWS = [
  row('示例培训中心', { aka: '示培', grade: '甲级', since: '2019', closed: 'false' }),
  row('远江技术学校', { grade: '乙级', since: '约两千', until: '2027.12.31' }),
  row('Harbour Skills', { aka: 'HS', grade: '甲级', closed: 'true' }),
]
/** three rows somebody published */
export const kept = (more: Partial<Parameters<typeof dictionaryServer>[0]> = {}) =>
  dictionaryServer({ published: [{ columns: COLUMNS, rows: ROWS, label: '首次发布' }], ...more })

export const lines = () => page.getByTestId('dictionary-row')
export const grid = () => page.getByTestId('dictionary-grid')
/** a cell by its line in the view, from 0, and by the key of its column */
export const cell = (line: number, column: string): HTMLElement =>
  grid()
    .element()
    .querySelector<HTMLElement>(`tr[data-line="${String(line)}"] > [data-of="${column}"]`)!
export const said = (line: number) =>
  [...lines().elements()]
    .find((one) => one.getAttribute('data-line') === String(line))
    ?.textContent?.replace(/^[\d,]+/u, '')
/** what is chosen: how many cells, and the first of them */
export const chosen = (): readonly [number, string | undefined] => {
  const all = [...grid().element().querySelectorAll('[aria-selected="true"]')]
  const [first] = all
  return [
    all.length,
    first && `${first.closest('tr')!.dataset['line']!} ${(first as HTMLElement).dataset['of']!}`,
  ]
}
export const choose = async (line: number, column: string) => {
  await expect.element(lines().first()).toBeVisible()
  await userEvent.click(cell(line, column))
  await expect.poll(chosen).toEqual([1, `${String(line)} ${column}`])
}
export const keys = (words: string) => userEvent.keyboard(words)
export const save = () => page.getByTestId('dictionary-save')
export const publish = () => page.getByTestId('dictionary-publish-open')
export const rail = (name: string) =>
  page.getByTestId('dictionary-rail').getByRole('button', { name: new RegExp(`^${name}`) })

/** pastes a table as it comes out of any sheet */
export const paste = (text: string) => {
  const data = new DataTransfer()
  data.setData('text/plain', text)
  page
    .getByTestId('dictionary-writing')
    .element()
    .dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    )
}
