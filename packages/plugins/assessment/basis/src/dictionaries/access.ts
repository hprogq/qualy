import { Effect } from 'effect'
import { sql } from 'kysely'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied, type Rbac } from '@qualy/rbac-contract/effect'
import { keptBy, shelf } from '../charters/access.ts'
import type { LibraryContext } from '../charters/context.ts'
import { DictionaryNotFound } from '../errors.ts'
import { reachOver } from '../offering/reach.ts'
import { MANAGE } from '../permissions.ts'
import { type DictionaryRecord, dictionaryOf, editionOf } from './db.ts'

// Who may do what with a dictionary, which is the same as with a charter: the
// permission is one, and so is what a unit offers another.

export const reach = reachOver(
  sql`select tenant_id, dictionary_id as what, org_node_id from dictionary_shares`,
)

/** a dictionary named `d` with its unit named `n`, as columns of a query */
export const UNIT = {
  id: sql.ref<string | null>('n.id'),
  tenantId: sql.ref<string | null>('n.tenant_id'),
  path: sql.ref<string | null>('n.path'),
}
export const DICTIONARY_ID = sql.ref<string | null>('d.id')

export interface SeenDictionary {
  readonly dictionary: DictionaryRecord
  readonly unit: { readonly id: string; readonly name: string }
  /** whether they keep it */
  readonly keeps: boolean
}

export const makeDictionaryAccess = ({ access }: LibraryContext, rbac: Rbac['Service']) => {
  const seen = Effect.fnUntraced(function* (as: Principal, id: string) {
    const scope = yield* access.reachOf(as)
    if (access.isEmpty(scope)) return yield* new DictionaryNotFound()
    const found = yield* shelf.query((k) =>
      k
        .selectFrom('Dictionary as d')
        .innerJoin('OrgNode as n', (join) =>
          join.onRef('n.tenantId', '=', 'd.tenantId').onRef('n.id', '=', 'd.orgNodeId'),
        )
        .select(['n.id', 'n.name', keptBy(scope, UNIT).as('keeps')])
        .where('d.tenantId', '=', as.tenantId)
        .where('d.id', '=', id)
        .where(reach.thereFor(scope, DICTIONARY_ID, UNIT))
        .executeTakeFirst(),
    )
    const dictionary = found === undefined ? null : yield* dictionaryOf(as.tenantId, id)
    if (found === undefined || dictionary === null) return yield* new DictionaryNotFound()
    const { keeps } = found
    // what has not been published is there for its keepers alone
    if (!keeps && dictionary.currentEditionId === null) return yield* new DictionaryNotFound()
    return {
      dictionary,
      unit: { id: found.id, name: found.name },
      keeps,
    } satisfies SeenDictionary
  })

  /**
   * One somebody goes on to change, held until their transaction ends: first
   * the tenant, then the dictionary, and only then is it asked whether they
   * keep it.
   */
  const hold = Effect.fnUntraced(function* (as: Principal, id: string) {
    yield* access.holdTenant(as.tenantId)
    const dictionary = yield* dictionaryOf(as.tenantId, id, true)
    if (dictionary === null) return yield* new DictionaryNotFound()
    if (!(yield* rbac.canAt(as, MANAGE, dictionary.orgNodeId))) {
      // one that comes to them may be read, and is said to be somebody else's
      yield* seen(as, id)
      return yield* new AccessDenied({ reason: 'kept by another unit' })
    }
    return dictionary
  })

  /**
   * An edition as somebody may read it: the one that is named, or the one they
   * work with. What nobody published is its keepers' alone.
   */
  const readable = Effect.fnUntraced(function* (as: Principal, id: string, editionId?: string) {
    const { dictionary, keeps } = yield* seen(as, id)
    const usual = (keeps ? dictionary.draftEditionId : null) ?? dictionary.currentEditionId
    const wanted = editionId ?? usual
    const edition = wanted === null ? null : yield* editionOf(as.tenantId, wanted)
    if (edition === null || edition.dictionaryId !== id || (edition.state === 'draft' && !keeps)) {
      return yield* new DictionaryNotFound()
    }
    return edition
  })

  return { seen, hold, readable }
}

export type DictionaryAccess = ReturnType<typeof makeDictionaryAccess>
