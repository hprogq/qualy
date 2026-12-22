import { Field } from '@qualy/ui/admin'
import { Input } from '@qualy/ui/input'
import type { InstitutionDetails } from '../api.ts'
import { FIELD_ERROR, type DetailsField } from './settings-change.ts'
import * as m from '#messages'

export const FIELDS: readonly { readonly key: DetailsField; readonly label: () => string }[] = [
  { key: 'legalName', label: m.field_legalName },
  { key: 'department', label: m.field_department },
  { key: 'contact', label: m.field_contact },
]
const PLACEHOLDER: Partial<Record<DetailsField, () => string>> = {
  legalName: m.field_legalNameHint,
  contact: m.field_contactHint,
}
const LIMIT = { legalName: 120, department: 60, contact: 120 } as const

/** enough to ask the server about; whether it is right is the server's to say */
export const filledIn = (details: InstitutionDetails) =>
  details.legalName.trim().length >= 2 &&
  details.department.trim().length >= 1 &&
  details.contact.trim().length >= 3

export function InstitutionFields({
  value,
  invalid,
  onChange,
}: {
  value: InstitutionDetails
  invalid: DetailsField | null
  onChange: (value: InstitutionDetails, field: DetailsField) => void
}) {
  return FIELDS.map(({ key, label }) => (
    <Field
      key={key}
      label={label()}
      required
      error={invalid === key ? FIELD_ERROR[key]() : undefined}
    >
      {(id, control) => (
        <Input
          id={id}
          {...control}
          autofill={false}
          value={value[key]}
          maxLength={LIMIT[key]}
          placeholder={PLACEHOLDER[key]?.()}
          onChange={(event) => onChange({ ...value, [key]: event.currentTarget.value }, key)}
        />
      )}
    </Field>
  ))
}
