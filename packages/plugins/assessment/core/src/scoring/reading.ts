import { Effect } from 'effect'
import { transaction } from '@qualy/plugin-database/server'
import { itemsOf, revisionsByIdOf } from '../item/db.ts'
import { groupsOf } from '../item/group-db.ts'
import type { Account, ScoredItem } from './accounts.ts'
import { participantEntries, type ScoredEntryRow } from './db.ts'
import { readScoringPlan } from './read-plan.ts'

/** which kinds of question grant an amount on their own */
export type ItemTypes = ReadonlyMap<string, { readonly interaction: string }>

/**
 * Every fact these accounts are built from, as of one moment.
 *
 * One snapshot. The default isolation would let each statement see its own
 * instant, so an administrator saving a question between two of them
 * produces an account assembled out of the old grouping and the new
 * arithmetic - a state the database never held. A provisional total is
 * allowed to be different a second later; it is not allowed to be
 * internally torn. What the accounts have in common is read once, however
 * many there are.
 *
 * The transaction ends before anything is evaluated: a calculator may run
 * for a while, and holding a connection open across it would put arbitrary
 * arithmetic inside a database transaction's lifetime.
 */
export const accountsOf = Effect.fnUntraced(function* (
  itemTypes: ItemTypes,
  tenantId: string,
  batchId: string,
  participantIds: readonly string[],
) {
  const read = yield* transaction(
    Effect.gen(function* () {
      const groups = yield* groupsOf(tenantId, batchId)
      const items = yield* itemsOf(tenantId, batchId)
      // by the exact revisions those items name, not by chasing the
      // pointer again: re-reading it is what let the plan come from a
      // later moment than the question it belongs to
      const revisions = yield* revisionsByIdOf(
        tenantId,
        items.flatMap((item) => (item.currentRevisionId === null ? [] : [item.currentRevisionId])),
      )
      const entries = yield* participantEntries(tenantId, batchId, participantIds)
      return { groups, items, revisions, entries }
    }),
    { isolation: 'repeatable read', readOnly: true },
  )
  const items = new Map<string, ScoredItem>()
  for (const item of read.items) {
    // an item that was never configured has no arithmetic and can
    // have no entries; it simply is not part of the account
    const revision =
      item.currentRevisionId === null ? undefined : read.revisions.get(item.currentRevisionId)
    if (revision === undefined) continue
    items.set(item.id, {
      id: item.id,
      title: item.title,
      scoreGroupId: item.scoreGroupId,
      sortOrder: item.sortOrder,
      status: item.status,
      createdAt: item.createdAt,
      plan: yield* Effect.orDie(readScoringPlan(revision)),
      derived: itemTypes.get(item.itemType)?.interaction === 'derived',
    })
  }
  const groups = read.groups.map((group) => ({
    id: group.id,
    parentGroupId: group.parentGroupId,
    name: group.name,
    cap: group.cap,
    floor: group.floor,
    sortOrder: group.sortOrder,
  }))
  const entries = new Map<string, ScoredEntryRow[]>(participantIds.map((id) => [id, []]))
  for (const entry of read.entries) entries.get(entry.participantId)!.push(entry)
  return (participantId: string): Account => ({
    groups,
    items,
    entries: entries.get(participantId) ?? [],
  })
})
