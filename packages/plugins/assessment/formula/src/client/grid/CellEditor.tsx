import * as stylex from '@stylexjs/stylex'
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { noAutofill } from '@qualy/ui/autofill'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { workbenchStyles as w } from '../workbench/workbench-styles.ts'
import { gridStyles as g } from './grid-styles.ts'

// What a cell is written in with, laid over the cell while somebody does: a
// box where it is typed, a list under it where it is picked.

/** where the hand goes from a cell */
export type Move = 'up' | 'down' | 'left' | 'right' | 'next' | 'back' | 'enter' | 'enter-back'

const styles = stylex.create({
  trigger: { width: '100%', height: '100%' },
  chevron: { color: tokens.mutedForeground },
})

/** whether an arrow pressed in a box has nowhere left to go inside it */
const atItsEnd = (box: HTMLInputElement, key: string): boolean => {
  const { selectionStart: from, selectionEnd: until, value } = box
  if (from === 0 && until === value.length) return true
  return from === until && from === (key === 'ArrowLeft' ? 0 : value.length)
}

const MOVES: Readonly<Record<string, Move>> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
}

interface EditorProps {
  /** what the cell holds, as it is typed */
  readonly value: string
  readonly label: string
  readonly wrong: boolean
  readonly onWrite: (text: string) => void
  /** goes to another cell; false where there is none, and the key does what it always does */
  readonly onMove: (move: Move) => boolean
  /** puts back what the cell held as it was begun */
  readonly onGiveUp: () => void
  readonly onLeave: () => void
}

/** the keys both kinds answer to alike */
const travel = (event: KeyboardEvent, move: Move, onMove: EditorProps['onMove']) => {
  if (onMove(move)) event.preventDefault()
}

export function BoxEditor({
  value,
  label,
  wrong,
  numeric = false,
  day = false,
  after,
  mono = false,
  keeps = (text) => text,
  onWrite,
  onMove,
  onGiveUp,
  onLeave,
}: EditorProps & {
  readonly numeric?: boolean
  readonly day?: boolean
  /** the words begin where the cell's own do, behind a mark */
  readonly after?: 'mark' | 'handle' | undefined
  /** a word of the source */
  readonly mono?: boolean
  /** what the cell will hold of a text, in the spelling `value` is in */
  readonly keeps?: ((text: string) => string) | undefined
}) {
  const box = useRef<HTMLInputElement>(null)
  // What is typed is held here for as long as it is: a number is kept in the
  // one spelling its value has, and writing that back under the caret would
  // take the zero out of `1.0`.
  const [text, setText] = useState(value)
  const [sent, setSent] = useState(value)
  // something else than what is typed was put into the cell: a step taken
  // back, a paste
  if (value !== sent) {
    setSent(value)
    if (keeps(text) !== value) setText(value)
  }
  useLayoutEffect(() => {
    box.current?.focus({ preventScroll: true })
    box.current?.select()
  }, [])
  return (
    <span {...stylex.props(g.editor, wrong && g.editorWrong)}>
      <input
        ref={box}
        type="text"
        aria-label={label}
        aria-invalid={wrong || undefined}
        {...noAutofill}
        spellCheck={false}
        {...(numeric ? { inputMode: 'decimal' as const } : {})}
        {...(day ? { placeholder: 'YYYY-MM-DD' } : {})}
        value={text}
        onChange={(event) => {
          setText(event.target.value)
          onWrite(event.target.value)
        }}
        onBlur={(event) => {
          // the window was left, and not the cell
          if (event.relatedTarget === null && !document.hasFocus()) return
          onLeave()
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.altKey || event.metaKey || event.ctrlKey) {
            return
          }
          const { key, shiftKey } = event
          if (key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            onGiveUp()
          } else if (key === 'Enter') {
            event.preventDefault()
            onMove(shiftKey ? 'enter-back' : 'enter')
          } else if (key === 'Tab') travel(event, shiftKey ? 'back' : 'next', onMove)
          else if (key === 'ArrowUp' || key === 'ArrowDown') {
            event.preventDefault()
            onMove(MOVES[key]!)
          } else if (
            (key === 'ArrowLeft' || key === 'ArrowRight') &&
            !shiftKey &&
            atItsEnd(event.currentTarget, key)
          ) {
            travel(event, MOVES[key]!, onMove)
          }
        }}
        {...stylex.props(
          g.box,
          numeric && g.numeric,
          mono && [w.code, g.boxMono],
          after === 'mark' && g.boxMark,
          after === 'handle' && g.boxHandle,
        )}
      />
    </span>
  )
}

export function PickEditor({
  value,
  label,
  wrong,
  picks,
  pressed,
  onWrite,
  onMove,
  onGiveUp,
  onLeave,
}: EditorProps & {
  readonly picks: readonly { readonly value: string; readonly label: string }[]
  /** it was reached by a press, which is a press on its list */
  readonly pressed: boolean
}) {
  const seat = useRef<HTMLSpanElement>(null)
  const [listed, setListed] = useState(pressed)
  useLayoutEffect(() => {
    seat.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [])
  return (
    <span
      ref={seat}
      // asked on the way down: a list that is not up has no use for the arrows
      onKeyDownCapture={(event) => {
        if (listed || event.altKey || event.metaKey || event.ctrlKey) return
        const { key, shiftKey } = event
        const move = key === 'Tab' ? (shiftKey ? 'back' : 'next') : (MOVES[key] ?? undefined)
        if (move !== undefined) {
          if (!onMove(move) && key === 'Tab') return
          event.preventDefault()
          event.stopPropagation()
        } else if (key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          onGiveUp()
        } else if (key === 'Backspace' || key === 'Delete') {
          event.preventDefault()
          onWrite('')
        } else if (key.length === 1 && key !== ' ') {
          // the first of them that begins so
          const like = picks.find((one) => one.label.toLowerCase().startsWith(key.toLowerCase()))
          if (like !== undefined) onWrite(like.value)
        }
      }}
      onBlur={(event) => {
        if (event.relatedTarget === null && !document.hasFocus()) return
        const to = event.relatedTarget
        if (to instanceof Element && to.closest('[data-slot="select-content"]') !== null) return
        if (!event.currentTarget.contains(to)) onLeave()
      }}
      {...stylex.props(g.editor, wrong && g.editorWrong)}
    >
      <Select
        value={picks.some((one) => one.value === value) ? value : undefined}
        onValueChange={onWrite}
        defaultOpen={pressed}
        onOpenChange={setListed}
      >
        <SelectTrigger aria-label={label} quiet="cell" xstyle={styles.trigger}>
          <SelectValue placeholder={value} />
        </SelectTrigger>
        <SelectContent>
          {picks.map((one) => (
            <SelectItem key={one.value} value={one.value}>
              {one.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </span>
  )
}
