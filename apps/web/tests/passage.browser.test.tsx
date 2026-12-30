import { describe, expect, it } from 'vitest'
import { hasTable, linesOf, Passage } from '@qualy/ui/passage'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import '../src/app.css'

// Words somebody wrote, line for line, and the tables that are carried in them
// as rows of text.

const HEADED = [
  'Points go by the table.',
  '| Level | First | Second |',
  '| --- | :---: | ---: |',
  '| City | 1 | 0.8 |',
  '| Country | 3 | 2.5<br>or 2 |',
  'No more than one counts.',
].join('\n')

describe('a passage', () => {
  it('has its tables drawn, and the rest line for line', async () => {
    await render(
      <div data-testid="passage">
        <Passage text={HEADED} />
      </div>,
    )
    const passage = page.getByTestId('passage')
    await expect.element(passage.getByRole('columnheader', { name: 'Level' })).toBeVisible()
    const rows = passage.getByRole('row').elements()
    expect(rows.map((row) => [...row.children].map((cell) => cell.textContent))).toEqual([
      ['Level', 'First', 'Second'],
      ['City', '1', '0.8'],
      ['Country', '3', '2.5\nor 2'],
    ])
    expect(passage.element().textContent).not.toMatch(/\||---/)
    await expect.element(passage.getByText('Points go by the table.')).toBeVisible()
    await expect.element(passage.getByText('No more than one counts.')).toBeVisible()
  })

  it('takes rows without a head for rows, and fills up the short ones', async () => {
    await render(<Passage text={'| | Paper | Core |\n| First author | 5 |'} />)
    await expect.element(page.getByRole('table')).toBeVisible()
    expect(page.getByRole('columnheader').elements()).toHaveLength(0)
    expect(
      page
        .getByRole('row')
        .elements()
        .map((row) => row.children.length),
    ).toEqual([3, 3])
  })

  it('leaves a stroke in a sentence where it is', async () => {
    const said = 'Choose A | B, and\nleave the rest.'
    expect(hasTable(said)).toBe(false)
    expect(linesOf(said)).toBe(said)
    await render(<Passage text={said} />)
    await expect.element(page.getByText('Choose A | B, and leave the rest.')).toBeVisible()
    expect(page.getByRole('table').elements()).toHaveLength(0)
  })

  it('may be told in lines alone, with no strokes', () => {
    expect(linesOf(HEADED).split('\n')).toEqual([
      'Points go by the table.',
      'Level　First　Second',
      'City　1　0.8',
      'Country　3　2.5 or 2',
      'No more than one counts.',
    ])
  })
})
