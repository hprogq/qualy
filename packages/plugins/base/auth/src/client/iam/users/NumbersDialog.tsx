import { useState } from 'react'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Textarea } from '@qualy/ui/textarea'
import * as commonMessages from '@qualy/web-i18n/messages'
import { MAX_NUMBERS_LISTED } from '../../../api/people.ts'
import { numbersListed, numbersWritten } from './numbers.ts'
import * as m from '#messages'

/** lists the people somebody has the numbers of */
export function NumbersDialog({
  open,
  numbers,
  onFind,
  onClose,
}: {
  open: boolean
  numbers: readonly string[]
  onFind: (numbers: readonly string[]) => void
  onClose: () => void
}) {
  const number = useTerm(authTerms.businessNumber)
  const [text, setText] = useState(numbers.join('\n'))
  const written = numbersWritten(text)
  const kept = numbersListed(written)
  const over = kept.length < written.length
  return (
    <FormDialog
      open={open}
      title={m.numbers_title({ number })}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
          <Button disabled={written.length === 0 || over} onClick={() => onFind(kept)}>
            {m.numbers_find()}
          </Button>
        </>
      }
    >
      <Field
        label={number}
        hint={m.numbers_hint({ count: MAX_NUMBERS_LISTED })}
        {...(over ? { error: m.numbers_over({ count: kept.length }) } : {})}
      >
        {(id) => (
          <Textarea
            id={id}
            rows={8}
            autoFocus
            value={text}
            onChange={(event) => setText(event.currentTarget.value)}
          />
        )}
      </Field>
    </FormDialog>
  )
}
