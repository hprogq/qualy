import { Effect } from 'effect'
import type { EpochMillis } from '../phase/engine/types.ts'
import type { EntryChannel } from './channels.ts'
import { groupsOf } from './group-db.ts'
import type { Handled } from './handled.ts'
import type { ItemRevisionRow, ItemRow } from './db.ts'

// A question and its section as they are read.

export interface ItemRevisionView {
  readonly id: string
  readonly revisionNo: number
  readonly entryChannels: readonly EntryChannel[]
  readonly formConfig: unknown
  readonly scoringConfig: unknown
  readonly reviewPolicy: unknown
  readonly displayConfig: unknown
  readonly reason: string | null
  readonly createdAt: EpochMillis
}

/** a revision as the question's history lists it */
export interface ItemRevisionRecord extends ItemRevisionView {
  readonly authorName: string | null
  /** what other plugins kept of the question then, each under its own name */
  readonly parts: Readonly<Record<string, unknown>>
  /** what became of the claims there were; null where nothing had to */
  readonly handled: Handled | null
}

export interface ItemView {
  readonly id: string
  readonly batchId: string
  readonly itemType: string
  readonly title: string
  readonly scoreGroupId: string
  readonly maxEntries: number | null
  readonly sortOrder: number
  readonly status: 'draft' | 'active' | 'voided'
  /** why the question was withdrawn; a withdrawn question says so wherever
   * it is read, and a reason nobody can see is a reason nobody trusts */
  readonly voidReason: string | null
  readonly currentRevision: ItemRevisionView | null
  readonly createdAt: EpochMillis
}

export interface ScoreGroupView {
  readonly id: string
  readonly parentGroupId: string | null
  readonly name: string
  readonly cap: string | null
  readonly floor: string | null
  readonly sortOrder: number
  readonly itemCount: number
}

export const toRevisionView = (row: ItemRevisionRow): ItemRevisionView => ({
  id: row.id,
  revisionNo: row.revisionNo,
  entryChannels: row.entryChannels,
  formConfig: row.formConfig,
  scoringConfig: row.scoringConfig,
  reviewPolicy: row.reviewPolicy,
  displayConfig: row.displayConfig,
  reason: row.reason,
  createdAt: row.createdAt,
})

export const toView = (row: ItemRow, revision: ItemRevisionRow | null): ItemView => ({
  id: row.id,
  batchId: row.batchId,
  itemType: row.itemType,
  title: row.title,
  scoreGroupId: row.scoreGroupId,
  maxEntries: row.maxEntries,
  sortOrder: row.sortOrder,
  status: row.status,
  voidReason: row.voidReason,
  currentRevision: revision === null ? null : toRevisionView(revision),
  createdAt: row.createdAt,
})

export const groupsView = (tenantId: string, batchId: string) =>
  groupsOf(tenantId, batchId).pipe(
    Effect.map((rows) =>
      rows.map((row): ScoreGroupView => ({
        id: row.id,
        parentGroupId: row.parentGroupId,
        name: row.name,
        cap: row.cap,
        floor: row.floor,
        sortOrder: row.sortOrder,
        // the questions the group asks, not the ones filed under it: this
        // view reaches everybody who may read the round, and a draft is
        // neither theirs to see nor worth anything against the cap
        itemCount: row.activeItemCount,
      })),
    ),
  )
