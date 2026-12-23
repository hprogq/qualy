import { useState } from 'react'
import { Effect } from 'effect'
import { assertNever, formatPlatformFailure as formatError } from '@qualy/web-i18n'
import { useApi, useApiMutation, useRunApi } from '@qualy/web-runtime'
import { toast } from '@qualy/ui/toast'

import { assessmentApi } from '../api.ts'
import { type ItemDto } from '../entry/model.ts'
import { type TreeGroup } from './paper.ts'
import { scoringIncompatibleValues } from './scoring-refusals.ts'
import { sortOrdersAfterDrop, type StructureRow } from './structure.ts'
import * as m from '#messages'

// What is changed from the paper's own table: a question put to use,
// brought back or deleted, and a row dropped somewhere else.
//
// A drop is made durable row by row, and only the rows whose place actually
// changed are written, so an idle drag costs nothing.

/**
 * What a refused publish or restore actually says.
 *
 * The api answers with the save's own refusal, whose sentence is about
 * saving; nobody pressed save. The question's own problems are what the
 * reader needs, so they are named when the refusal carries them.
 */
const refusedPublish = (error: unknown): string => {
  const issues = (error as { issues?: readonly { path: string; reason: string }[] }).issues
  return Array.isArray(issues) && issues.length > 0
    ? issues.map((issue) => `${issue.path}: ${issue.reason}`).join('; ')
    : formatError(error)
}

/** a question dropped into another group of a running round, waiting for its reason */
export interface PendingMove {
  readonly itemId: string
  readonly groupId: string
  readonly orderedItemIds: readonly string[]
}

export type DropEdge = 'before' | 'after' | 'into'

export function useStructureEdits({
  batchId,
  batchStatus,
  groups,
  items,
  version,
  onChanged,
  onDeleted,
}: {
  batchId: string
  batchStatus: string
  groups: readonly TreeGroup[]
  items: readonly ItemDto[]
  /**
   * The tree every save of the groups states it was composed against; null
   * before the first read lands, when the api refuses rather than guess.
   */
  version: number | null
  /** read the round again */
  onChanged: () => Promise<unknown>
  onDeleted: (itemId: string) => void
}) {
  const api = useApi(assessmentApi)
  const run = useRunApi()
  const [pendingMove, setPendingMove] = useState<PendingMove | null>(null)

  const activate = useApiMutation({
    mutationFn: ({ itemId }: { itemId: string; saying: string }) =>
      api.assessment.setItemStatus({ params: { itemId }, payload: { status: 'active' } }),
    onSuccess: (_result, { saying }) => {
      toast.success(saying)
      void onChanged()
    },
    onError: (error) => toast.error(refusedPublish(error)),
  })

  const remove = useApiMutation({
    mutationFn: (itemId: string) => api.assessment.deleteItem({ params: { itemId } }),
    onSuccess: (_result, itemId) => {
      onDeleted(itemId)
      void onChanged()
    },
    onError: (error) => {
      switch (error._tag) {
        case 'ASSESSMENT_BATCH_READ_ONLY':
          toast.error(m.error_batchReadOnly())
          return
        case 'ASSESSMENT_ITEM_ACTION_REFUSED':
          toast.error(m.error_itemActionRefused())
          return
        case 'ASSESSMENT_ITEM_NOT_FOUND':
          toast.error(m.error_itemNotFound())
          return
        default:
          assertNever(error)
      }
    },
  })

  const moveItem = useApiMutation<
    void,
    Effect.Error<ReturnType<typeof api.assessment.updateItem>>,
    PendingMove & { reason: string | null }
  >({
    mutationFn: async (input) => {
      const sequence = input.orderedItemIds.flatMap((id) => {
        const current = items.find((item) => item.id === id)
        return current === undefined
          ? []
          : [{ id, sortOrder: current.sortOrder, voided: current.status === 'voided' }]
      })
      // a voided question keeps the place it had: nothing about it may be
      // written any more, its place in the order included, so the live ones
      // are numbered around it
      const placed = sortOrdersAfterDrop(sequence)
      for (const id of input.orderedItemIds) {
        const current = items.find((item) => item.id === id)
        const sortOrder = placed.get(id)
        if (current === undefined || sortOrder === undefined) continue
        const movedGroup = id === input.itemId && current.scoreGroupId !== input.groupId
        if (current.sortOrder !== sortOrder || movedGroup) {
          await run(
            api.assessment.updateItem({
              params: { itemId: id },
              payload: {
                sortOrder,
                ...(movedGroup ? { scoreGroupId: input.groupId } : {}),
                // where a live question counts is scoring semantics, and the
                // api refuses to move one on a running round unsaid
                ...(movedGroup && input.reason !== null ? { reason: input.reason } : {}),
              },
            }),
          )
        }
      }
    },
    onSettled: () => void onChanged(),
    onError: (error) => {
      let failure: string
      switch (error._tag) {
        case 'ASSESSMENT_BATCH_NOT_FOUND':
          failure = m.error_batchNotFound()
          break
        case 'ASSESSMENT_BATCH_READ_ONLY':
          failure = m.error_batchReadOnly()
          break
        case 'ASSESSMENT_ITEM_CHANGE_DECISION_REQUIRED':
          failure = m.error_itemChangeDecisionRequired()
          break
        case 'ASSESSMENT_ITEM_CONFIG_INVALID':
          failure = m.error_itemConfigInvalid()
          break
        case 'ASSESSMENT_ITEM_NOT_FOUND':
          failure = m.error_itemNotFound()
          break
        case 'ASSESSMENT_ITEM_SCORING_INCOMPATIBLE':
          failure = m.error_itemScoringIncompatible(scoringIncompatibleValues(error))
          break
        case 'ASSESSMENT_SCORING_UNAVAILABLE':
          failure = m.error_scoringUnavailable()
          break
        default:
          assertNever(error)
      }
      toast.error(failure)
      void onChanged()
    },
  })

  const reorderGroups = useApiMutation({
    mutationFn: (input: { parentId: string | null; orderedGroupIds: readonly string[] }) =>
      api.assessment.replaceScoreGroups({
        params: { batchId },
        payload: {
          groups: groups.map((group) => ({
            id: group.id,
            parentGroupId: group.parentGroupId,
            name: group.name,
            cap: group.cap,
            floor: group.floor,
            sortOrder:
              group.parentGroupId === input.parentId
                ? input.orderedGroupIds.indexOf(group.id)
                : group.sortOrder,
          })),
          expectedVersion: version ?? 0,
        },
      }),
    onSuccess: () => void onChanged(),
    onError: (error) => {
      let failure: string
      switch (error._tag) {
        case 'ASSESSMENT_BATCH_NOT_FOUND':
          failure = m.error_batchNotFound()
          break
        case 'ASSESSMENT_BATCH_READ_ONLY':
          failure = m.error_batchReadOnly()
          break
        case 'ASSESSMENT_SCORE_GROUP_INVALID':
          failure = m.error_scoreGroupInvalid()
          break
        case 'ASSESSMENT_SCORE_GROUP_VERSION_CONFLICT':
          failure = m.error_scoreGroupVersionConflict()
          break
        default:
          assertNever(error)
      }
      toast.error(failure)
      void onChanged()
    },
  })

  const parentOf = (row: StructureRow): string | null =>
    row.kind === 'group'
      ? (groups.find((one) => one.id === row.id)?.parentGroupId ?? null)
      : (items.find((one) => one.id === row.id)?.scoreGroupId ?? null)
  // A section is reordered among its siblings by dragging, and nothing more:
  // moving one under another parent changes what its cap covers, and that
  // is a change the section's own editor asks a reason for.
  const accepts = (dragged: StructureRow, target: StructureRow, edge: DropEdge) =>
    dragged.kind !== 'group' || (edge !== 'into' && parentOf(target) === parentOf(dragged))

  // a dropped row lands where the line was drawn: inside a group, or beside
  // the row it was dropped on, in that row's own group
  const move = (dragged: StructureRow, target: StructureRow, edge: DropEdge) => {
    if (dragged.kind === 'draft' || !accepts(dragged, target, edge)) return
    const landing = edge === 'into' ? target.id : parentOf(target)
    if (landing === null) return
    const among = (siblings: string[]) => {
      const at = edge === 'into' ? siblings.length : siblings.indexOf(target.id)
      siblings.splice(at < 0 ? siblings.length : edge === 'before' ? at : at + 1, 0, dragged.id)
      return siblings
    }

    if (dragged.kind === 'group') {
      const orderedGroupIds = among(
        groups
          .filter((one) => one.parentGroupId === landing && one.id !== dragged.id)
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map((one) => one.id),
      )
      reorderGroups.mutate({ parentId: landing, orderedGroupIds })
      return
    }
    const moved = items.find((one) => one.id === dragged.id)
    if (moved?.status === 'voided') return
    const drop: PendingMove = {
      itemId: dragged.id,
      groupId: landing,
      orderedItemIds: among(
        items
          .filter((one) => one.scoreGroupId === landing && one.id !== dragged.id)
          .map((one) => one.id),
      ),
    }
    // a drop that crosses groups on a running round waits for its sentence
    if (
      moved !== undefined &&
      moved.scoreGroupId !== landing &&
      batchStatus === 'active' &&
      moved.status === 'active'
    ) {
      setPendingMove(drop)
      return
    }
    moveItem.mutate({ ...drop, reason: null })
  }

  return {
    publish: (itemId: string) => activate.mutate({ itemId, saying: m.items_published() }),
    restore: (itemId: string) => activate.mutate({ itemId, saying: m.items_restored() }),
    remove: (itemId: string) => remove.mutate(itemId),
    removing: remove.isPending,
    accepts,
    move,
    moving: moveItem.isPending,
    pendingMove,
    onMoveReason: (reason: string) => {
      if (pendingMove !== null) moveItem.mutate({ ...pendingMove, reason })
      setPendingMove(null)
    },
    onMoveStopped: () => {
      setPendingMove(null)
      void onChanged()
    },
  }
}
