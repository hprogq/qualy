import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { Feedback, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { UnitsField } from '@qualy/web-table/units-field'
import { basisApi, type LibraryUnit } from '../api.ts'
import { refusalWords } from '../words/refusal-words.ts'
import { charterRead } from './reads.ts'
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

interface Shared {
  readonly units: readonly { readonly id: string; readonly name: string }[]
  readonly token: string
}

/** whether one unit is another or stands under it */
const under = (units: ReadonlyMap<string, LibraryUnit>, id: string, above: string): boolean => {
  for (let at = units.get(id); at !== undefined; at = units.get(at.parentId ?? '')) {
    if (at.id === above) return true
  }
  return false
}

function SharingForm({
  charterId,
  shared,
  units,
  onClose,
}: {
  readonly charterId: string
  readonly shared: Shared
  /** the units the reader may offer it to */
  readonly units: readonly LibraryUnit[]
  readonly onClose: () => void
}) {
  const { assessmentBasis } = useApi(basisApi)
  const query = useApiQuery(basisApi)
  const queryClient = useQueryClient()
  const [chosen, setChosen] = useState<readonly string[]>(() => shared.units.map(({ id }) => id))
  const [failure, setFailure] = useState<string | null>(null)
  const known = new Map(units.map((unit) => [unit.id, unit]))
  // one it is offered to that the reader cannot offer to is still said by its name
  const listed = [
    ...units,
    ...shared.units
      .filter(({ id }) => !known.has(id))
      .map(({ id, name }) => ({ id, name, parentId: null, depth: 0 })),
  ].map((unit) => ({ ...unit, many: 0, within: 0 }))
  const save = useApiMutation({
    mutationFn: () =>
      assessmentBasis.putCharterSharing({
        params: { charterId },
        payload: { token: shared.token, unitIds: chosen },
      }),
    onMutate: () => setFailure(null),
    onSuccess: () => {
      toast.success(m.sharing_saved())
      onClose()
    },
    onError: (error) => setFailure(refusalWords(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: query.assessmentBasis.key() }),
  })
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
          <Button disabled={same || save.isPending} onClick={() => save.mutate()}>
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

/** which other units a charter is offered to */
export function SharingDialog({
  charterId,
  open,
  onClose,
}: {
  readonly charterId: string
  readonly open: boolean
  readonly onClose: () => void
}) {
  const query = useApiQuery(basisApi).assessmentBasis
  const shared = useQuery({
    ...query.getCharterSharing.queryOptions(charterRead(charterId)),
    enabled: open,
  })
  const units = useQuery({ ...query.listCharterUnits.queryOptions(), enabled: open })
  if (!open || shared.data === undefined || units.data === undefined) return null
  return (
    <SharingForm
      key={shared.data.token}
      charterId={charterId}
      shared={shared.data}
      units={units.data.units}
      onClose={onClose}
    />
  )
}
