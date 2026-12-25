import { centsOf } from './amounts.ts'
import type { FrozenAccount } from './content.ts'

// What one account came to beside an earlier one of the same person: which
// claims and questions count for something else, and what became of them.

/** a claim, or a question nobody files, that does not count for what it did */
export interface Move {
  /** null for what a question grants by itself */
  readonly entryId: string | null
  readonly itemId: string
  /** null where it counted for nothing */
  readonly from: string | null
  readonly to: string | null
  /** what it is determined as is not the same; without it only a rule can have changed */
  readonly redetermined: boolean
  /** how it stood in the later one; null for one that is not in it */
  readonly status: string | null
  readonly source: string | null
}

/** what every claim and every question of an account counts for, by what the line is about */
const countedOf = ({ account }: Pick<FrozenAccount, 'account'>) => {
  const counted = new Map<string, { entryId: string | null; itemId: string; value: string }>()
  for (const { kind, value, itemId, provenance } of account.lines) {
    if (itemId === undefined || (kind !== 'entry' && kind !== 'derived')) continue
    const entryId = provenance?.entryId ?? null
    counted.set(entryId ?? itemId, { entryId, itemId, value })
  }
  return counted
}

export const movesOf = (
  before: Pick<FrozenAccount, 'account' | 'claims'>,
  after: Pick<FrozenAccount, 'account' | 'claims'>,
): readonly Move[] => {
  const [was, is] = [countedOf(before), countedOf(after)]
  const claims = new Map(after.claims.map((claim) => [claim.entryId, claim]))
  const earlier = new Map(before.claims.map((claim) => [claim.entryId, claim]))
  return [...new Set([...is.keys(), ...was.keys()])].flatMap((key) => {
    const [from, to] = [was.get(key), is.get(key)]
    // what comes to nothing is the same as what is not there
    if (centsOf(from?.value ?? '0.00') === centsOf(to?.value ?? '0.00')) return []
    const { entryId, itemId } = (to ?? from)!
    const claim = entryId === null ? undefined : claims.get(entryId)
    return [
      {
        entryId,
        itemId,
        from: from?.value ?? null,
        to: to?.value ?? null,
        redetermined:
          entryId !== null &&
          (claim?.recognitionId ?? null) !== (earlier.get(entryId)?.recognitionId ?? null),
        status: claim?.status ?? null,
        source: claim?.source ?? earlier.get(entryId ?? '')?.source ?? null,
      },
    ]
  })
}
