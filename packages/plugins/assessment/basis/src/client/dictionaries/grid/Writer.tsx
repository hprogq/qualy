import { type ClipboardEvent, useEffect, useLayoutEffect, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { noAutofill } from '@qualy/ui/autofill'
import { blockOf as pastedBlock } from '@qualy/ui/clipboard-table'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import type { Seat } from './acts.ts'
import { partsOfBlock } from './choice.ts'
import { type Pasted, pasted, textOf } from './commands.ts'
import { Picks } from './Picks.tsx'
import { sheetStyles as g } from './styles.ts'
import type { Cursor } from './use-cursor.ts'
import { emptied, useKeys } from './use-keys.ts'
import { picksOf } from './writing.ts'
import * as m from '#messages'

const styles = stylex.create({ window: { gap: 0, padding: 0, overflow: 'hidden' } })

/** no taller than this over its cell; longer words scroll in it */
const TALLEST = 220

/**
 * The one box everything is typed into. It waits unseen at the chosen cell and
 * is laid over it with the first letter, so that a letter that is put together
 * from several strokes is put together in the cell it goes into.
 */
export function Writer({
  cursor,
  name,
  main,
  whole,
}: {
  readonly cursor: Cursor
  /** what the grid is called, which the box says while no cell is chosen */
  readonly name: string
  /** the column the rows are known by */
  readonly main: string
  /** all of the list is in sight, and may be added to at its end */
  readonly whole: boolean
}) {
  const { seat, box, sheet, lines, places, acts, choice, block, writing } = cursor
  const { columns } = sheet
  const onKeyDown = useKeys(cursor)
  const target = writing ?? choice?.from ?? null
  const line = target === null ? undefined : places.get(target.row)
  const at = target === null ? -1 : columns.findIndex(({ key }) => key === target.column)
  const column = writing === null ? undefined : columns[at]
  const picks = writing === null || column === undefined ? null : picksOf(column, writing)

  const [over, setOver] = useState<Seat | null>(null)
  useLayoutEffect(() => {
    const [node, area] = [seat.current, box.current]
    if (node === null || area === null) return
    const cell = writing === null || line === undefined ? null : cursor.cellAt(line, at)
    const place = cell === null ? null : cursor.seatOf(cell)
    setOver((before) =>
      before?.top === place?.top && before?.left === place?.left && before?.width === place?.width
        ? before
        : place,
    )
    const px = (value: number) => `${String(value)}px`
    if (place === null) {
      // in sight, so that nothing scrolls to it, and nowhere in particular
      area.style.cssText = `top:${px(node.scrollTop + 60)};left:${px(node.scrollLeft + 60)}`
      return
    }
    area.style.cssText = `top:${px(place.top - 1)};left:${px(place.left - 1)};width:${px(place.width + 1)};min-height:${px(place.height + 1)}`
    const tall = Math.max(place.height + 1, area.scrollHeight + 4)
    area.style.height = px(Math.min(TALLEST, tall))
    // where the cell stands is asked for as the words in it change, and as the columns do
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [writing, line, at, columns])
  const opened = writing?.how === 'opened'
  useEffect(() => {
    if (!opened || box.current === null) return
    const end = box.current.value.length
    box.current.setSelectionRange(end, end)
  }, [opened, box])

  const copy = (event: ClipboardEvent) => {
    if (writing !== null || block === null) return
    const some = partsOfBlock(block, lines, columns)
    event.preventDefault()
    event.clipboardData.setData('text/plain', textOf(some.rows, some.columns))
  }
  const paste = (event: ClipboardEvent) => {
    if (writing !== null || block === null || acts === undefined) return
    event.preventDefault()
    const some = partsOfBlock(block, lines, columns)
    const rest = partsOfBlock({ ...block, bottom: lines.length - 1 }, lines, columns)
    const taken = pastedBlock(event.clipboardData)
    const done: Pasted[] = []
    acts.act((before) => {
      const next = pasted(before, {
        block: taken,
        rows: rest.rows,
        columns: some.columns,
        chosen: some.rows.length,
        nameOf: (number) => m.fields_new({ number }),
        adds: whole,
      })
      done.push(next)
      return next.sheet
    })
    const [{ keys, columns: into, left } = { keys: [], columns: [], left: 0 }] = done
    const [first, last, from, to] = [keys[0], keys.at(-1), into[0], into.at(-1)]
    if (first !== undefined && last !== undefined && from !== undefined && to !== undefined) {
      cursor.choose({ from: { row: first, column: from }, to: { row: last, column: to } })
    }
    if (left > 0) acts.onLeft(left)
  }

  return (
    <>
      <textarea
        ref={box}
        rows={1}
        tabIndex={choice === null ? -1 : 0}
        aria-label={
          line === undefined || at < 0
            ? name
            : m.rows_cell({
                row: cursor.rowAt(line)?.cells[main] || m.rows_unnamed(),
                column: columns[at]?.name ?? '',
              })
        }
        data-testid="dictionary-writing"
        {...noAutofill}
        spellCheck={false}
        readOnly={acts === undefined}
        inputMode={column?.kind === 'number' ? 'decimal' : 'text'}
        value={writing?.text ?? ''}
        onChange={(event) => {
          const text = event.target.value
          if (writing === null) {
            if (choice !== null) cursor.begin(choice.from, 'typed', text)
            return
          }
          // what is looked for among choices is a word of its own from then on
          const how = picks === null ? writing.how : 'typed'
          cursor.setWriting({ ...writing, text, how, at: 0 })
        }}
        onCompositionStart={() => {
          if (writing === null && choice !== null) cursor.begin(choice.from, 'typed', '')
        }}
        onKeyDown={onKeyDown}
        onCopy={copy}
        onCut={(event) => {
          copy(event)
          if (writing === null) emptied(cursor)
        }}
        onPaste={paste}
        onBlur={(event) => {
          // the window was left, and not the cell
          if (event.relatedTarget === null && !document.hasFocus()) return
          cursor.settle()
        }}
        {...stylex.props(g.editor, writing === null && g.waiting)}
      />
      {writing !== null && picks !== null && over !== null && (
        <Popover open trapFocus={false} onOpenChange={() => {}}>
          <PopoverTrigger asChild>
            <span aria-hidden style={over} {...stylex.props(g.seat)} />
          </PopoverTrigger>
          <PopoverContent
            align="start"
            aria-label={m.rows_picks()}
            width={Math.max(180, over.width)}
            xstyle={styles.window}
          >
            <Picks
              picks={picks}
              at={writing.at}
              value={
                (line === undefined ? undefined : cursor.rowAt(line))?.cells[writing.column] ?? ''
              }
              onPick={(value) => {
                cursor.settle(true, value)
                cursor.focus()
              }}
            />
          </PopoverContent>
        </Popover>
      )}
    </>
  )
}
