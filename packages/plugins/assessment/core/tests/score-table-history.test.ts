import { describe, expect, it } from 'vitest'
import { labelled, priced, withOptions } from '../src/client/items/table/edits.ts'
import {
  changedTo,
  openedWith,
  redone,
  undone,
  type Desk,
} from '../src/client/items/table/history.ts'
import type { ScoreTable } from '../src/scoring/score-table.ts'

// The way back through what was done to a score table.

const table: ScoreTable = {
  axes: [
    {
      key: 'post',
      title: 'Post',
      options: [
        { value: 'chair', label: 'Chair' },
        { value: 'member', label: 'Member' },
      ],
    },
  ],
  amounts: [['8'], ['5']],
}

/** what is typed into one amount, a letter at a time */
const typed = (desk: Desk, row: number, words: string): Desk =>
  [...words].reduce(
    (at, _, letter) =>
      changedTo(at, priced(at.now, row, 0, words.slice(0, letter + 1)), `${row}:0`),
    desk,
  )

describe('taking back what was done to a table', () => {
  it('takes a cell back whole, and every other change one at a time', () => {
    const first = typed(openedWith(table), 0, '12.5')
    const second = typed(first, 1, '7')
    const third = changedTo(second, withOptions(second.now, 0, 2))
    expect(third.now.amounts).toEqual([['12.5'], ['7'], ['']])
    const back = undone(third)
    expect(back.now.amounts).toEqual([['12.5'], ['7']])
    expect(undone(back).now.amounts).toEqual([['12.5'], ['5']])
    expect(undone(undone(back)).now).toBe(table)
    // and there is nothing before the table that was opened
    const opened = undone(undone(back))
    expect(undone(opened)).toBe(opened)
  })

  it('goes forward again until something else is done', () => {
    const changed = typed(openedWith(table), 0, '9')
    const back = undone(changed)
    expect(redone(back).now.amounts).toEqual([['9'], ['5']])
    const elsewhere = changedTo(back, labelled(back.now, 0, 0, 'President'))
    expect(redone(elsewhere)).toBe(elsewhere)
  })

  it('begins a new step in a cell that was left and taken back', () => {
    const once = typed(openedWith(table), 0, '9')
    const again = typed(redone(undone(once)), 0, '3')
    expect(undone(again).now.amounts).toEqual([['9'], ['5']])
  })

  it('is no step where nothing changed', () => {
    const desk = openedWith(table)
    expect(changedTo(desk, desk.now)).toBe(desk)
  })
})
