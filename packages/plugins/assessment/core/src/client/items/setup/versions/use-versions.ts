import { useMemo } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { cursorPages, useApi, useApiQuery, useRunApi } from '@qualy/web-runtime'
import type { ApiResult } from '@qualy/web-runtime/api'
import { assessmentApi } from '../../../api.ts'
import { type Change, compareDrafts } from '../../editor/compare.ts'
import { draftOf, draftOfVersion } from '../../editor/draft/reading.ts'
import type { Draft } from '../../editor/draft/shape.ts'
import { calculatorOf } from '../../editor/reads.ts'
import type { Setup } from '../setup.ts'

// What a question was: every version that was saved, the newest first, and
// what each changed about the one before; and what is changed and not saved
// yet, in the same words.

export type VersionRecord = ApiResult<
  typeof assessmentApi,
  'assessment',
  'listItemRevisions'
>['revisions'][number]

type Kept = Readonly<Record<string, unknown>>

/** two compositions of a question beside each other, whatever is told apart of them */
export interface Compared {
  readonly changes: readonly Change[]
  /** what others keep of it, before and after; null where that is as it is saved */
  readonly was: Kept | null
  readonly now: Kept
}

export interface Version {
  readonly record: VersionRecord
  readonly draft: Draft
  /** beside the one before; null for the first, or while that one is not read */
  readonly compared: Compared | null
  /** the one the question began with */
  readonly first: boolean
}

/** the list of versions there are, a page of them at a time */
export const useVersionList = (itemId: string | null) => {
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const run = useRunApi()
  return useInfiniteQuery({
    queryKey: [
      ...query.assessment.listItemRevisions.key({ params: { itemId: itemId ?? '' }, query: {} }),
      'history',
    ],
    queryFn: ({ pageParam }) =>
      run(
        api.assessment.listItemRevisions({
          params: { itemId: itemId ?? '' },
          query: pageParam === undefined ? {} : { cursor: pageParam },
        }),
      ),
    enabled: itemId !== null,
    ...cursorPages,
  })
}

export const useVersions = ({ question, naming }: Setup) => {
  const { item, groups, options, draft } = question
  const read = useVersionList(item?.id ?? null)
  const ruleNow = JSON.stringify(calculatorOf(draft))
  const versions = useMemo((): readonly Version[] => {
    if (item === null) return []
    const records = (read.data?.pages ?? []).flatMap((page) => page.revisions)
    const drafts = records.map((record) => draftOfVersion(item, record, groups, options))
    return records.map((record, at) => {
      const [now, was, before] = [drafts[at]!, drafts[at + 1], records[at + 1]]
      // the parameters are named by the rule in hand, where it is the same rule
      const contract = JSON.stringify(calculatorOf(now)) === ruleNow ? naming.contract : null
      return {
        record,
        draft: now,
        compared:
          was === undefined || before === undefined
            ? null
            : {
                changes: compareDrafts(was, now, { ...naming, contract }),
                was: before.parts ?? {},
                now: record.parts ?? {},
              },
        first: before === undefined && !read.hasNextPage,
      }
    })
  }, [read.data, read.hasNextPage, item, groups, options, naming, ruleNow])
  return { read, versions }
}

/** what is changed and not saved yet; null while nothing is, or it was never saved */
export const useUnsaved = ({ question, naming }: Setup): Compared | null => {
  const { item, dirty, proposed, draft, parts, groups, options } = question
  const standing = useMemo(
    () => (item === null ? null : draftOf(item, groups, options)),
    [item, groups, options],
  )
  return useMemo(
    () =>
      standing === null || !(dirty || proposed !== undefined)
        ? null
        : {
            changes: compareDrafts(standing, draft, naming),
            was: null,
            now: Object.fromEntries(Object.entries(parts).map(([key, { held }]) => [key, held])),
          },
    [standing, dirty, proposed, draft, parts, naming],
  )
}
