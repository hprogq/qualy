import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from '@qualy/ui/toast'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi } from '../api.ts'
import { SharingWindow } from '../kit/SharingWindow.tsx'
import { dictionaryWords } from '../words/dictionary-words.ts'
import { dictionaryRead } from './reads.ts'
import * as m from '#messages'

/** which other units a dictionary is offered to */
export function SharingDialog({
  dictionaryId,
  open,
  onClose,
}: {
  readonly dictionaryId: string
  readonly open: boolean
  readonly onClose: () => void
}) {
  const { assessmentBasis } = useApi(basisApi)
  const query = useApiQuery(basisApi).assessmentBasis
  const queryClient = useQueryClient()
  const [failure, setFailure] = useState<string | null>(null)
  const shared = useQuery({
    ...query.getDictionarySharing.queryOptions(dictionaryRead(dictionaryId)),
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
    }) =>
      assessmentBasis.putDictionarySharing({
        params: { dictionaryId },
        payload: { token, unitIds },
      }),
    onMutate: () => setFailure(null),
    onSuccess: () => {
      toast.success(m.sharing_saved())
      onClose()
    },
    onError: (error) => setFailure(dictionaryWords(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: query.key() }),
  })
  if (!open) return null
  return (
    <SharingWindow
      shared={shared}
      units={units}
      saving={save.isPending}
      failure={failure}
      onSave={({ token, unitIds }) => unitIds !== null && save.mutate({ token, unitIds })}
      onClose={() => {
        setFailure(null)
        onClose()
      }}
    />
  )
}
