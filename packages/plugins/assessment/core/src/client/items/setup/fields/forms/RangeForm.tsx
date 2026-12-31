import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  type AtomicSchema,
  choiceLabel,
  type ChoiceSchema,
  DATE_MAXIMUM,
  DATE_MINIMUM,
  IN_MATERIAL_RANGE,
  kindOf,
} from '@qualy/value-schema'
import { useLocale } from '@qualy/web-i18n'
import { boundProblem } from '../../../editor/draft/checks.ts'
import { admittedSchemaOf, refinementOf } from '../../../editor/draft/schema.ts'
import type { Standing } from '../../../editor/draft/server-issues.ts'
import type { RecognitionDraft } from '../../../editor/draft/shape.ts'
import { boundsWords } from '../../../editor/words.ts'
import { DateLimits } from './DateLimits.tsx'
import { Chips, Ends, Further, Labelled, Line, LineKey } from './parts.tsx'
import * as m from '#messages'

// What may be determined, inside what the arithmetic takes: which of the
// options, and by which words each goes there; between which two numbers; how
// long the words may be; which days.

const styles = stylex.create({
  names: { display: 'grid', gap: 6 },
})

/** the bounds a schema states, as the text a person would type for them */
const boundsTyped = (schema: AtomicSchema, parameter: AtomicSchema) => {
  const kind = kindOf(parameter)
  const held = schema as unknown as Record<string, unknown>
  const say = (value: unknown) => (value === undefined ? '' : String(value))
  switch (kind) {
    case 'integer':
      return {
        min: held['minimum'] === Number.MIN_SAFE_INTEGER ? '' : say(held['minimum']),
        max: held['maximum'] === Number.MAX_SAFE_INTEGER ? '' : say(held['maximum']),
      }
    case 'decimal':
      return { min: say(held['x-qualy-minimum']), max: say(held['x-qualy-maximum']) }
    case 'text':
      return { min: say(held['minLength']), max: say(held['maxLength']) }
    default:
      return { min: '', max: '' }
  }
}

/** what a schema admits, in one spelling and without the words about it */
const says = (schema: AtomicSchema, parameter: AtomicSchema): string => {
  const { description: _words, title: _name, ...own } = schema as unknown as Record<string, unknown>
  return kindOf(parameter) === 'choice'
    ? JSON.stringify([own['enum'], own['x-qualy-enumLabels'] ?? {}])
    : kindOf(parameter) === 'date'
      ? JSON.stringify([own[DATE_MINIMUM], own[DATE_MAXIMUM], own[IN_MATERIAL_RANGE] === true])
      : JSON.stringify(boundsTyped(schema, parameter))
}

export function RangeForm({
  name,
  parameter,
  recognition,
  standing,
  materialRange,
  onRefinement,
}: {
  /** what it is called where it is set: by whom the value is given */
  name: string
  /** what the arithmetic takes */
  parameter: AtomicSchema
  recognition: RecognitionDraft
  /** what claims were determined as by it already, which cannot be taken out */
  standing: Standing | undefined
  materialRange: { readonly start: string; readonly end: string }
  onRefinement: (next: AtomicSchema | null) => void
}) {
  const locale = useLocale()
  const kind = kindOf(parameter)
  const admitted = admittedSchemaOf(recognition, parameter)
  const { description } = recognition
  const [typed, setTyped] = useState(() => boundsTyped(admitted, parameter))
  const whole = refinementOf(parameter, {}, description)
  // what was stored may say all of it in full, which narrows nothing
  const narrowed = says(admitted, parameter) !== says(parameter, parameter)
  const restore = narrowed && (
    <LineKey
      onClick={() => {
        setTyped(boundsTyped(parameter, parameter))
        onRefinement(whole)
      }}
    >
      {m.items_restoreDefault()}
    </LineKey>
  )
  if (kind === 'boolean') return null

  if (kind === 'choice') {
    const source = parameter as ChoiceSchema
    const held = admitted as ChoiceSchema
    const options = source.enum.map((value) => {
      const enabled = held.enum.includes(value)
      return { value, enabled, label: choiceLabel(enabled ? held : source, value, locale) }
    })
    const write = (next: typeof options) =>
      onRefinement(refinementOf(parameter, { options: next }, description))
    const last = options.filter(({ enabled }) => enabled).length === 1
    return (
      <>
        <Labelled name={name} aside={restore}>
          <Chips
            chips={options.map(({ value, label, enabled }) => ({
              value,
              name: label.trim() === '' ? choiceLabel(source, value, locale) : label,
              on: enabled,
              held:
                enabled && standing?.determined.includes(value) === true
                  ? m.items_optionHeldDetermined()
                  : enabled && last
                    ? m.items_problemRefinementEmpty()
                    : undefined,
            }))}
            onTurn={(value) =>
              write(
                options.map((one) =>
                  one.value === value ? { ...one, enabled: !one.enabled } : one,
                ),
              )
            }
          />
        </Labelled>
        <Further
          name={m.setup_optionWords()}
          open={options.some(
            ({ value, enabled, label }) => enabled && label !== choiceLabel(source, value, locale),
          )}
        >
          <span {...stylex.props(styles.names)}>
            {options
              .filter(({ enabled }) => enabled)
              .map(({ value, label }) => (
                <Line
                  key={value}
                  label={choiceLabel(source, value, locale)}
                  hint={choiceLabel(source, value, locale)}
                  value={label}
                  most={100}
                  onChange={(next) =>
                    write(
                      options.map((one) => (one.value === value ? { ...one, label: next } : one)),
                    )
                  }
                />
              ))}
          </span>
        </Further>
      </>
    )
  }

  if (kind === 'date') {
    const held = admitted as {
      [DATE_MINIMUM]?: string
      [DATE_MAXIMUM]?: string
      [IN_MATERIAL_RANGE]?: boolean
    }
    const within = held[IN_MATERIAL_RANGE] === true
    const [min, max] = [held[DATE_MINIMUM] ?? '', held[DATE_MAXIMUM] ?? '']
    const write = (next: { min?: string; max?: string; inMaterialRange?: boolean }) =>
      onRefinement(
        refinementOf(parameter, { min, max, inMaterialRange: within, ...next }, description),
      )
    return (
      <DateLimits
        materialRange={materialRange}
        within={within}
        from={min}
        until={max}
        onWithin={(inMaterialRange) => write({ inMaterialRange })}
        onFrom={(next) => write({ min: next })}
        onUntil={(next) => write({ max: next })}
      />
    )
  }

  const words = kind === 'text'
  const wrong = {
    min: boundProblem(kind, 'min', typed.min, parameter) !== null,
    max: boundProblem(kind, 'max', typed.max, parameter) !== null,
  }
  const inverted =
    typed.min.trim() !== '' && typed.max.trim() !== '' && Number(typed.min) > Number(typed.max)
  const free = boundsTyped(parameter, parameter)
  const put = (next: { min: string; max: string }) => {
    setTyped(next)
    if (boundProblem(kind, 'min', next.min, parameter) !== null) return
    if (boundProblem(kind, 'max', next.max, parameter) !== null) return
    onRefinement(
      refinementOf(
        parameter,
        words ? { minLength: next.min, maxLength: next.max } : { min: next.min, max: next.max },
        description,
      ),
    )
  }
  const bad = wrong.min || wrong.max || inverted
  const allowed = boundsWords(parameter, locale)
  return (
    <Labelled
      name={name}
      aside={restore}
      wrong={bad}
      sub={
        inverted
          ? m.items_problemFieldRangeInverted()
          : allowed === m.items_anyValue()
            ? undefined
            : m.setup_ruleTakes({ range: allowed })
      }
    >
      <Ends
        numeric={kind === 'decimal' ? 'decimal' : 'numeric'}
        accepts={words ? /^\d*$/ : /^-?\d*\.?\d*$/}
        ends={[
          {
            name: words ? m.setup_least() : m.items_fieldMinValue(),
            value: typed.min,
            hint: free.min || m.items_anyValue(),
            wrong: wrong.min || inverted,
            onChange: (min) => put({ ...typed, min }),
          },
          {
            name: words ? m.setup_most() : m.items_fieldMaxValue(),
            value: typed.max,
            hint: free.max || m.items_anyValue(),
            wrong: wrong.max || inverted,
            onChange: (max) => put({ ...typed, max }),
          },
        ]}
      />
    </Labelled>
  )
}
