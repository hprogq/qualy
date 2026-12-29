import { type KeyboardEvent, useLayoutEffect, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// Words of a clause while somebody writes on them, set as they are read and
// in the same place: nothing around them moves when it begins.

const styles = stylex.create({
  area: {
    display: 'block',
    width: '100%',
    boxSizing: 'border-box',
    margin: 0,
    padding: 0,
    borderWidth: 0,
    borderRadius: 3,
    font: 'inherit',
    lineHeight: 'inherit',
    letterSpacing: 'inherit',
    textAlign: 'inherit',
    color: 'inherit',
    backgroundColor: 'transparent',
    resize: 'none',
    overflow: 'hidden',
    outline: 'none',
    overflowWrap: 'anywhere',
    caretColor: tokens.foreground,
  },
})

export interface WriterKeys {
  /** cuts what is written at the caret */
  readonly onCut?: (words: string, at: number) => void
  /** the caret is before the first letter, and goes on backwards */
  readonly onBack?: (words: string) => void
  /** one level further in or out */
  readonly onLevel?: (words: string, by: 1 | -1) => void
  /** out of it by the arrows, before the first letter or after the last */
  readonly onOut?: (words: string, to: -1 | 1) => void
  /** takes back the act before it, where nothing was written since */
  readonly onUndo?: () => void
}

export function RowWriter({
  words,
  at,
  label,
  oneLine = false,
  onDone,
  onLeave,
  onCut,
  onBack,
  onLevel,
  onOut,
  onUndo,
}: WriterKeys & {
  readonly words: string
  /** where the caret stands as it begins */
  readonly at: number
  readonly label: string
  /** what it is has no second line */
  readonly oneLine?: boolean
  /** whatever is written is kept, however it ends */
  readonly onDone: (words: string) => void
  readonly onLeave: () => void
}) {
  const area = useRef<HTMLTextAreaElement | null>(null)
  /** it has been handed on already, by a key */
  const over = useRef(false)
  const grow = () => {
    const box = area.current
    if (box === null) return
    box.style.height = '0'
    box.style.height = `${String(box.scrollHeight)}px`
  }
  useLayoutEffect(() => {
    const box = area.current
    if (box === null) return
    grow()
    box.focus({ preventScroll: true })
    const caret = Math.min(at, box.value.length)
    box.setSelectionRange(caret, caret)
    const watched = new ResizeObserver(grow)
    watched.observe(box.parentElement!)
    return () => watched.disconnect()
  }, [at])

  const press = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const box = event.currentTarget
    if (event.nativeEvent.isComposing) return
    const { value, selectionStart: from, selectionEnd: to } = box
    const take = (does: () => void) => {
      event.preventDefault()
      event.stopPropagation()
      over.current = true
      does()
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      box.blur()
      onLeave()
      return
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      if (onCut !== undefined)
        return take(() => onCut(value.slice(0, from) + value.slice(to), from))
      event.preventDefault()
      box.blur()
      onLeave()
      return
    }
    if (event.key === 'Backspace' && from === 0 && to === 0 && onBack !== undefined) {
      return take(() => onBack(value))
    }
    if (event.key === 'Tab' && onLevel !== undefined) {
      return take(() => onLevel(value, event.shiftKey ? -1 : 1))
    }
    if (from === to && onOut !== undefined && !event.shiftKey) {
      if (event.key === 'ArrowUp' && from === 0) return take(() => onOut(value, -1))
      if (event.key === 'ArrowDown' && from === value.length) return take(() => onOut(value, 1))
    }
    if (
      event.key.toLowerCase() === 'z' &&
      (event.metaKey || event.ctrlKey) &&
      !event.shiftKey &&
      value === words &&
      onUndo !== undefined
    ) {
      take(onUndo)
    }
  }

  return (
    <textarea
      ref={area}
      rows={1}
      aria-label={label}
      defaultValue={words}
      spellCheck={false}
      data-writer=""
      onInput={({ currentTarget }) => {
        if (oneLine && currentTarget.value.includes('\n')) {
          currentTarget.value = currentTarget.value.replaceAll('\n', ' ')
        }
        grow()
      }}
      onKeyDown={press}
      onBlur={({ currentTarget }) => {
        if (over.current) return
        over.current = true
        onDone(currentTarget.value)
      }}
      {...stylex.props(styles.area)}
    />
  )
}
