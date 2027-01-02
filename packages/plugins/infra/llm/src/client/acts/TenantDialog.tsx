import { useState } from 'react'
import { FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import type { TenantDetails } from '../../api.ts'
import { FIELDS, TenantFields } from '../TenantFields.tsx'
import { type DetailsField, useSettingsChange } from '../settings-change.ts'
import * as m from '#messages'

/** who the tenant is, put right; the agreement says it from then on */
export function TenantDialog({
  open,
  details,
  onClose,
}: {
  open: boolean
  details: TenantDetails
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
      title={m.tenant_change()}
      description={m.tenant_changeSays()}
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
            {m.tenant_save()}
          </Button>
        </>
      }
    >
      <TenantFields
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
