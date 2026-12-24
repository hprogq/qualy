import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { Button } from '@qualy/ui/button'
import { Sheet, SheetContent, SheetFooter, SheetHeader, SheetTitle } from '@qualy/ui/sheet'
import type { NormalizedInputSchema } from '@qualy/value-schema'
import { parameterReasonWords } from '../words/parameter-words.ts'
import { workbenchStyles as w } from '../workbench/workbench-styles.ts'
import { ParameterFields } from './ParameterFields.tsx'
import {
  blankForm,
  formOf,
  settle,
  suggestedName,
  type FormField,
  type OptionForm,
  type ParameterForm,
} from './parameter-form.ts'
import * as m from '#messages'

const styles = stylex.create({
  // room for the two names of an option side by side
  panel: {
    width: { default: null, [breakpoints.phone]: '100%' },
    maxWidth: { default: null, [breakpoints.tablet]: '27.5rem', [breakpoints.desktop]: '27.5rem' },
  },
  body: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
    gap: 14,
    overflowY: 'auto',
    paddingInline: 24,
    paddingBlock: 4,
    paddingBottom: 20,
  },
  foot: { display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 8 },
  problem: { margin: 0, fontSize: 12, color: tokens.danger },
})

/** a parameter as its author left it, and what it was called before */
export interface ParameterEdit {
  readonly was: string | null
  readonly name: string
  readonly options: readonly OptionForm[]
  readonly parameters: NormalizedInputSchema
}

/**
 * One parameter in a form of its own. Nothing of it reaches the formula until
 * it is confirmed, and only what a program can be compiled for can be.
 */
export function ParameterSheet({
  open,
  narrow,
  parameters,
  name,
  onClose,
  onDone,
  onRemove,
}: {
  readonly open: boolean
  readonly narrow: boolean
  readonly parameters: NormalizedInputSchema
  /** the parameter being edited; null for a new one */
  readonly name: string | null
  readonly onClose: () => void
  readonly onDone: (edit: ParameterEdit) => void
  readonly onRemove: (name: string) => void
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <SheetContent side={narrow ? 'bottom' : 'right'} restfulFocus xstyle={styles.panel}>
        <SheetHeader>
          <SheetTitle>{(name === null ? m.parameter_add : m.parameter_edit)()}</SheetTitle>
        </SheetHeader>
        <Editing
          // every opening starts from what the formula holds
          key={`${name ?? ''}/${String(open)}`}
          {...{ parameters, name, onClose, onDone, onRemove }}
        />
      </SheetContent>
    </Sheet>
  )
}

function Editing({
  parameters,
  name,
  onClose,
  onDone,
  onRemove,
}: Omit<Parameters<typeof ParameterSheet>[0], 'open' | 'narrow'>) {
  const [form, setForm] = useState<ParameterForm>(() =>
    name !== null && Object.hasOwn(parameters.properties, name)
      ? formOf(name, parameters.properties[name]!)
      : blankForm(),
  )
  // a name nobody chose follows the title and the kind
  const [named, setNamed] = useState(name !== null)
  const shown = named ? form : { ...form, name: suggestedName(form, parameters) }
  // what is wrong is said once somebody has tried to finish, and from then on
  // as it stands, so that a corrected field is seen to be right
  const [tried, setTried] = useState(false)
  const settled = settle(shown, parameters, name)
  const problemOf = (field: FormField): string | undefined => {
    const reason = tried && 'problems' in settled ? settled.problems.get(field) : undefined
    return reason === undefined ? undefined : parameterReasonWords(reason)
  }
  const finish = () => {
    setTried(true)
    if ('problems' in settled) return
    onDone({
      was: name,
      name: settled.name,
      options: shown.kind === 'choice' ? shown.options : [],
      parameters: settled.parameters,
    })
  }
  return (
    <>
      <div data-testid="parameter-sheet" {...stylex.props(styles.body)}>
        <ParameterFields
          form={shown}
          problemOf={problemOf}
          disabled={false}
          onChange={setForm}
          onName={(next) => {
            setNamed(true)
            setForm({ ...form, name: next })
          }}
        />
        {problemOf('all') === undefined ? null : (
          <p role="alert" {...stylex.props(styles.problem)}>
            {problemOf('all')}
          </p>
        )}
      </div>
      <SheetFooter xstyle={styles.foot}>
        {name === null ? null : (
          <Button variant="ghost" data-testid="parameter-remove" onClick={() => onRemove(name)}>
            {m.editor_removeTest()}
          </Button>
        )}
        <span {...stylex.props(w.spring)} />
        <Button variant="ghost" onClick={onClose}>
          {m.common_cancel()}
        </Button>
        <Button data-testid="parameter-done" onClick={finish}>
          {(name === null ? m.examples_addConfirm : m.parameter_done)()}
        </Button>
      </SheetFooter>
    </>
  )
}
