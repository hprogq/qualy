import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { PlusIcon, XIcon } from 'lucide-react'
import { workbenchStyles as w } from '../workbench/workbench-styles.ts'
import { ReorderHandle } from './ReorderHandle.tsx'
import {
  reordered,
  suggestedOption,
  withOption,
  type OptionForm,
  type ParameterForm,
} from './parameter-form.ts'
import { useReorder } from './use-reorder.ts'
import * as m from '#messages'

// The options of a choice: what people read, and what the source calls each.
// The second follows the first where it can, until its author writes it.

const styles = stylex.create({
  group: { display: 'flex', flexDirection: 'column', gap: 6 },
  title: { fontSize: 14, fontWeight: 500 },
  columns: {
    display: 'grid',
    gridTemplateColumns: '20px minmax(0, 1fr) minmax(0, 1fr) 28px',
    columnGap: 8,
    alignItems: 'start',
  },
  heads: { fontSize: 11.5, color: tokens.mutedForeground },
  seat: { display: 'flex', height: 36, alignItems: 'center' },
  lifted: { opacity: 0.6 },
  before: { boxShadow: `inset 0 2px 0 0 ${tokens.primary}` },
  after: { boxShadow: `inset 0 -2px 0 0 ${tokens.primary}` },
  code: { fontSize: 12.5 },
  problem: { margin: 0, marginTop: 3, fontSize: 12, color: tokens.danger },
  add: { alignSelf: 'flex-start' },
})

export function OptionsEditor({
  form,
  problemOf,
  disabled,
  onChange,
}: {
  readonly form: ParameterForm
  readonly problemOf: (
    field: 'options' | `label:${string}` | `name:${string}`,
  ) => string | undefined
  readonly disabled: boolean
  readonly onChange: (next: ParameterForm) => void
}) {
  const { options } = form
  const put = (next: readonly OptionForm[]) => onChange({ ...form, options: next })
  const order = useReorder(options.length, (from, to) => put(reordered(options, from, to)))
  const relabel = (option: OptionForm, label: string) => {
    const others = options.filter((one) => one !== option)
    // a name its author chose, or one the examples already use, is left alone
    const followed =
      option.was === null &&
      [suggestedOption(option.label, others), suggestedOption('', others)].includes(option.name)
    put(
      options.map((one) =>
        one === option
          ? { ...one, label, ...(followed ? { name: suggestedOption(label, others) } : {}) }
          : one,
      ),
    )
  }
  return (
    <div data-testid="parameter-options" {...stylex.props(styles.group)}>
      <span {...stylex.props(styles.title)}>{m.parameter_options()}</span>
      {options.length === 0 ? null : (
        <div aria-hidden {...stylex.props(styles.columns, styles.heads)}>
          <span />
          <span>{m.parameter_title()}</span>
          <span>{m.parameter_optionValue()}</span>
          <span />
        </div>
      )}
      {options.map((option, index) => {
        const label = problemOf(`label:${option.key}`)
        const name = problemOf(`name:${option.key}`)
        const said = option.label.trim() === '' ? String(index + 1) : option.label
        return (
          <div
            key={option.key}
            data-testid="parameter-option"
            {...order.row(index)}
            {...stylex.props(
              styles.columns,
              order.lifted(index) && styles.lifted,
              order.edge(index) === 'before' && styles.before,
              order.edge(index) === 'after' && styles.after,
            )}
          >
            <span {...stylex.props(styles.seat)}>
              <ReorderHandle name={said} disabled={disabled} {...order.handle(index)} />
            </span>
            <span>
              <Input
                aria-label={m.parameter_optionLabel({ number: index + 1 })}
                aria-invalid={label !== undefined || undefined}
                value={option.label}
                maxLength={255}
                disabled={disabled}
                onChange={(event) => relabel(option, event.target.value)}
              />
              {label === undefined ? null : (
                <p role="alert" {...stylex.props(styles.problem)}>
                  {label}
                </p>
              )}
            </span>
            <span>
              <Input
                aria-label={m.parameter_optionName({ number: index + 1 })}
                aria-invalid={name !== undefined || undefined}
                value={option.name}
                maxLength={64}
                spellCheck={false}
                disabled={disabled}
                className={stylex.props(w.code, styles.code).className}
                onChange={(event) =>
                  put(
                    options.map((one) =>
                      one === option ? { ...one, name: event.target.value } : one,
                    ),
                  )
                }
              />
              {name === undefined ? null : (
                <p role="alert" {...stylex.props(styles.problem)}>
                  {name}
                </p>
              )}
            </span>
            <span {...stylex.props(styles.seat)}>
              <Button
                variant="ghost"
                size="icon-xs"
                disabled={disabled}
                aria-label={m.parameter_optionRemove({ name: said })}
                title={m.parameter_optionRemove({ name: said })}
                onClick={() => put(options.filter((one) => one !== option))}
              >
                <XIcon />
              </Button>
            </span>
          </div>
        )
      })}
      {problemOf('options') === undefined ? null : (
        <p role="alert" {...stylex.props(styles.problem)}>
          {problemOf('options')}
        </p>
      )}
      <Button
        variant="ghost"
        size="sm"
        disabled={disabled}
        data-testid="parameter-option-add"
        className={stylex.props(styles.add).className}
        onClick={() => onChange(withOption(form))}
      >
        <PlusIcon aria-hidden />
        {m.parameter_optionAdd()}
      </Button>
    </div>
  )
}
