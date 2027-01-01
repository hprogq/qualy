import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Feedback, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { LoadFailure, useLoadFailure } from '@qualy/web-runtime'
import { UnitsField } from '@qualy/web-table/units-field'
import type { LibraryUnit } from '../api.ts'
import * as m from '#messages'

const styles = stylex.create({
  hint: {
    margin: 0,
    fontSize: 13.5,
    lineHeight: '21px',
    color: tokens.surfaceMutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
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

interface Saving {
  readonly saving: boolean
  readonly failure: string | null
  readonly onSave: (change: { readonly token: string; readonly unitIds: readonly string[] }) => void
  readonly onClose: () => void
}

/** something the window asks for, as the query of it stands */
interface Asked<A> {
  readonly data: A | undefined
  readonly isError: boolean
  readonly error: unknown
  readonly isFetching: boolean
  readonly refetch: () => unknown
}

/** which units besides its own something is offered to, once it is known; or why it is not */
export function SharingWindow({
  shared,
  units,
  ...of
}: Saving & {
  readonly shared: Asked<Shared>
  /** the units the reader may offer it to */
  readonly units: Asked<{ readonly units: readonly LibraryUnit[] }>
}) {
  const failures = useLoadFailure()
  if (shared.data !== undefined && units.data !== undefined) {
    return (
      <SharingForm
        // whatever is chosen here is chosen on top of what is there now
        key={shared.data.token}
        shared={shared.data}
        units={units.data.units}
        {...of}
      />
    )
  }
  const lost = [shared, units].find(({ isError }) => isError)
  if (lost === undefined) return null
  return (
    <FormDialog open restfulFocus title={m.view_sharing()} onClose={of.onClose}>
      <LoadFailure
        size="section"
        failure={failures.of(lost.error)}
        onRetry={() => void lost.refetch()}
        retrying={lost.isFetching}
      />
    </FormDialog>
  )
}

function SharingForm({
  shared,
  units,
  saving,
  failure,
  onSave,
  onClose,
}: Saving & { readonly shared: Shared; readonly units: readonly LibraryUnit[] }) {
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
          <Button
            disabled={same || saving}
            onClick={() => onSave({ token: shared.token, unitIds: chosen })}
          >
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
