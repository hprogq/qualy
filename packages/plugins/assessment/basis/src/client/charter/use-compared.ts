import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi, type Charter, type Edition } from '../api.ts'
import { sumsOf } from './change-sums.ts'
import { comparisonRead } from './reads.ts'
import { isUnread } from './standing.ts'
import * as m from '#messages'

/** the edition one is held against: the one before it, where there is any */
export const editionBefore = ({ editions }: Charter, of: Edition): Edition | undefined =>
  editions.find(({ number }) => number < of.number)

/** what an edition of a charter says otherwise than the one before it */
export const useCompared = (
  charter: Charter,
  of: Edition,
  /** those that stayed as they were as well */
  all: boolean,
) => {
  const query = useApiQuery(basisApi).assessmentBasis
  const before = editionBefore(charter, of)
  // nobody knows what it says before its file has been read
  const unread = isUnread(of)
  const read = useQuery({
    ...query.compareCharterEditions.queryOptions(
      comparisonRead(charter.id, { from: before?.id ?? '', to: of.id, all }),
    ),
    enabled: before !== undefined && !unread,
    // the lines that are there stay until the others are
    placeholderData: (known) => known,
  })
  const { changed, added, removed } = sumsOf(read.data?.changes ?? [])
  return {
    before,
    unread,
    read,
    same: changed + added + removed === 0,
    /** how many were changed, came and went, each in words, and nothing of what none is */
    sums:
      read.data === undefined
        ? []
        : [
            ...(changed === 0 ? [] : [m.publish_clausesChanged({ count: changed })]),
            ...(added === 0 ? [] : [m.publish_clausesAdded({ count: added })]),
            ...(removed === 0 ? [] : [m.publish_clausesRemoved({ count: removed })]),
          ],
  }
}

export type Compared = ReturnType<typeof useCompared>
