import type { KeyboardEvent } from 'react'
import { nextLine, partsOfBlock } from './choice.ts'
import { filled, filledDown } from './commands.ts'
import type { Cursor } from './use-cursor.ts'
import { picksOf } from './writing.ts'

// The grid by its keys, as every sheet has them: letters write over a cell,
// Enter and F2 go on with it, and what holds for one cell holds for a block.

const ARROWS: Readonly<Record<string, readonly [down: number, across: number]>> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
}
/** as many lines as a turn of the page goes over */
const PAGE = 20

/** nothing stands in the chosen cells any more */
export const emptied = ({ block, lines, sheet, acts }: Cursor) => {
  if (block === null) return
  const some = partsOfBlock(block, lines, sheet.columns)
  acts?.act((before) => filled(before, some.rows, some.columns, ''))
}

export const useKeys = (cursor: Cursor) => {
  const { sheet, lines, block, acts, writing, rowAt, spotAt, move, goTo, settle } = cursor
  const { columns } = sheet

  const fillDown = () => {
    if (block === null) return
    const some = partsOfBlock(block, lines, columns)
    // one row by itself says what the one over it says
    const over = some.rows.length === 1 ? nextLine(lines, block.top, -1) : null
    const first = over === null ? [] : [rowAt(over)!]
    acts?.act((before) => filledDown(before, [...first, ...some.rows], some.columns))
  }
  const chooseAll = () => {
    const [first, last] = [nextLine(lines, -1, 1), nextLine(lines, lines.length, -1)]
    const from = first === null ? null : spotAt(first, 0)
    const to = last === null ? null : spotAt(last, columns.length - 1)
    if (from !== null && to !== null) cursor.choose({ from, to })
  }

  /** while a cell is written in */
  const onWriting = (event: KeyboardEvent<HTMLTextAreaElement>, now: typeof writing & {}) => {
    const { key, shiftKey, altKey } = event
    const stop = () => event.preventDefault()
    const column = columns.find((one) => one.key === now.column)
    const picks = column === undefined ? null : picksOf(column, now)
    if (key === 'Escape') {
      stop()
      event.stopPropagation()
      settle(false)
    } else if (key === 'Enter' && altKey) {
      stop()
      const area = event.currentTarget
      area.setRangeText('\n', area.selectionStart, area.selectionEnd, 'end')
      cursor.setWriting({ ...now, text: area.value })
    } else if (key === 'Enter') {
      stop()
      settle()
      move(shiftKey ? -1 : 1, 0)
    } else if (key === 'Tab') {
      stop()
      settle()
      move(0, shiftKey ? -1 : 1)
    } else if (picks !== null && (key === 'ArrowDown' || key === 'ArrowUp')) {
      stop()
      const at = now.at + (key === 'ArrowDown' ? 1 : -1)
      cursor.setWriting({ ...now, at: Math.min(picks.length - 1, Math.max(0, at)) })
    } else if (
      // what was only typed over is left as in any sheet; what was opened is walked through
      now.how === 'typed' &&
      ARROWS[key] !== undefined &&
      !event.metaKey &&
      !event.ctrlKey &&
      !shiftKey
    ) {
      stop()
      settle()
      move(...ARROWS[key])
    }
  }

  /** with ⌘ or Ctrl held */
  const onHeld = (event: KeyboardEvent) => {
    const { key, shiftKey } = event
    const letter = key.toLowerCase()
    const does =
      letter === 'z' && !shiftKey
        ? acts?.undo
        : letter === 'y' || letter === 'z'
          ? acts?.redo
          : letter === 'd'
            ? fillDown
            : letter === 'a'
              ? chooseAll
              : ARROWS[key] !== undefined && block !== null
                ? () => {
                    const [down, across] = ARROWS[key]!
                    move(down * lines.length, across * columns.length, shiftKey)
                  }
                : null
    if (does === null) return
    event.preventDefault()
    does?.()
  }

  return (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // the letters of a word that is still being put together are nobody's keys
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (writing !== null) return onWriting(event, writing)
    if (event.metaKey || event.ctrlKey) return onHeld(event)
    if (block === null || event.altKey) return
    const { key, shiftKey } = event
    const stop = () => event.preventDefault()
    const { line, column } = block.at
    if (ARROWS[key] !== undefined) {
      stop()
      move(...ARROWS[key], shiftKey)
    } else if (key === 'PageDown' || key === 'PageUp') {
      stop()
      move(key === 'PageDown' ? PAGE : -PAGE, 0, shiftKey)
    } else if (key === 'Home' || key === 'End') {
      stop()
      move(0, key === 'Home' ? -columns.length : columns.length, shiftKey)
    } else if (key === 'Tab') {
      const at = column + (shiftKey ? -1 : 1)
      if (columns[at] !== undefined) {
        stop()
        return goTo(line, at)
      }
      // past the last of a row to the first of the next, and out of the grid from its corners
      const next = nextLine(lines, line, shiftKey ? -1 : 1)
      if (next === null) return
      stop()
      goTo(next, shiftKey ? columns.length - 1 : 0)
    } else if (key === 'Enter' || key === 'F2') {
      stop()
      const offered = rowAt(line)?.offered?.[columns[column]?.key ?? '']
      if (offered !== undefined && acts !== undefined) cursor.hangOffer(line, column)
      else cursor.open()
    } else if (key === 'Backspace' || key === 'Delete') {
      stop()
      emptied(cursor)
    } else if (key === 'Escape') {
      stop()
      cursor.choose(null)
      cursor.seat.current?.focus({ preventScroll: true })
    }
  }
}
