import { useCallback, useState } from 'react'
import { useLocale } from '@qualy/web-i18n'
import { usePickerWords } from '@qualy/web-i18n/picker-words'
import type { AtomicSchema, NormalizedInputSchema } from '@qualy/value-schema'
import { SCORE_AMOUNT_SCHEMA } from '@qualy/value-schema/score'
import { AtomicValueField, InputValueForm } from '@qualy/web-value-form/InputValueForm'
import { draftsFromStored } from '@qualy/web-value-form/model'
import type { ExampleProblem } from '../../examples.ts'
import { constraintNote } from '../words/constraint-words.ts'
import { fieldIssueWords, reasonWords } from '../words/report-words.ts'
import { inputFrom } from './example-input.ts'
import * as m from '#messages'

// The input and the expectation of an example, wherever one is written: as the
// draft's, as a new one, or as the author's own version of a proposed one.

type Input = Readonly<Record<string, unknown>>

/** the problems of an example, by the field each is said at */
const wordsByField = (problems: readonly ExampleProblem[]): ReadonlyMap<string, string> =>
  new Map(
    problems.flatMap((problem) =>
      problem.at === 'input' && problem.parameter !== undefined
        ? [[problem.parameter, reasonWords(problem)] as const]
        : [],
    ),
  )

const useExplain = () =>
  useCallback(
    (schema: AtomicSchema, _id: string, reason: string) => fieldIssueWords(schema, reason),
    [],
  )

/**
 * What an example asks. What is typed is held here for as long as the fields
 * are on screen: a number is kept in the one spelling its value has, and
 * writing that back under the caret would take the zero out of `1.0`.
 */
export function ExampleInput({
  parameters,
  input,
  onInput,
  problems = [],
  scope,
  disabled = false,
}: {
  readonly parameters: NormalizedInputSchema
  /** what the fields begin with */
  readonly input: Input
  readonly onInput: (input: Input) => void
  /** what is said of the fields whether or not they were touched */
  readonly problems?: readonly ExampleProblem[]
  readonly scope: string
  readonly disabled?: boolean
}) {
  const locale = useLocale()
  const words = usePickerWords()
  const explain = useExplain()
  const [drafts, setDrafts] = useState(() => draftsFromStored(parameters, input))
  return (
    <InputValueForm
      explain={explain}
      words={words}
      schema={parameters}
      drafts={drafts}
      onDraft={(name, draft) => {
        const next = { ...drafts, [name]: draft }
        setDrafts(next)
        onInput(inputFrom(parameters, next))
      }}
      locale={locale}
      disabled={disabled}
      problems={wordsByField(problems)}
      scope={scope}
      authoring={{
        unnamedLabel: m.editor_fieldUnnamed(),
        noteOf: (field) => constraintNote(field, locale),
        notePlacement: 'below',
      }}
    />
  )
}

export function ExampleExpected({
  expected,
  onExpected,
  problem,
  hideLabel = false,
  disabled = false,
}: {
  readonly expected: string
  readonly onExpected: (expected: string) => void
  readonly problem?: string | undefined
  readonly hideLabel?: boolean
  readonly disabled?: boolean
}) {
  const locale = useLocale()
  const words = usePickerWords()
  const explain = useExplain()
  return (
    <AtomicValueField
      explain={explain}
      words={words}
      schema={SCORE_AMOUNT_SCHEMA}
      name="expected"
      label={m.editor_expectedLabel()}
      hideLabel={hideLabel}
      draft={expected}
      onDraft={(draft) => onExpected(String(draft).trim())}
      locale={locale}
      disabled={disabled}
      {...(problem === undefined ? {} : { problem })}
    />
  )
}
