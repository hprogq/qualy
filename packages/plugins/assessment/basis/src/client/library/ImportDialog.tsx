import { useState } from 'react'
import { Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { UnitField } from '@qualy/web-table/unit-field'
import type { LibraryUnit } from '../api.ts'
import { FileDrop } from '../kit/FileDrop.tsx'
import * as m from '#messages'

/** which unit the files are of, and the files: they are on their way as soon as they are chosen */
export function ImportDialog({
  open,
  units,
  first,
  onFiles,
  onClose,
}: {
  readonly open: boolean
  readonly units: readonly LibraryUnit[]
  /** the unit that is open on the page, where it is one of them */
  readonly first: string | null
  readonly onFiles: (files: readonly File[], unitId: string) => void
  readonly onClose: () => void
}) {
  const [chosen, setChosen] = useState<string | null>(null)
  const unit = chosen ?? units.find(({ id }) => id === first)?.id ?? units[0]?.id ?? null
  return (
    <FormDialog
      open={open}
      restfulFocus
      title={m.import_title()}
      onClose={onClose}
      footer={
        <Button variant="outline" onClick={onClose}>
          {m.common_cancel()}
        </Button>
      }
    >
      {units.length > 1 && (
        <Field label={m.charter_unit()} hint={m.import_unitHint()}>
          {(id) => (
            <UnitField
              id={id}
              label={m.charter_unit()}
              placeholder={m.import_unitPlaceholder()}
              units={units.map((one) => ({ ...one, many: 0, within: 0 }))}
              chosen={unit}
              onChoose={setChosen}
            />
          )}
        </Field>
      )}
      <FileDrop
        several
        hint={m.import_dropHint()}
        disabled={unit === null}
        onFiles={(files) => {
          if (unit === null || files.length === 0) return
          onFiles(files, unit)
          onClose()
        }}
      />
    </FormDialog>
  )
}
