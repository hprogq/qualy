import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { UnitPath } from '@qualy/ui/unit-path'
import { formatDateTime, useLocale } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import * as m from '#messages'
import { assessmentApi } from '../../api.ts'
import { useBatchZone } from '../../batch/zone.ts'
import { unitChainOf, unitPathOf } from '../../roster/unit-path.ts'
import type { ParticipantDto, PersonFacts } from './model.ts'

/**
 * Where somebody stands, in names: the round's units as this reader may see
 * them, and the kinds of person. Both are optional reading - a unit whose
 * name is not given keeps its place on the path, and a reader who reads
 * neither sees the person without them. The units are the ones the list this
 * page was opened from reads, through the same door, and over everybody the
 * round admitted: somebody taken off it is still somewhere, even where nobody
 * left on the round stands beside them.
 */
export const usePersonFacts = (
  batchId: string,
  participant: ParticipantDto | undefined,
): PersonFacts => {
  const query = useApiQuery(assessmentApi)
  const locale = useLocale()
  const zone = useBatchZone()
  const numberName = useTerm(authTerms.businessNumber)
  const units = useQuery({
    ...query.assessment.listRosterUnits.queryOptions({
      params: { batchId },
      query: { reading: 'accounts', status: 'all' },
    }),
    staleTime: 60_000,
    retry: false,
  })
  const kinds = useQuery({
    ...query.assessment.listUserTypeOptions.queryOptions({}),
    staleTime: 300_000,
    retry: false,
  })
  // from the top down: the same path their row on the list shows, by the
  // same rule, and the whole chain a press away
  const unitNames = new Map((units.data?.units ?? []).map((unit) => [unit.id, unit.name] as const))
  const nameOf = (nodeId: string) => unitNames.get(nodeId)
  const known = participant !== undefined && units.data !== undefined
  const where = known
    ? unitPathOf(participant.anchorLineage, nameOf)
    : { steps: [], path: '', unknown: 0 }
  const since =
    participant === undefined
      ? null
      : participant.status === 'excluded' && participant.excludedAt !== null
        ? participant.excludedAt
        : participant.includedAt
  return {
    participant,
    numberName,
    number: participant?.businessNo ?? m.roster_noBusinessNo({ businessNo: numberName }),
    unit:
      where.steps.length === 0 ? null : (
        <UnitPath
          steps={where.steps}
          chain={{
            label: m.roster_units(),
            closeLabel: commonMessages.action_close(),
            levels: known ? unitChainOf(participant.anchorLineage, nameOf) : [],
          }}
        />
      ),
    path: where.path,
    unknown: where.unknown,
    kind: (kinds.data?.userTypes ?? []).find((one) => one.id === participant?.userTypeId)?.name,
    since: since === null ? '' : formatDateTime(new Date(since), locale, 'short-date', zone),
  }
}
