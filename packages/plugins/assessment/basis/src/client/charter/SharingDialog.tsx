import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { Effect } from 'effect'
import { toast } from '@qualy/ui/toast'
import { useApi, useApiMutation, useApiQuery, useRunApi } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi } from '../api.ts'
import { type SharingChange, SharingWindow } from '../kit/SharingWindow.tsx'
import { refusalWords } from '../words/refusal-words.ts'
import { charterRead } from './reads.ts'
import * as m from '#messages'

/** which other units a charter is offered to, and whether its file may be opened with its clauses */
export function SharingDialog({
  charterId,
  original,
  open,
  onClose,
}: {
  readonly charterId: string
  readonly original: boolean
  readonly open: boolean
  readonly onClose: () => void
}) {
  const { assessmentBasis } = useApi(basisApi)
  const run = useRunApi()
  const query = useApiQuery(basisApi).assessmentBasis
  const queryClient = useQueryClient()
  const [failure, setFailure] = useState<string | null>(null)
  const shared = useQuery({
    ...query.getCharterSharing.queryOptions(charterRead(charterId)),
    enabled: open,
  })
  const units = useQuery({ ...query.listCharterUnits.queryOptions(), enabled: open })
  const save = useApiMutation<
    void,
    | Effect.Error<ReturnType<typeof assessmentBasis.putCharterSharing>>
    | Effect.Error<ReturnType<typeof assessmentBasis.openCharterOriginal>>,
    SharingChange & { readonly token: string }
  >({
    mutationFn: async ({ token, unitIds, original: opened }) => {
      const params = { charterId }
      // somebody else may have changed the units: then none of it is done
      if (unitIds !== null) {
        await run(assessmentBasis.putCharterSharing({ params, payload: { token, unitIds } }))
      }
      if (opened !== null) {
        await run(assessmentBasis.openCharterOriginal({ params, payload: { open: opened } }))
      }
    },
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
      original={original}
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
