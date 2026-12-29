import { useState } from 'react'
import { Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { UnitField } from '@qualy/web-table/unit-field'
import type { LibraryUnit } from '../api.ts'
import * as m from '#messages'

/** what is on the page as a dictionary of its own: what that is called, and which unit keeps it */
export function CopyDialog({
  name: of,
  units,
  unit,
  busy,
  onCopy,
  onClose,
}: {
  readonly name: string
  /** those somebody may keep one at */
  readonly units: readonly LibraryUnit[]
  /** the one that keeps what is copied */
  readonly unit: string
  readonly busy: boolean
  readonly onCopy: (input: { readonly orgNodeId: string; readonly name: string }) => void
  readonly onClose: () => void
}) {
  const [name, setName] = useState(() => m.copy_nameOf({ name: of }).slice(0, 255))
  const [chosen, setChosen] = useState<string | null>(
    () => (units.find(({ id }) => id === unit) ?? units[0])?.id ?? null,
  )
  const ready = name.trim() !== '' && chosen !== null && !busy
  const send = () => {
    if (ready) onCopy({ orgNodeId: chosen, name: name.trim() })
  }
  return (
    <FormDialog
      open
      restfulFocus
      title={m.copy_title()}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {m.common_cancel()}
          </Button>
          <Button disabled={!ready} onClick={send} data-testid="dictionary-copy">
            {m.copy_make()}
          </Button>
        </>
      }
    >
      <form
        style={{ display: 'contents' }}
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
        {units.length > 1 && (
          <Field label={m.charter_unit()}>
            {(id) => (
              <UnitField
                id={id}
                label={m.charter_unit()}
                placeholder={m.import_unitPlaceholder()}
                units={units.map((one) => ({ ...one, many: 0, within: 0 }))}
                chosen={chosen}
                onChoose={setChosen}
              />
            )}
          </Field>
        )}
        <button type="submit" hidden />
      </form>
    </FormDialog>
  )
}
