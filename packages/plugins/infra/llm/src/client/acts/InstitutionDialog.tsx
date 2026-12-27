import { useState } from 'react'
import { FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import type { InstitutionDetails } from '../../api.ts'
import { FIELDS, InstitutionFields } from '../InstitutionFields.tsx'
import { type DetailsField, useSettingsChange } from '../settings-change.ts'
import * as m from '#messages'

/** who the institution is, put right; the agreement says it from then on */
export function InstitutionDialog({
  open,
  details,
  onClose,
}: {
  open: boolean
  details: InstitutionDetails
  onClose: () => void
}) {
  const [value, setValue] = useState(details)
  const [invalid, setInvalid] = useState<DetailsField | null>(null)
  const [was, setWas] = useState(open)
  // each time it opens it is about what stands there now
  if (open !== was) {
    setWas(open)
    if (open) {
      setValue(details)
      setInvalid(null)
    }
  }
  const { make } = useSettingsChange({ onDone: onClose, onInvalid: setInvalid })
  const same = FIELDS.every(({ key }) => value[key].trim() === details[key])
  return (
    <FormDialog
      open={open}
      title={m.institution_change()}
      description={m.institution_changeSays()}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {m.ai_cancel()}
          </Button>
          <Button
            disabled={same || make.isPending}
            onClick={() => make.mutate({ kind: 'details', details: value })}
          >
            {m.institution_save()}
          </Button>
        </>
      }
    >
      <InstitutionFields
        value={value}
        invalid={invalid}
        onChange={(next) => {
          setInvalid(null)
          setValue(next)
        }}
      />
    </FormDialog>
  )
}
