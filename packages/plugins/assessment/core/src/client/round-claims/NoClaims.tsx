import { Table2Icon, UserSearchIcon } from 'lucide-react'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { Button } from '@qualy/ui/button'
import { assessmentApi } from '../api.ts'
import { NothingHere } from '../review/desk/NothingHere.tsx'
import { contentsRead } from './reads.ts'
import type { ClaimsGo } from './use-claims-go.ts'
import type { RoundClaims } from './use-round-claims.ts'
import * as m from '#messages'

// A list with nothing in it: nothing was filed here, nothing by the people
// somebody chose, or nothing that is what they asked for.

export function NoClaims({
  work,
  go,
  onClear,
}: {
  work: RoundClaims
  go: ClaimsGo
  /** the list is narrowed, and this is how it is narrowed to nothing again */
  onClear?: (() => void) | undefined
}) {
  const { place, item, counts, batch } = work
  const query = useApiQuery(assessmentApi)
  // the names of the people chosen, and what they filed elsewhere, are in what
  // the contents beside the sheet were read with
  const contents = useQuery(
    query.assessment.getClaimContents.queryOptions(contentsRead(batch.id, place)),
  )
  if (onClear !== undefined)
    return (
      <NothingHere
        state="narrowed"
        title={m.queue_noMatch()}
        says={m.queue_noMatchSays()}
        onClear={onClear}
      />
    )
  if (place.people.length > 0) {
    const people = contents.data?.people ?? []
    const name = people.length === 1 ? people[0]!.name : m.records_thePicked()
    const elsewhere = [...counts.values()].reduce((all, one) => all + one.all, 0)
    return (
      <NothingHere
        state="none"
        told="nobody"
        icon={UserSearchIcon}
        title={(place.itemId === null ? m.records_noneOf : m.records_noneOn)({ name })}
        says={elsewhere > 0 ? m.records_elsewhere({ count: elsewhere }) : m.records_noneSays()}
      >
        {place.itemId !== null && elsewhere > 0 && (
          <Button variant="outline" onClick={() => go.toClaims(null, 'records', {}, 'replace')}>
            {m.records_seeAll()}
          </Button>
        )}
      </NothingHere>
    )
  }
  return (
    <NothingHere
      state={item?.status === 'voided' ? 'shut' : 'none'}
      icon={Table2Icon}
      title={m.records_none()}
      says={(item?.status === 'voided'
        ? m.records_noneVoided
        : batch.status === 'draft'
          ? m.records_noneDraft
          : m.records_noneSays)()}
    />
  )
}
