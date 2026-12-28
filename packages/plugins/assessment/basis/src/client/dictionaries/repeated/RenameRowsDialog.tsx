import { useState } from 'react'
import { Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import type { DictionaryRow, RepeatedName } from '../../api.ts'
import * as m from '#messages'

/** another name for one or several rows that are called the same */
export function RenameRowsDialog({
  group,
  nameKey,
  busy,
  onRename,
  onClose,
}: {
  readonly group: RepeatedName
  /** the column the names stand in */
  readonly nameKey: string
  readonly busy: boolean
  readonly onRename: (
    names: readonly { readonly row: DictionaryRow; readonly name: string }[],
  ) => void
  readonly onClose: () => void
}) {
  const [names, setNames] = useState<Readonly<Record<string, string>>>({})
  const changed = group.rows.flatMap((row) => {
    const name = names[row.key]?.trim()
    return name === undefined || name === row.cells[nameKey] ? [] : [{ row, name }]
  })
  return (
    <FormDialog
      open
      restfulFocus
      title={m.dictionary_renameRows()}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {m.common_cancel()}
          </Button>
          <Button
            disabled={busy || changed.length === 0 || changed.some(({ name }) => name === '')}
            onClick={() => onRename(changed)}
          >
            {m.common_save()}
          </Button>
        </>
      }
    >
      {group.rows.map((row) => (
        <Field key={row.key} label={m.rows_at({ number: row.number })}>
          {(id) => (
            <Input
              id={id}
              value={names[row.key] ?? row.cells[nameKey] ?? ''}
              maxLength={2000}
              onChange={(event) => {
                const name = event.target.value
                setNames((held) => ({ ...held, [row.key]: name }))
              }}
            />
          )}
        </Field>
      ))}
    </FormDialog>
  )
}
