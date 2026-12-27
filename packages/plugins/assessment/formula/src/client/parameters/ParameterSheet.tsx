import { FolioRise } from '@qualy/ui/folio'
import type { NormalizedInputSchema } from '@qualy/value-schema'
import { ParameterCard, type ParameterEdit } from './ParameterCard.tsx'
import * as m from '#messages'

/** a parameter written on a phone: its form comes up from the foot */
export function ParameterSheet({
  open,
  parameters,
  name,
  onClose,
  onDone,
  onRemove,
}: {
  readonly open: boolean
  readonly parameters: NormalizedInputSchema
  /** the parameter being edited; null for a new one */
  readonly name: string | null
  readonly onClose: () => void
  readonly onDone: (edit: ParameterEdit) => void
  readonly onRemove: (name: string) => void
}) {
  return (
    <FolioRise
      open={open}
      title={(name === null ? m.parameter_add : m.parameter_edit)()}
      short
      flush
      onClose={onClose}
    >
      <ParameterCard
        // every opening starts from what the formula holds
        key={`${name ?? ''}/${String(open)}`}
        parameters={parameters}
        name={name}
        onClose={onClose}
        onDone={onDone}
        {...(name === null ? {} : { onRemove: () => onRemove(name) })}
      />
    </FolioRise>
  )
}
