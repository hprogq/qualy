'use client'

import { type RefObject, useEffect, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'

import { tokens } from '../theme/tokens.stylex.ts'
import {
  COLUMN_LEAST,
  COLUMN_MOST,
  columnProperty,
  keepColumnWidths,
  letColumnWidthGo,
  spareProperty,
} from '../lib/column-widths.ts'

// The edge of a column, which a reader moves: by hand, by the arrows, and by a
// double press to as wide as what stands in it. The others stay as wide as
// they are, so nothing moves but what lies after the edge.
//
// In a table that shares its room out among its columns all of them are kept
// as they stood once one was moved. In one whose columns are as wide as what
// they hold (`own` widths), only the one that was moved is kept, and a double
// press lets it go again.

const styles = stylex.create({
  edge: {
    position: 'absolute',
    insetBlock: 0,
    zIndex: 1,
    width: 9,
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    outline: 'none',
    cursor: 'col-resize',
    touchAction: 'none',
  },
  // over the line between the two, and a little more of its own side
  end: { insetInlineEnd: 0 },
  start: { insetInlineStart: 0 },
  rule: {
    position: 'absolute',
    insetBlock: 8,
    width: 2,
    borderRadius: 1,
    backgroundColor: tokens.foreground,
    opacity: {
      default: 0,
      [stylex.when.ancestor(':hover')]: 0.35,
      [stylex.when.ancestor(':focus-visible')]: 0.8,
    },
    transitionProperty: 'opacity',
    transitionDuration: '140ms',
  },
  ruleEnd: { insetInlineEnd: 0 },
  ruleStart: { insetInlineStart: 0 },
  held: { opacity: 0.8 },
})

const STEP = 16
const px = (width: number) => `${String(width)}px`

/** every column as wide as it stands now, by its name */
const standing = (table: HTMLTableElement): Record<string, number> =>
  Object.fromEntries(
    [...table.querySelectorAll<HTMLElement>('thead [data-column]')].map((head) => [
      head.dataset['column']!,
      Math.round(head.getBoundingClientRect().width),
    ]),
  )

/**
 * How wide a column has to be for nothing in it to be cut: its cells and its
 * name are laid out once more where nobody sees them, in a table that gives a
 * column what it asks for.
 */
const roomOf = (table: HTMLTableElement, column: string): number | null => {
  const named = `="${CSS.escape(column)}"]`
  const cells = [...table.querySelectorAll<HTMLElement>(`[data-of${named}`)]
  const head = table.querySelector<HTMLElement>(`thead [data-column${named}`)
  if (cells.length === 0 || head === null) return null
  const copies = cells.map((cell) => cell.cloneNode(true) as HTMLElement)
  // what is said of all its rows under the name is cut before a column grows for it
  const name = head.cloneNode(false) as HTMLElement
  if (head.firstElementChild !== null) name.append(head.firstElementChild.cloneNode(true))
  const trial = document.createElement('table')
  trial.inert = true
  trial.style.cssText =
    'position:absolute;visibility:hidden;width:max-content;table-layout:auto;border-spacing:0'
  for (const copy of [name, ...copies]) {
    copy.style.width = 'auto'
    trial.insertRow().append(copy)
  }
  table.after(trial)
  const width = trial.getBoundingClientRect().width
  trial.remove()
  return Math.ceil(width) + 1
}

export function ColumnEdge({
  table,
  own,
  column,
  side,
  label,
  hint,
  alone = false,
}: {
  table: string
  own: RefObject<HTMLTableElement | null>
  column: string
  /** which side of the column it is */
  side: 'start' | 'end'
  /** its spoken name */
  label: string
  /** what can be done with it */
  hint: string
  /** every column of the table is as wide as what it holds, but for those that were moved */
  alone?: boolean
}) {
  const [held, setHeld] = useState(false)
  const edge = useRef<HTMLButtonElement | null>(null)
  // said to whoever moves it by ear, and written where it is said: how wide a
  // column stands is the table's to work out, and nothing is drawn from it here.
  // After the commit: the table is known to itself only then
  useEffect(() => {
    const [button, element] = [edge.current, own.current]
    if (button === null || element === null) return
    const say = () => {
      const width = standing(element)[column]
      if (width !== undefined) button.setAttribute('aria-valuenow', String(width))
    }
    say()
    const watch = new ResizeObserver(say)
    const head = element.querySelector(`thead [data-column="${CSS.escape(column)}"]`)
    if (head !== null) watch.observe(head)
    return () => watch.disconnect()
  }, [own, column])
  const grab = useRef<{
    readonly x: number
    readonly widths: Record<string, number>
    width: number
    moved: boolean
  } | null>(null)
  const within = (width: number) => Math.round(Math.min(COLUMN_MOST, Math.max(COLUMN_LEAST, width)))
  /** keeps this one as wide as asked, and the others as they stand */
  const keep = (width: number) => {
    if (own.current === null) return
    keepColumnWidths(table, {
      ...(alone ? {} : standing(own.current)),
      [column]: within(width),
    })
  }
  const release = (keeps: boolean) => {
    const from = grab.current
    grab.current = null
    setHeld(false)
    const element = own.current
    if (from === null || element === null) return
    if (keeps && from.moved)
      keepColumnWidths(table, { ...(alone ? {} : from.widths), [column]: from.width })
    for (const key of Object.keys(from.widths))
      element.style.removeProperty(columnProperty(table, key))
    element.style.removeProperty(spareProperty(table))
  }
  /** as wide as the longest of what is on the page */
  const fit = () => {
    if (alone) return letColumnWidthGo(table, column)
    const width = own.current === null ? null : roomOf(own.current, column)
    if (width !== null) keep(width)
  }
  return (
    <button
      ref={edge}
      type="button"
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={COLUMN_LEAST}
      aria-valuemax={COLUMN_MOST}
      data-hint={hint}
      data-hint-late=""
      data-testid="column-edge"
      onPointerDown={(event) => {
        const element = own.current
        if (event.button !== 0 || element === null) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        const widths = standing(element)
        grab.current = {
          x: event.clientX,
          widths,
          width: widths[column] ?? COLUMN_LEAST,
          moved: false,
        }
        setHeld(true)
      }}
      onPointerMove={(event) => {
        const from = grab.current
        const element = own.current
        if (from === null || element === null) return
        const by = (event.clientX - from.x) * (side === 'end' ? 1 : -1)
        if (!from.moved) {
          if (Math.abs(by) < 2) return
          from.moved = true
          if (!alone) {
            for (const [key, width] of Object.entries(from.widths))
              element.style.setProperty(columnProperty(table, key), px(width))
            element.style.setProperty(spareProperty(table), 'auto')
          }
        }
        from.width = within((from.widths[column] ?? COLUMN_LEAST) + by)
        element.style.setProperty(columnProperty(table, column), px(from.width))
      }}
      onPointerUp={() => release(true)}
      onPointerCancel={() => release(false)}
      onLostPointerCapture={() => release(false)}
      onDoubleClick={fit}
      onKeyDown={(event) => {
        const element = own.current
        const step = event.key === 'ArrowRight' ? STEP : event.key === 'ArrowLeft' ? -STEP : 0
        if (event.key === 'Enter') {
          event.preventDefault()
          fit()
        }
        if (step === 0 || element === null) return
        event.preventDefault()
        keep((standing(element)[column] ?? COLUMN_LEAST) + step)
      }}
      {...stylex.props(styles.edge, styles[side], stylex.defaultMarker())}
    >
      <span
        aria-hidden
        {...stylex.props(
          styles.rule,
          side === 'end' ? styles.ruleEnd : styles.ruleStart,
          held && styles.held,
        )}
      />
    </button>
  )
}
