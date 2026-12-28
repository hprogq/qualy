import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { RoundSettingContext } from '@qualy/plugin-assessment/surfaces'
import RoundPoints from '../src/client/points/RoundPoints.tsx'
import { BATCH, point, questionServer, type QuestionServer } from './support/question.tsx'
import { apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// The points every claim of a round is judged by, as whoever runs it writes
// them down: one at a time, and each time the whole list as it was read.

const context: RoundSettingContext = {
  batch: { id: BATCH, name: '年度评价', people: 10 },
  editable: true,
  draw: ({ tools, children }) => (
    <section>
      <div data-testid="tools">{tools}</div>
      {children}
    </section>
  ),
}

const open = (server: QuestionServer, editable = true) =>
  renderScreen({
    client: fakeClient({
      app: { getManifest: () => Effect.succeed(emptyManifest()) },
      assessmentBasis: server.answers,
    }),
    route: '/',
    routes: [{ path: '/', element: <RoundPoints context={{ ...context, editable }} /> }],
  })

const FIRST = point(1, '证明须加盖出具单位公章。')
const SECOND = point(2, '没有写明日期的，以落款日期为准。', 'method')
const wish = ({ id, kind, text }: typeof FIRST) => ({ id, kind, text })

const rows = () => page.getByTestId('review-point')
const said = () =>
  rows()
    .elements()
    .map((row) => row.querySelector('p')?.textContent)
const form = () => page.getByTestId('point-form')

describe('the review points of a round', () => {
  it('begin with none, and the first is written down where they will stand', async () => {
    const server = questionServer()
    await open(server)
    await expect.element(page.getByText('还没有审核要点')).toBeVisible()
    await page.getByTestId('point-add').click()
    // the cursor is where the words go
    await userEvent.keyboard('外文材料须附译文。')
    await form().getByRole('radio', { name: '认定方法' }).click()
    await form().getByRole('button').last().click()
    await expect.poll(said).toEqual(['外文材料须附译文。'])
    await expect.element(form()).not.toBeInTheDocument()
    expect(server.sent).toEqual([
      {
        to: 'putRoundReviewPoints',
        payload: { token: null, points: [{ kind: 'method', text: '外文材料须附译文。' }] },
      },
    ])
  })

  it('are changed and taken away one at a time, with the list that was read', async () => {
    const server = questionServer({ round: [FIRST, SECOND] })
    await open(server)
    await page.getByRole('button', { name: '修改第 1 条' }).click()
    const field = form().getByRole('textbox')
    await expect.element(field).toHaveValue(FIRST.text)
    await field.fill('证明须加盖公章。')
    // and kept with the keys alone
    await userEvent.keyboard('{Control>}{Enter}{/Control}')
    await expect.poll(said).toEqual(['证明须加盖公章。', SECOND.text])
    await page.getByRole('button', { name: '删除第 2 条' }).click()
    const dialog = page.getByRole('alertdialog')
    await expect.element(dialog.getByText(SECOND.text)).toBeVisible()
    await dialog.getByRole('button', { name: '删除' }).click()
    await expect.poll(said).toEqual(['证明须加盖公章。'])
    const changed = { ...wish(FIRST), text: '证明须加盖公章。' }
    expect(server.sent.map(({ payload }) => payload)).toEqual([
      { token: 'list-0', points: [changed, wish(SECOND)] },
      { token: 'list-1', points: [changed] },
    ])
  })

  it('are put in another order by the keys as well as by the hand', async () => {
    const server = questionServer({ round: [FIRST, SECOND] })
    await open(server)
    const handle = page.getByRole('button', { name: '移动第 1 条' })
    await expect.element(handle).toBeVisible()
    ;(handle.element() as HTMLElement).focus()
    await userEvent.keyboard('{ArrowDown}')
    await expect.poll(said).toEqual([SECOND.text, FIRST.text])
    expect(server.sent.at(-1)!.payload).toEqual({
      token: 'list-0',
      points: [wish(SECOND), wish(FIRST)],
    })
  })

  it('keep what was written where somebody else was faster', async () => {
    const server = questionServer({ round: [FIRST] })
    server.instead.set(
      'putRoundReviewPoints',
      Effect.fail(apiError('ASSESSMENT_REVIEW_POINTS_CHANGED')),
    )
    await open(server)
    await page.getByTestId('point-add').click()
    await userEvent.keyboard('同一成果只能申报一次。')
    await form().getByRole('button').last().click()
    await expect.poll(() => server.sent).toHaveLength(1)
    await expect.element(form().getByRole('textbox')).toHaveValue('同一成果只能申报一次。')
    expect(said()).toEqual([FIRST.text])
  })

  it('are only read where the round cannot be changed', async () => {
    await open(questionServer({ round: [FIRST, SECOND] }), false)
    await expect.poll(said).toEqual([FIRST.text, SECOND.text])
    expect(page.getByRole('button').elements()).toHaveLength(0)
  })
})
