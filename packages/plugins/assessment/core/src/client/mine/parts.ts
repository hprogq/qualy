import { type Claim, LISTED, type ListedState, wordsOf } from '../claims/model.ts'
import { byDue, owedOf } from '../claims/owed.ts'
import type { FilingStage } from '../claims/own/window.ts'

// Which claims a list shows, and in what order: the parts of the page, each
// ordered by what matters in it.

export interface ClaimPart {
  readonly state: ListedState
  readonly claims: readonly Claim[]
}

export interface ListQuery {
  /** words to be found in a claim or its question */
  readonly find: string
  /** only the ones in this state */
  readonly only: ListedState | null
  /** only these: the ones with a result nobody has opened, or had while the list was narrowed */
  readonly among: ReadonlySet<string> | null
  /** what was new since the page was opened: it stands first, and stays there once read */
  readonly news: ReadonlySet<string>
}

/** when it was decided, or filed where it has not been */
const lately = (claim: Claim): number =>
  Date.parse(
    claim.entry.refusal?.at ??
      claim.entry.recognition?.createdAt ??
      claim.entry.currentRevision?.createdAt ??
      claim.entry.createdAt,
  )

export const partsOf = (
  claims: readonly Claim[],
  stages: readonly FilingStage[],
  query: ListQuery,
): readonly ClaimPart[] => {
  const find = query.find.trim().toLocaleLowerCase()
  const kept = claims.filter(
    (claim) =>
      claim.state !== 'gone' &&
      (query.among === null || query.among.has(claim.id)) &&
      (find === '' || find.split(/\s+/).every((word) => wordsOf(claim).includes(word))),
  )
  return LISTED.filter((state) => query.only === null || query.only === state).flatMap(
    (state): readonly ClaimPart[] => {
      const here = kept.filter((claim) => claim.state === state)
      if (here.length === 0) return []
      if (state === 'todo' || state === 'draft') {
        const due = new Map(here.map((claim) => [claim.id, owedOf(claim, stages)]))
        return [{ state, claims: here.toSorted((a, b) => byDue(due.get(a.id)!, due.get(b.id)!)) }]
      }
      // what is new stands first, then the latest
      return [
        {
          state,
          claims: here.toSorted(
            (a, b) =>
              Number(query.news.has(b.id)) - Number(query.news.has(a.id)) || lately(b) - lately(a),
          ),
        },
      ]
    },
  )
}
