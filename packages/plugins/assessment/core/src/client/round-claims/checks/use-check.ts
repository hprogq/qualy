import { useQueryClient } from '@tanstack/react-query'
import { formatPlatformFailure as formatError } from '@qualy/web-i18n'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { toast } from '@qualy/ui/toast'
import type { FindingKind } from '../../../round-claims/finding-kinds.ts'
import { assessmentApi } from '../../api.ts'
import type { ClaimsPlace } from '../reads.ts'
import type { FindingsDto } from '../use-round-claims.ts'
import * as m from '#messages'

type FoundDto = NonNullable<FindingsDto['differ']>['items'][number]

/** notes that somebody has looked at a finding as it stands, or takes the note back */
export const useCheck = (batchId: string, itemId: string, { by, on }: ClaimsPlace) => {
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const queryClient = useQueryClient()
  return useApiMutation({
    mutationFn: ({
      kind,
      found,
      checked,
    }: {
      kind: FindingKind
      found: FoundDto
      checked: boolean
    }) =>
      api.assessment.checkFinding({
        params: { batchId },
        payload: {
          itemId,
          kind,
          finding: found.key,
          stamp: found.stamp,
          // the fields it was found by belong to it; the other kinds have none
          ...(kind !== 'differ' || by === null ? {} : { by }),
          ...(kind !== 'differ' || on === null ? {} : { on }),
          checked,
        },
      }),
    onError: (error) =>
      toast.error(
        error._tag === 'ASSESSMENT_FINDING_CHANGED'
          ? m.records_findingChanged()
          : formatError(error),
      ),
    onSettled: () => {
      void queryClient.invalidateQueries({
        queryKey: query.assessment.getQuestionFindings.key({
          params: { batchId, itemId },
          query: {},
        }),
      })
      void queryClient.invalidateQueries({
        queryKey: query.assessment.getRoundFindings.key({ params: { batchId } }),
      })
    },
  })
}
