import * as stylex from '@stylexjs/stylex'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@qualy/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import type { NormalizedInputSchema } from '@qualy/value-schema'
import { ChevronsUpDownIcon } from 'lucide-react'
import type { Move } from '@qualy/web-table/cell-editor'
import { gridStyles as g } from '../grid/grid-styles.ts'
import { parameterReasonWords } from '../words/parameter-words.ts'
import type { ParameterEdit } from './ParameterCard.tsx'
import { ParameterRules } from './ParameterFields.tsx'
import { formOf, settle, type FormField } from './parameter-form.ts'
import * as m from '#messages'

// What a parameter may be filled in with, in a window under its cell: the
// options of a choice, the bounds of a number. Nothing of it reaches the
// formula until it is confirmed.

const styles = stylex.create({
  seat: {
    display: 'flex',
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingBlock: 0,
    paddingInline: 9,
    borderWidth: 0,
    backgroundColor: 'transparent',
    font: 'inherit',
    color: 'inherit',
    textAlign: 'start',
    outline: 'none',
    cursor: 'pointer',
  },
  words: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  chevron: { flexShrink: 0, opacity: 0.55 },
  card: { padding: 14 },
  keys: { display: 'flex', justifyContent: 'flex-end', gap: 6, marginBlockStart: 12 },
})

const MOVES: Readonly<Record<string, Move>> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
}

export function RulesCell({
  parameters,
  name,
  label,
  words,
  pressed,
  onDone,
  onMove,
  onGiveUp,
  onLeave,
}: {
  readonly parameters: NormalizedInputSchema
  readonly name: string
  readonly label: string
  /** what it is held to now */
  readonly words: string
  /** it was reached by a press, which is a press on its window */
  readonly pressed: boolean
  readonly onDone: (edit: ParameterEdit) => void
  readonly onMove: (move: Move) => boolean
  readonly onGiveUp: () => void
  readonly onLeave: () => void
}) {
  const [open, setOpen] = useState(false)
  // Once the press that asked for it is over: the window listens for presses
  // beside it, and would take this one for such.
  const wanted = useRef(pressed)
  useEffect(() => {
    if (!wanted.current) return
    const timer = setTimeout(() => {
      wanted.current = false
      setOpen(true)
    })
    return () => clearTimeout(timer)
  }, [])
  const key = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => key.current?.focus({ preventScroll: true }), [])
  return (
    <span {...stylex.props(g.editor)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={label}
            // where the hand is, whether it came by a press or by a key; and where
            // it comes back to from the window
            ref={key}
            onBlur={(event) => {
              if (event.relatedTarget === null && !document.hasFocus()) return
              if (!open && !wanted.current) onLeave()
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && !open) {
                event.stopPropagation()
                return onGiveUp()
              }
              const move =
                event.key === 'Tab' ? (event.shiftKey ? 'back' : 'next') : MOVES[event.key]
              if (open || move === undefined) return
              if (onMove(move)) event.preventDefault()
            }}
            {...stylex.props(styles.seat)}
          >
            <span {...stylex.props(styles.words)}>{words}</span>
            <ChevronsUpDownIcon size={13} aria-hidden {...stylex.props(styles.chevron)} />
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="bottom"
          align="start"
          sideOffset={6}
          width={404}
          fitViewport
          aria-label={label}
          xstyle={styles.card}
        >
          <Rules
            parameters={parameters}
            name={name}
            onCancel={() => setOpen(false)}
            onDone={(edit) => {
              onDone(edit)
              setOpen(false)
            }}
          />
        </PopoverContent>
      </Popover>
    </span>
  )
}

/** opened anew each time: it starts from what the formula holds */
function Rules({
  parameters,
  name,
  onCancel,
  onDone,
}: {
  readonly parameters: NormalizedInputSchema
  readonly name: string
  readonly onCancel: () => void
  readonly onDone: (edit: ParameterEdit) => void
}) {
  const [form, setForm] = useState(() => formOf(name, parameters.properties[name]!))
  const [tried, setTried] = useState(false)
  const settled = settle(form, parameters, name, true)
  const problemOf = (field: FormField): string | undefined => {
    const reason = tried && 'problems' in settled ? settled.problems.get(field) : undefined
    return reason === undefined ? undefined : parameterReasonWords(reason)
  }
  return (
    <form
      noValidate
      data-testid="parameter-rules"
      onSubmit={(event) => {
        event.preventDefault()
        event.stopPropagation()
        setTried(true)
        if ('problems' in settled) return
        onDone({
          was: name,
          name,
          options: form.kind === 'choice' ? form.options : [],
          parameters: settled.parameters,
        })
      }}
    >
      <ParameterRules form={form} problemOf={problemOf} onChange={setForm} />
      <div {...stylex.props(styles.keys)}>
        <Button variant="outline" size="sm" onClick={onCancel}>
          {m.common_cancel()}
        </Button>
        <Button type="submit" size="sm" data-testid="parameter-rules-done">
          {m.parameter_done()}
        </Button>
      </div>
    </form>
  )
}
