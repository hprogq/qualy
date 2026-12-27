import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { NormalizedInputSchema } from '@qualy/value-schema'
import { parameterReasonWords } from '../words/parameter-words.ts'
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

// One parameter in a form of its own. Nothing of it reaches the formula until
// it is confirmed, and only what a program can be compiled for can be.

const styles = stylex.create({
  card: { display: 'flex', minHeight: 0, flexDirection: 'column', flexGrow: 1 },
  body: {
    minHeight: 0,
    flexGrow: 1,
    overflowY: 'auto',
    paddingBlock: '18px 4px',
    paddingInline: 18,
  },
  foot: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 8,
    paddingBlock: '12px 16px',
    paddingInline: 18,
  },
  spring: { flexGrow: 1 },
  remove: { marginInlineStart: -8, color: tokens.danger },
  problem: { margin: 0, marginBlockStart: 10, fontSize: 12, color: tokens.danger },
})

/** a parameter as its author left it, and what it was called before */
export interface ParameterEdit {
  readonly was: string | null
  readonly name: string
  readonly options: readonly OptionForm[]
  readonly parameters: NormalizedInputSchema
}

/** opened anew for every parameter: it starts from what the formula holds */
export function ParameterCard({
  parameters,
  name,
  onClose,
  onDone,
  onRemove,
}: {
  readonly parameters: NormalizedInputSchema
  /** the parameter being edited; null for a new one */
  readonly name: string | null
  readonly onClose: () => void
  readonly onDone: (edit: ParameterEdit) => void
  readonly onRemove?: () => void
}) {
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
    <form
      data-testid="parameter-card"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        finish()
      }}
      {...stylex.props(styles.card)}
    >
      <div {...stylex.props(styles.body)}>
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
      <div {...stylex.props(styles.foot)}>
        {name === null || onRemove === undefined ? null : (
          <Button
            variant="ghost"
            data-testid="parameter-remove"
            onClick={onRemove}
            className={stylex.props(styles.remove).className}
          >
            {m.parameter_remove()}
          </Button>
        )}
        <span {...stylex.props(styles.spring)} />
        <Button variant="outline" onClick={onClose}>
          {m.common_cancel()}
        </Button>
        <Button type="submit" data-testid="parameter-done">
          {(name === null ? m.examples_addConfirm : m.parameter_done)()}
        </Button>
      </div>
    </form>
  )
}
