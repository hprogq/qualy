import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from '@qualy/ui/toast'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi } from '../api.ts'
import { SharingForm } from '../kit/SharingForm.tsx'
import { refusalWords } from '../words/refusal-words.ts'
import { charterRead } from './reads.ts'
import * as m from '#messages'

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
  const { assessmentBasis } = useApi(basisApi)
  const query = useApiQuery(basisApi).assessmentBasis
  const queryClient = useQueryClient()
  const [failure, setFailure] = useState<string | null>(null)
  const shared = useQuery({
    ...query.getCharterSharing.queryOptions(charterRead(charterId)),
    enabled: open,
  })
  const units = useQuery({ ...query.listCharterUnits.queryOptions(), enabled: open })
  const save = useApiMutation({
    mutationFn: ({
      token,
      unitIds,
    }: {
      readonly token: string
      readonly unitIds: readonly string[]
    }) => assessmentBasis.putCharterSharing({ params: { charterId }, payload: { token, unitIds } }),
    onMutate: () => setFailure(null),
    onSuccess: () => {
      toast.success(m.sharing_saved())
      onClose()
    },
    onError: (error) => setFailure(refusalWords(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: query.key() }),
  })
  if (!open || shared.data === undefined || units.data === undefined) return null
  const { token } = shared.data
  return (
    <SharingForm
      key={token}
      shared={shared.data}
      units={units.data.units}
      saving={save.isPending}
      failure={failure}
      onSave={(unitIds) => save.mutate({ token, unitIds })}
      onClose={() => {
        setFailure(null)
        onClose()
      }}
    />
  )
}
