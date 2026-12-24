import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { Field, FormDialog } from '@qualy/ui/admin'
import type { NormalizedInputSchema } from '@qualy/value-schema'
import { Trash2Icon } from 'lucide-react'
import { exampleProblems } from '../../examples.ts'
import { ExampleExpected, ExampleInput } from './ExampleFields.tsx'
import { reasonWords } from '../words/report-words.ts'
import * as m from '#messages'

// An example written out before it joins the list: its name, what goes in,
// and what should come out. Nothing is added until it is confirmed, so a
// dialog opened by mistake leaves no empty row behind. The same dialog
// rewrites an example that already has a name, and may offer to take that
// example out instead.

export interface WrittenExample {
  readonly name: string
  readonly input: Readonly<Record<string, unknown>>
  readonly expected: string
}

export const BLANK_EXAMPLE: WrittenExample = { name: '', input: {}, expected: '' }

const styles = stylex.create({
  fields: { display: 'flex', flexDirection: 'column', gap: 14 },
  // the other way out of rewriting an example, apart from the two that end the form
  aside: { marginInlineEnd: 'auto' },
})

export function NewExampleDialog({
  open,
  parameters,
  initial,
  nameDefault,
  words,
  onClose,
  onAdd,
  onRemove,
}: {
  readonly open: boolean
  readonly parameters: NormalizedInputSchema
  readonly initial: WrittenExample
  /** what it goes by where nobody names it */
  readonly nameDefault: string
  /** what the dialog and its confirming press are called, when it is not adding a new example */
  readonly words?: { readonly title: string; readonly confirm: string }
  readonly onClose: () => void
  readonly onAdd: (example: WrittenExample) => void
  /** takes the example being rewritten out instead; offered only where given */
  readonly onRemove?: () => void
}) {
  // every opening is a new example, seeded by whatever opened it
  const [form, setForm] = useState({ open, opening: 0, written: initial, checked: false })
  if (form.open !== open) {
    setForm(
      open
        ? { open, opening: form.opening + 1, written: initial, checked: false }
        : { ...form, open },
    )
  }
  const { written } = form
  const put = (change: Partial<WrittenExample>) =>
    setForm((now) => ({ ...now, written: { ...now.written, ...change } }))

  const { input, expected } = written
  const problems = exampleProblems(parameters, {
    input,
    ...(expected === '' ? {} : { expected }),
  })
  const said = form.checked ? problems : []
  const expectation = said.find(({ at }) => at === 'expected')

  return (
    <FormDialog
      open={open}
      title={words?.title ?? m.examples_newTitle()}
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
          <Button
            data-testid="formula-example-add-confirm"
            onClick={() => {
              setForm((now) => ({ ...now, checked: true }))
              if (problems.length > 0) return
              onAdd({ ...written, name: written.name.trim() || nameDefault })
            }}
          >
            {words?.confirm ?? m.examples_addConfirm()}
          </Button>
        </>
      }
    >
      <div key={form.opening} data-testid="formula-example-new" {...stylex.props(styles.fields)}>
        <Field label={m.editor_testName()}>
          {(id) => (
            <Input
              id={id}
              value={written.name}
              maxLength={100}
              placeholder={nameDefault}
              onChange={(event) => put({ name: event.target.value })}
            />
          )}
        </Field>
        <ExampleInput
          parameters={parameters}
          input={input}
          onInput={(next) => put({ input: next })}
          problems={said}
          scope="new-example"
        />
        <ExampleExpected
          expected={expected}
          onExpected={(next) => put({ expected: next })}
          problem={expectation === undefined ? undefined : reasonWords(expectation)}
        />
      </div>
    </FormDialog>
  )
}
