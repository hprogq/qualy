import { type MouseEvent, type PointerEvent, useEffect, useRef, useState } from 'react'
import type { Cells } from '../../../dictionaries/columns.ts'
import { write } from '../sheet/state.ts'
import { type Block, nextLine, one, partsOfBlock } from './choice.ts'
import { drawnOn } from './commands.ts'
import { HEAD, NUMBERS } from './measures.ts'
import type { Cursor } from './use-cursor.ts'

// The grid by hand: a press chooses a cell, a pull a block of them, and a pull
// at the corner of a block writes on what it says. A number stands for its
// whole row and a head for its whole column.

type Drag =
  | { readonly what: 'cells' | 'rows' | 'columns' }
  | { readonly what: 'draw'; readonly block: Block }

/** what was pressed, by what it says of itself */
interface Pressed {
  readonly line: number
  readonly head: number | null
  readonly cell: number | null
  readonly number: boolean
  readonly handle: boolean
}

const pressedOn = (target: Element): Pressed | null => {
  const on = (name: string) => target.closest<HTMLElement>(`[data-${name}]`)
  const [head, cell, number, handle] = [on('head'), on('cell'), on('number'), on('handle')]
  if (head === null && cell === null && number === null && handle === null) return null
  return {
    line: Number(on('line')?.dataset['line'] ?? -1),
    head: head === null ? null : Number(head.dataset['head']),
    cell: cell === null ? null : Number(cell.dataset['cell']),
    number: number !== null,
    handle: handle !== null,
  }
}

/** what drawing a block on would write, and how far the block goes then */
export interface Drawn {
  readonly cells: ReadonlyMap<string, Cells>
  readonly top: number
  readonly bottom: number
  /** how many rows are written in */
  readonly many: number
  /** the line the hand is at */
  readonly line: number
}

export const useHand = (cursor: Cursor, main: string) => {
  const { seat, own, sheet, lines, heights, acts, choice, block, rowAt, spotAt, choose } = cursor
  const { columns } = sheet
  const drag = useRef<Drag | null>(null)
  const pointer = useRef<{ readonly x: number; readonly y: number } | null>(null)
  const [drawing, setDrawing] = useState<number | null>(null)

  const columnUnder = (x: number): number => {
    const heads = [...(own.current?.querySelectorAll<HTMLElement>('[data-head]') ?? [])]
    const over = (head: HTMLElement) => {
      const { left, right } = head.getBoundingClientRect()
      return x >= left && x < right
    }
    // the one that stays lies over the others
    const stuck = heads.findIndex((head) => head.dataset['column'] === main)
    if (stuck !== -1 && over(heads[stuck]!)) return stuck
    const at = heads.findIndex(over)
    if (at !== -1) return at
    return x < (heads[0]?.getBoundingClientRect().left ?? 0) ? 0 : heads.length - 1
  }
  const lineUnder = (y: number): number => {
    const node = seat.current
    if (node === null) return 0
    return heights.at(y - node.getBoundingClientRect().top + node.scrollTop - HEAD)
  }

  const drawnTo = (from: Block, line: number | null): Drawn | null => {
    if (line === null || (line >= from.top && line <= from.bottom)) return null
    const up = line < from.top
    const rest = up
      ? { ...from, top: line, bottom: from.top - 1 }
      : { ...from, top: from.bottom + 1, bottom: line }
    const source = partsOfBlock(from, lines, columns)
    const over = partsOfBlock(rest, lines, columns)
    return {
      cells: drawnOn(source.rows, over.rows, source.columns, up),
      top: Math.min(from.top, line),
      bottom: Math.max(from.bottom, line),
      many: over.rows.length,
      line,
    }
  }

  /** what the hand has come to while it is held down */
  const follow = () => {
    const [held, at] = [drag.current, pointer.current]
    if (held === null || at === null) return
    const line = lineUnder(at.y)
    const row = rowAt(line)
    if (held.what === 'draw') {
      if (row !== undefined) setDrawing(line)
      return
    }
    if (choice === null) return
    const column = columns[columnUnder(at.x)]
    const spot =
      held.what === 'columns'
        ? column && { row: choice.to.row, column: column.key }
        : held.what === 'rows'
          ? row && { row: row.key, column: choice.to.column }
          : row && column && { row: row.key, column: column.key }
    if (!spot || (spot.row === choice.to.row && spot.column === choice.to.column)) return
    choose({ ...choice, to: spot })
  }
  // at the edge of what is in sight the rest comes by for as long as the hand is held there
  const following = useRef(follow)
  following.current = follow
  const turning = useRef(0)
  const turn = () => {
    const [node, at] = [seat.current, pointer.current]
    if (drag.current === null || node === null || at === null) return
    const { top, bottom, left, right } = node.getBoundingClientRect()
    const past = (low: number, high: number, place: number) => {
      const over = place < low ? place - low : place > high ? place - high : 0
      return Math.max(-24, Math.min(24, over / 2))
    }
    const down = past(top + HEAD, bottom - 24, at.y)
    const across = drag.current.what === 'cells' ? past(left + NUMBERS, right - 16, at.x) : 0
    node.scrollTop += down
    node.scrollLeft += across
    if (down !== 0 || across !== 0) following.current()
    turning.current = requestAnimationFrame(turn)
  }
  /** the hand has let go of what it held */
  const letGo = () => {
    const held = drag.current
    drag.current = null
    cancelAnimationFrame(turning.current)
    setDrawing(null)
    if (held?.what !== 'draw') return
    const drawn = drawnTo(held.block, drawing)
    if (drawn === null) return
    acts?.act((before) => write(before, drawn.cells))
    const from = spotAt(drawn.top, held.block.left)
    const to = spotAt(drawn.bottom, held.block.right)
    if (from !== null && to !== null) choose({ from, to })
  }
  const lettingGo = useRef(letGo)
  lettingGo.current = letGo
  // the hand is followed wherever it goes from where it was put down. It is not
  // caught by the grid for that: a second press would then be one on the grid,
  // and on none of its cells
  const pulling = useRef<AbortController | null>(null)
  const pull = (at: { readonly x: number; readonly y: number }) => {
    const stop = new AbortController()
    pulling.current?.abort()
    pulling.current = stop
    pointer.current = at
    const { signal } = stop
    window.addEventListener(
      'pointermove',
      ({ clientX, clientY }) => {
        pointer.current = { x: clientX, y: clientY }
        following.current()
      },
      { signal },
    )
    const end = () => {
      stop.abort()
      lettingGo.current()
    }
    window.addEventListener('pointerup', end, { signal })
    window.addEventListener('pointercancel', end, { signal })
    cancelAnimationFrame(turning.current)
    turning.current = requestAnimationFrame(turn)
  }
  useEffect(
    () => () => {
      pulling.current?.abort()
      cancelAnimationFrame(turning.current)
    },
    [],
  )

  /** chooses what was pressed; whether there is anything to be pulled from there */
  const press = ({ line, head, cell, number, handle }: Pressed, more: boolean): Drag | null => {
    if (handle && block !== null) return { what: 'draw', block }
    const before = more ? choice : null
    if (head !== null) {
      const [first, last] = [nextLine(lines, -1, 1), nextLine(lines, lines.length, -1)]
      const from = first === null ? null : spotAt(first, head)
      const to = last === null ? null : spotAt(last, head)
      if (from === null || to === null) return null
      choose({ from: before?.from ?? from, to, whole: 'columns' })
      return { what: 'columns' }
    }
    const spot = spotAt(line, cell ?? 0)
    if (spot === null) return null
    if (number) {
      const to = { ...spot, column: columns.at(-1)!.key }
      choose({ from: before?.from ?? spot, to, whole: 'rows' })
      return { what: 'rows' }
    }
    choose(before === null ? one(spot) : { from: before.from, to: spot })
    if (
      before === null &&
      acts !== undefined &&
      rowAt(line)?.offered?.[spot.column] !== undefined
    ) {
      cursor.hangOffer(line, cell ?? 0)
      return null
    }
    return { what: 'cells' }
  }
  const leave = () => {
    cursor.settle()
    cursor.setHanging(null)
    cursor.focus()
  }

  return {
    drawn: drawing === null || block === null ? null : drawnTo(block, drawing),
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      const { target } = event
      if (event.button !== 0 || !(target instanceof Element)) return
      if (target.closest('button, input, textarea, [role="separator"]') !== null) return
      const pressed = pressedOn(target)
      // a finger scrolls, and chooses with a tap
      if (pressed === null || event.pointerType === 'touch') return
      event.preventDefault()
      leave()
      drag.current = press(pressed, event.shiftKey)
      if (drag.current !== null) pull({ x: event.clientX, y: event.clientY })
    },
    onClick: (event: MouseEvent) => {
      const { target, nativeEvent } = event
      if (!(nativeEvent instanceof globalThis.PointerEvent)) return
      if (nativeEvent.pointerType !== 'touch' || !(target instanceof Element)) return
      const pressed = pressedOn(target)
      if (pressed === null || pressed.head !== null || pressed.handle) return
      leave()
      press(pressed, false)
    },
    onDoubleClick: (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest('[data-cell]') !== null) {
        cursor.open()
      }
    },
    onContextMenu: (event: MouseEvent) => {
      const [node, pressed] = [
        seat.current,
        event.target instanceof Element ? pressedOn(event.target) : null,
      ]
      const row = pressed === null ? undefined : rowAt(pressed.line)
      if (acts === undefined || node === null || pressed === null || row === undefined) return
      event.preventDefault()
      cursor.settle()
      // the rows that are chosen, where it is one of them; and that row alone where it is not
      const { line } = pressed
      const among =
        block !== null && choice?.whole !== 'columns' && line >= block.top && line <= block.bottom
      if (!among) {
        choose({
          from: { row: row.key, column: columns[0]!.key },
          to: { row: row.key, column: columns.at(-1)!.key },
          whole: 'rows',
        })
      }
      const { top, left } = node.getBoundingClientRect()
      cursor.setHanging({
        about: 'rows',
        rows: among ? partsOfBlock(block, lines, columns).rows : [row],
        seat: {
          top: event.clientY - top + node.scrollTop,
          left: event.clientX - left + node.scrollLeft,
          width: 1,
          height: 1,
        },
      })
    },
  }
}
