import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from '@qualy/ui/toast'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi } from '../api.ts'
import { SharingWindow } from '../kit/SharingWindow.tsx'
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
    mutationFn: (payload: { readonly token: string; readonly unitIds: readonly string[] }) =>
      assessmentBasis.putCharterSharing({ params: { charterId }, payload }),
    onMutate: () => setFailure(null),
    onSuccess: () => {
      toast.success(m.sharing_saved())
      onClose()
    },
    onError: (error) => setFailure(refusalWords(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: query.key() }),
  })
  if (!open) return null
  return (
    <SharingWindow
      shared={shared}
      units={units}
      saving={save.isPending}
      failure={failure}
      onSave={save.mutate}
      onClose={() => {
        setFailure(null)
        onClose()
      }}
    />
  )
}
