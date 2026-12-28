import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Feedback, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { UnitsField } from '@qualy/web-table/units-field'
import type { LibraryUnit } from '../api.ts'
import * as m from '#messages'

const styles = stylex.create({
  hint: {
    margin: 0,
    fontSize: 13.5,
    lineHeight: '21px',
    color: tokens.surfaceMutedForeground,
    textWrap: 'pretty',
  },
})

export interface Shared {
  readonly units: readonly { readonly id: string; readonly name: string }[]
  /** which list this is, handed back with the next one */
  readonly token: string
}

/** whether one unit is another or stands under it */
const under = (units: ReadonlyMap<string, LibraryUnit>, id: string, above: string): boolean => {
  for (let at = units.get(id); at !== undefined; at = units.get(at.parentId ?? '')) {
    if (at.id === above) return true
  }
  return false
}

/** which units besides its own something is offered to, for whoever may say so */
export function SharingForm({
  shared,
  units,
  saving,
  failure,
  onSave,
  onClose,
}: {
  readonly shared: Shared
  /** the units the reader may offer it to */
  readonly units: readonly LibraryUnit[]
  readonly saving: boolean
  readonly failure: string | null
  readonly onSave: (unitIds: readonly string[]) => void
  readonly onClose: () => void
}) {
  const [chosen, setChosen] = useState<readonly string[]>(() => shared.units.map(({ id }) => id))
  const known = new Map(units.map((unit) => [unit.id, unit]))
  // one it is offered to that the reader cannot offer to is still said by its name
  const listed = [
    ...units,
    ...shared.units
      .filter(({ id }) => !known.has(id))
      .map(({ id, name }) => ({ id, name, parentId: null, depth: 0 })),
  ].map((unit) => ({ ...unit, many: 0, within: 0 }))
  const before = shared.units.map(({ id }) => id)
  const same = before.length === chosen.length && before.every((id) => chosen.includes(id))
  return (
    <FormDialog
      open
      restfulFocus
      title={m.view_sharing()}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {m.common_cancel()}
          </Button>
          <Button disabled={same || saving} onClick={() => onSave(chosen)}>
            {m.common_save()}
          </Button>
        </>
      }
    >
      <p {...stylex.props(styles.hint)}>{m.sharing_hint()}</p>
      <UnitsField
        label={m.view_sharing()}
        units={listed}
        chosen={chosen}
        may={(id) => !chosen.some((one) => under(known, id, one) || under(known, one, id))}
        why={() => m.sharing_within()}
        onChange={setChosen}
      />
      <Feedback message={failure} />
    </FormDialog>
  )
}
