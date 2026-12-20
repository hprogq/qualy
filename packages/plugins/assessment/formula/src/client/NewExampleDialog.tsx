import { useLocale } from '@qualy/web-i18n'
import * as stylex from '@stylexjs/stylex'
import { useEffect, useState, useCallback } from 'react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { Field, FormDialog } from '@qualy/ui/admin'
import { Trash2Icon } from 'lucide-react'
import {
  type AtomicSchema,
  type NormalizedAtomicSchema,
  type NormalizedInputSchema,
} from '@qualy/value-schema'
import { AtomicValueField, InputValueForm } from '@qualy/web-value-form/InputValueForm'
import { usePickerWords } from '@qualy/web-i18n/picker-words'
import { materializeInput, type FieldDraft } from '@qualy/web-value-form/model'

import { inputIssueWords, fieldIssueWords } from './report-words.ts'
import * as m from '#messages'

// An example written out before it joins the list: its name, what goes in,
// and what should come out. Nothing is added until it is confirmed, so a
// dialog opened by mistake leaves no empty row behind. The same dialog
// rewrites an example that already has a name, which then stays as it is,
// and may offer to take that example out instead.

export interface NewExample {
  readonly name: string
  readonly inputText: string
  readonly expected: string
}

const styles = stylex.create({
  fields: { display: 'flex', flexDirection: 'column', gap: 14 },
  // the other way out of rewriting an example, apart from the two that end the form
  aside: { marginInlineEnd: 'auto' },
  problem: { margin: 0, fontSize: 12, color: tokens.danger },
})

export function NewExampleDialog({
  open,
  contract,
  initial,
  expectedProblem,
  words: said,
  nameFixed = false,
  onClose,
  onAdd,
  onRemove,
}: {
  readonly open: boolean
  /** what the dialog opens with, when it opens from a try that already ran or an example that exists */
  readonly initial?: {
    readonly name?: string
    readonly drafts?: Readonly<Record<string, FieldDraft>>
    readonly expected?: string
  }
  /** what the dialog and its confirming press are called, when it is not adding a new example */
  readonly words?: { readonly title: string; readonly confirm: string }
  /** the example keeps the name it has */
  readonly nameFixed?: boolean
  /** the structure a form is drawn from; without one the input is typed as JSON */
  readonly contract: {
    readonly inputSchema: NormalizedInputSchema
    readonly outputSchema: NormalizedAtomicSchema
  } | null
  /** what is wrong with an expectation, in words, or null */
  readonly expectedProblem: (expected: string) => string | null
  readonly onClose: () => void
  readonly onAdd: (example: NewExample) => void
  /** takes the example being rewritten out instead; offered only where given */
  readonly onRemove?: () => void
}) {
  const locale = useLocale()
  const words = usePickerWords()
  // the live check is the form's; the words for what it finds are this
  // screen's, and they are the same ones a run reports
  const explain = useCallback(
    (schema: AtomicSchema, _id: string, reason: string) => fieldIssueWords(schema, reason),
    [],
  )
  const [name, setName] = useState('')
  const [drafts, setDrafts] = useState<Record<string, FieldDraft>>({})
  const [inputText, setInputText] = useState('')
  const [expected, setExpected] = useState('')
  const [issues, setIssues] = useState<ReadonlyMap<string, string> | undefined>(undefined)
  const [inputProblem, setInputProblem] = useState<string | null>(null)
  const [checked, setChecked] = useState(false)

  // every opening is a new example, seeded by whatever opened it
  useEffect(() => {
    if (!open) return
    setName(initial?.name ?? '')
    setDrafts(initial?.drafts ?? {})
    setInputText('')
    setExpected(initial?.expected ?? '')
    setIssues(undefined)
    setInputProblem(null)
    setChecked(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const expectation = checked ? expectedProblem(expected) : null

  const add = () => {
    setChecked(true)
    let stored: string
    if (contract !== null) {
      const materialized = materializeInput(contract.inputSchema, drafts)
      if (materialized.value === null) {
        setIssues(inputIssueWords(contract.inputSchema, materialized.issues))
        return
      }
      setIssues(undefined)
      stored = JSON.stringify(materialized.value)
    } else {
      try {
        stored = JSON.stringify(JSON.parse(inputText === '' ? '{}' : inputText))
        setInputProblem(null)
      } catch {
        setInputProblem(m.editor_testInputInvalid({ label: name === '' ? '#' : name }))
        return
      }
    }
    if (expectedProblem(expected) !== null) return
    onAdd({ name: name.trim(), inputText: stored, expected })
  }

  return (
    <FormDialog
      open={open}
      title={said?.title ?? m.examples_newTitle()}
      onClose={onClose}
      footer={
        <>
          {onRemove === undefined ? null : (
            <Button
              variant="ghost"
              data-testid="formula-example-remove"
              onClick={onRemove}
              className={stylex.props(styles.aside).className}
            >
              <Trash2Icon aria-hidden />
              {m.examples_removeThis()}
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            {m.common_cancel()}
          </Button>
          <Button data-testid="formula-example-add-confirm" onClick={add}>
            {said?.confirm ?? m.examples_addConfirm()}
          </Button>
        </>
      }
    >
      <div data-testid="formula-example-new" {...stylex.props(styles.fields)}>
        <Field label={m.editor_testName()}>
          {(id) => (
            <Input
              id={id}
              value={name}
              readOnly={nameFixed}
              maxLength={100}
              placeholder={m.examples_namePlaceholder()}
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </Field>
        {contract === null ? (
          <Field label={m.editor_testInput()}>
            {(id) => (
              <Input
                id={id}
                placeholder={'{"value": "2.34"}'}
                value={inputText}
                aria-invalid={inputProblem !== null}
                onChange={(event) => setInputText(event.target.value)}
              />
            )}
          </Field>
        ) : (
          <InputValueForm
            explain={explain}
            words={words}
            schema={contract.inputSchema}
            drafts={drafts}
            onDraft={(field, draft) => setDrafts({ ...drafts, [field]: draft })}
            locale={locale}
            problems={issues}
            scope="new-example"
            authoring={{ unnamedLabel: m.editor_fieldUnnamed() }}
          />
        )}
        {inputProblem === null ? null : (
          <p role="alert" {...stylex.props(styles.problem)}>
            {inputProblem}
          </p>
        )}
        {contract === null ? (
          <Field label={m.editor_testExpected()}>
            {(id) => (
              <Input
                id={id}
                placeholder={m.editor_expectedLabel()}
                value={expected}
                onChange={(event) => setExpected(event.target.value)}
              />
            )}
          </Field>
        ) : (
          <AtomicValueField
            explain={explain}
            words={words}
            schema={contract.outputSchema}
            name="expected"
            label={m.editor_expectedLabel()}
            draft={expected}
            onDraft={(draft) => setExpected(typeof draft === 'string' ? draft : String(draft))}
            locale={locale}
            {...(expectation === null ? {} : { problem: expectation })}
          />
        )}
      </div>
    </FormDialog>
  )
}
