import { Effect } from 'effect'
import type { EditionRow } from './db.ts'
import { db } from './db.ts'

// Whether a file that came in is one that is here already, or a later edition
// of it. It is only said; whoever brought it in decides.

/** a title without what sets one edition of it apart: years, and what stands in brackets */
export const titleOf = (title: string): string =>
  title
    .normalize('NFKC')
    .replace(/[（(〔[][^）)〕\]]*[）)〕\]]/gu, '')
    .replace(/\d{4}(?:\s*年)?|[\s\p{P}]/gu, '')
    .toLowerCase()

export const likenessOf = Effect.fn('Library.likenessOf')(function* (
  tenantId: string,
  edition: Pick<EditionRow, 'id' | 'charterId' | 'number' | 'likeness'>,
  { title, digest }: { readonly title: string; readonly digest: string | undefined },
) {
  const NONE = { likelyOf: null, likeness: null } as const
  // it is an edition of something by somebody's own word, or they said it is not
  if (edition.number > 1 || edition.likeness === 'refused') return {}
  const others = yield* db.query((k) =>
    k
      .selectFrom('CharterEdition as e')
      .innerJoin('Charter as c', (join) =>
        join.onRef('c.tenantId', '=', 'e.tenantId').onRef('c.id', '=', 'e.charterId'),
      )
      .select(['e.charterId', 'e.title', 'e.digest', 'c.currentEditionId', 'e.id'])
      .where('e.tenantId', '=', tenantId)
      .where('e.charterId', '!=', edition.charterId)
      .where('e.state', 'in', ['published', 'replaced', 'proofreading'])
      .where('c.withdrawnAt', 'is', null)
      .orderBy('e.createdAt', 'desc')
      .limit(2_000)
      .execute(),
  )
  const same = digest === undefined ? undefined : others.find((one) => one.digest === digest)
  if (same !== undefined) return { likelyOf: same.charterId, likeness: 'same' } as const
  const named = titleOf(title)
  const later = others.find(
    (one) => one.currentEditionId === one.id && named !== '' && titleOf(one.title) === named,
  )
  return later === undefined ? NONE : ({ likelyOf: later.charterId, likeness: 'later' } as const)
})
