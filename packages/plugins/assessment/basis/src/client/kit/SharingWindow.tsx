import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Feedback, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { LoadFailure, useLoadFailure } from '@qualy/web-runtime'
import { UnitsField } from '@qualy/web-table/units-field'
import type { LibraryUnit } from '../api.ts'
import { OriginalSwitch } from './OriginalSwitch.tsx'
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

/** what somebody changed of it; what they left as it was is null */
export interface SharingChange {
  readonly unitIds: readonly string[] | null
  readonly original: boolean | null
}

/** whether one unit is another or stands under it */
const under = (units: ReadonlyMap<string, LibraryUnit>, id: string, above: string): boolean => {
  for (let at = units.get(id); at !== undefined; at = units.get(at.parentId ?? '')) {
    if (at.id === above) return true
  }
  return false
}

interface Saving {
  /** whether the file it came as may be opened as well; missing where there is no such file */
  readonly original?: boolean
  readonly saving: boolean
  readonly failure: string | null
  readonly onSave: (change: SharingChange & { readonly token: string }) => void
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
        key={`${shared.data.token} ${String(of.original)}`}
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
  original,
  units,
  saving,
  failure,
  onSave,
  onClose,
}: Saving & { readonly shared: Shared; readonly units: readonly LibraryUnit[] }) {
  const [chosen, setChosen] = useState<readonly string[]>(() => shared.units.map(({ id }) => id))
  const [open, setOpen] = useState(original)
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
  const change: SharingChange = {
    unitIds: same ? null : chosen,
    original: open === undefined || open === original ? null : open,
  }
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
            disabled={(change.unitIds === null && change.original === null) || saving}
            onClick={() => onSave({ token: shared.token, ...change })}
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
      {open !== undefined && <OriginalSwitch open={open} onChange={setOpen} />}
      <Feedback message={failure} />
    </FormDialog>
  )
}
