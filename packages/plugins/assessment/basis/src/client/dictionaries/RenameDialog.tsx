import { useState } from 'react'
import { Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import * as m from '#messages'

/** what a dictionary is called */
export function RenameDialog({
  name: before,
  busy,
  onRename,
  onClose,
}: {
  readonly name: string
  readonly busy: boolean
  readonly onRename: (name: string) => void
  readonly onClose: () => void
}) {
  const [name, setName] = useState(before)
  const ready = name.trim() !== '' && name.trim() !== before && !busy
  const send = () => {
    if (ready) onRename(name.trim())
  }
  return (
    <FormDialog
      open
      restfulFocus
      title={m.dictionary_rename()}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {m.common_cancel()}
          </Button>
          <Button disabled={!ready} onClick={send}>
            {m.common_save()}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          send()
        }}
      >
        <Field label={m.charter_name()} required>
          {(id) => (
            <Input
              id={id}
              value={name}
              maxLength={255}
              placeholder={m.dictionaries_namePlaceholder()}
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </Field>
      </form>
    </FormDialog>
  )
}
