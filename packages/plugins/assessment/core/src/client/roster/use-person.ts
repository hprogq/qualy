import { useMemo } from 'react'
import { MAX_PAGE_SIZE } from '@qualy/api-kit'
import { useList } from '@qualy/web-i18n'
import { useApiQuery } from '@qualy/web-runtime'
import { useQueries, useQuery } from '@qualy/web-runtime/query'
import { assessmentApi } from '../api.ts'
import { stepWord } from '../claims/words.ts'
import { RING_OF, standingWord } from '../round-claims/standing.ts'
import type { ClaimDto } from '../round-claims/use-round-claims.ts'
import { useStandingAside } from '../round-claims/use-standing-aside.ts'
import { type StatedClaim, type Statement, statementOf } from '../score/statement.ts'
import { personClaimsRead } from './reads.ts'
import type { Roster } from './use-roster.ts'

// Everything there is about one person of a round: who they are, what their
// account comes to and every claim behind it, and what is still open.

/** how a claim that counts for nothing stands, as a count of such claims is told */
const offOf = ({ state, wants }: ClaimDto): StatedClaim['off'] => {
  switch (state) {
    case 'owner':
      return wants === 'supplement' ? 'asked' : 'returned'
    case 'review':
    case 'stuck':
      return 'review'
    case 'refused':
      return 'refused'
    default:
      return null
  }
}

/** the claims still to be dealt with, the ones that call for somebody the most first */
const waitsOf = (claims: readonly ClaimDto[]): readonly ClaimDto[] => {
  const turn = { stuck: 0, owner: 1, review: 2 } as const
  const rank = ({ state }: ClaimDto) => turn[state as keyof typeof turn]
  const at = (claim: ClaimDto) => {
    const said = claim.state === 'owner' ? claim.dueAt : claim.waitingSince
    return said === null ? Infinity : Date.parse(said)
  }
  return claims
    .filter((claim) => claim.state in turn && !claim.recorded)
    .toSorted((a, b) => rank(a) - rank(b) || at(a) - at(b))
}

export const usePerson = (work: Roster, personId: string | null) => {
  const { batch, begun, now } = work
  const query = useApiQuery(assessmentApi)
  const listed = useList()
  const asideOf = useStandingAside()
  const params = { batchId: batch.id, participantId: personId ?? '' }
  const some = personId !== null
  const member = useQuery({
    ...query.assessment.getParticipant.queryOptions({ params }),
    enabled: some,
  })
  const opens = member.data?.opensClaims === true
  const account = useQuery({
    ...query.assessment.getParticipantResult.queryOptions({ params }),
    enabled: some && begun,
  })
  const first = useQuery({
    ...query.assessment.listClaims.queryOptions(personClaimsRead(batch.id, params.participantId)),
    enabled: some && begun && opens,
  })
  // hardly anybody has more claims than one page holds, and nobody's are left out
  const pages = Math.ceil((first.data?.total ?? 0) / MAX_PAGE_SIZE)
  const rest = useQueries({
    queries: Array.from({ length: Math.max(0, pages - 1) }, (_, at) =>
      query.assessment.listClaims.queryOptions(
        personClaimsRead(batch.id, params.participantId, at + 2),
      ),
    ),
    combine: (reads) =>
      reads.some(({ data }) => data === undefined)
        ? undefined
        : reads.flatMap(({ data }) => data?.items ?? []),
  })
  const round = { params: { batchId: batch.id } }
  const items = useQuery({
    ...query.assessment.listItems.queryOptions(round),
    enabled: some && begun,
  })
  const groups = useQuery({
    ...query.assessment.listScoreGroups.queryOptions(round),
    enabled: some && begun,
  })
  const claims = useMemo(
    (): readonly ClaimDto[] | undefined =>
      first.data === undefined || rest === undefined ? undefined : [...first.data.items, ...rest],
    [first.data, rest],
  )
  const known = member.data?.opensClaims === false ? null : claims
  const statement = useMemo((): Statement | null => {
    if (account.data === undefined || items.data === undefined || known === undefined) return null
    return statementOf({
      account: account.data,
      items: items.data.items,
      claims:
        known?.map((claim) => ({
          id: claim.entryId,
          itemId: claim.itemId,
          question: claim.itemTitle,
          state: RING_OF[claim.state],
          name: claim.name,
          course: claim.total === 0 ? null : claim,
          fresh: false,
          worth: claim.worth,
          office: claim.recorded,
          off: offOf(claim),
          calls: claim.state === 'owner' || claim.state === 'stuck',
          says: [
            claim.state === 'review' && claim.step !== null
              ? stepWord(claim.step, listed)
              : standingWord(claim),
            // why it was refused is in the claim, and too long for its line
            claim.state === 'refused' ? null : (asideOf(claim, now, true)?.says ?? null),
          ]
            .filter((one) => one !== null)
            .join(' '),
        })) ?? null,
    })
    // the words are those of the page's one language and clock, however often they are asked for
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account.data, items.data, known, now])
  return {
    member,
    account,
    claims,
    /** the claims in the order the statement has them, and any it does not speak of after those */
    order: useMemo(() => {
      const stated = statement?.claims ?? []
      const told = new Set(stated)
      return [
        ...stated,
        ...(claims ?? []).flatMap(({ entryId }) => (told.has(entryId) ? [] : [entryId])),
      ]
    }, [statement, claims]),
    waits: claims === undefined ? [] : waitsOf(claims),
    items: items.data?.items ?? [],
    groups: groups.data?.groups ?? [],
    statement,
    /** something the account is told by has not been read, and will not be until it is asked again */
    failed: [member, account, first, items].find((read) => read.isError && read.data === undefined),
    again: () => {
      for (const read of [member, account, first, items, groups])
        if (read.isError) void read.refetch()
    },
    retrying: [member, account, first, items].some((read) => read.isFetching),
  }
}

export type Person = ReturnType<typeof usePerson>
