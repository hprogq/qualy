import { useMemo } from 'react'
import type { Effect } from 'effect'
import { assertNever, type UseCaseApiFailure } from '@qualy/web-i18n'
import { useApi, useApiMutation, useRunApi } from '@qualy/web-runtime'
import { toast } from '@qualy/ui/toast'
import { assessmentApi } from '../../api.ts'
import { whyNotPublished } from '../editor/refusals.ts'
import type { TreeGroup } from '../paper.ts'
import { scoringIncompatibleValues } from '../scoring-refusals.ts'
import { sortOrdersAfterDrop } from '../structure.ts'
import type { Ask } from './asks.ts'
import type { Carried, Landing } from './use-carry.ts'
import type { PaperWork } from './use-paper.ts'
import * as m from '#messages'

// What is changed about the paper without opening a question: one put to use,
// or taken away, and a line laid somewhere else. Of what is laid, only the
// lines whose place changed are written.

type GroupsFailure = UseCaseApiFailure<
  Effect.Error<
    ReturnType<ReturnType<typeof useApi<typeof assessmentApi>>['assessment']['replaceScoreGroups']>
  >
>

/** why the groups were not saved, where no one of them is to be named */
export const groupsRefused = (error: GroupsFailure): string => {
  switch (error._tag) {
    case 'ASSESSMENT_BATCH_NOT_FOUND':
      return m.error_batchNotFound()
    case 'ASSESSMENT_BATCH_READ_ONLY':
      return m.error_batchReadOnly()
    case 'ASSESSMENT_SCORE_GROUP_INVALID':
      return m.error_scoreGroupInvalid()
    case 'ASSESSMENT_SCORE_GROUP_VERSION_CONFLICT':
      return m.error_scoreGroupVersionConflict()
    default:
      return assertNever(error)
  }
}

/** a group as the api takes the whole tree of them */
export const groupSpec = ({ id, parentGroupId, name, cap, floor, sortOrder }: TreeGroup) => ({
  id,
  parentGroupId,
  name,
  cap,
  floor,
  sortOrder,
})

export interface Move {
  readonly itemId: string
  readonly groupId: string
  /** beside which question of that group; none for after all of them */
  readonly near?: { readonly id: string; readonly edge: 'before' | 'after' } | undefined
  readonly reason?: string | undefined
}

export const usePaperEdits = (work: PaperWork, ask: Ask, onRemoved: (itemId: string) => void) => {
  const api = useApi(assessmentApi)
  const run = useRunApi()
  const { batchId, groups, items, tree, version, running, refresh } = work

  const publish = useApiMutation({
    mutationFn: (itemId: string) =>
      api.assessment.setItemStatus({ params: { itemId }, payload: { status: 'active' } }),
    onSuccess: () => {
      toast.success(m.items_published())
      void refresh()
    },
    onError: (error) => toast.error(whyNotPublished(error)),
  })

  const resume = useApiMutation({
    mutationFn: (itemId: string) =>
      api.assessment.setItemStatus({ params: { itemId }, payload: { status: 'active' } }),
    onSuccess: () => {
      toast.success(m.items_restored())
      void refresh()
    },
    onError: (error) => toast.error(whyNotPublished(error)),
  })

  const remove = useApiMutation({
    mutationFn: (itemId: string) => api.assessment.deleteItem({ params: { itemId } }),
    onSuccess: (_result, itemId) => {
      onRemoved(itemId)
      void refresh()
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
    Move
  >({
    mutationFn: async ({ itemId, groupId, near, reason }) => {
      const moved = items.find((item) => item.id === itemId)
      if (moved === undefined) return
      const others = items.filter((item) => item.scoreGroupId === groupId && item.id !== itemId)
      const at = near === undefined ? -1 : others.findIndex((item) => item.id === near.id)
      const ordered = others.toSpliced(
        at === -1 ? others.length : near?.edge === 'before' ? at : at + 1,
        0,
        moved,
      )
      const placed = sortOrdersAfterDrop(
        ordered.map(({ id, sortOrder, status }) => ({
          id,
          sortOrder,
          voided: status === 'voided',
        })),
      )
      for (const { id, sortOrder: was, scoreGroupId } of ordered) {
        const sortOrder = placed.get(id)
        const leaves = id === itemId && scoreGroupId !== groupId
        if (sortOrder === undefined || (sortOrder === was && !leaves)) continue
        await run(
          api.assessment.updateItem({
            params: { itemId: id },
            payload: {
              sortOrder,
              ...(leaves ? { scoreGroupId: groupId } : {}),
              // where a question in use counts is scoring, and no round under
              // way takes a change of that unexplained
              ...(leaves && reason !== undefined ? { reason } : {}),
            },
          }),
        )
      }
    },
    onSettled: () => void refresh(),
    onError: (error) => {
      const says = () => {
        switch (error._tag) {
          case 'ASSESSMENT_BATCH_NOT_FOUND':
            return m.error_batchNotFound()
          case 'ASSESSMENT_BATCH_READ_ONLY':
            return m.error_batchReadOnly()
          case 'ASSESSMENT_ITEM_CHANGE_DECISION_REQUIRED':
            return m.error_itemChangeDecisionRequired()
          case 'ASSESSMENT_ITEM_CONFIG_INVALID':
            return m.error_itemConfigInvalid()
          case 'ASSESSMENT_ITEM_NOT_FOUND':
            return m.error_itemNotFound()
          case 'ASSESSMENT_ITEM_SCORING_INCOMPATIBLE':
            return m.error_itemScoringIncompatible(scoringIncompatibleValues(error))
          case 'ASSESSMENT_SCORING_UNAVAILABLE':
            return m.error_scoringUnavailable()
          default:
            return assertNever(error)
        }
      }
      toast.error(says())
    },
  })

  const orderGroups = useApiMutation({
    mutationFn: (ordered: readonly string[]) =>
      api.assessment.replaceScoreGroups({
        params: { batchId },
        payload: {
          groups: groups.map((group) => {
            const at = ordered.indexOf(group.id)
            return at === -1 ? groupSpec(group) : { ...groupSpec(group), sortOrder: at }
          }),
          expectedVersion: version,
        },
      }),
    onSettled: () => void refresh(),
    onError: (error) => toast.error(groupsRefused(error)),
  })

  const { mutate: move } = moveItem
  const { mutate: order } = orderGroups
  const laying = useMemo(() => {
    const parentOf = (id: string) => tree.groupOf(id)?.parentGroupId ?? null
    /**
     * A question may lie anywhere. A group only changes its place among those
     * beside it: what it counts in decides what a limit covers, and that is
     * changed in a window of its own, with a reason.
     */
    const accepts = (what: Carried, to: Landing): boolean =>
      what.kind === 'item'
        ? !(to.kind === 'item' && to.id === what.id)
        : to.kind === 'group' &&
          to.edge !== 'into' &&
          to.id !== what.id &&
          parentOf(to.id) === parentOf(what.id)
    const landing = (to: Landing): Pick<Move, 'groupId' | 'near'> | null => {
      if (to.kind === 'group') return { groupId: to.id }
      const near = items.find((item) => item.id === to.id)
      return near === undefined || to.edge === 'into'
        ? null
        : { groupId: near.scoreGroupId, near: { id: near.id, edge: to.edge } }
    }
    const lay = (what: Carried, to: Landing) => {
      if (what.kind === 'group') {
        const beside = tree
          .kidsOf(parentOf(what.id) ?? '')
          .map(({ id }) => id)
          .filter((id) => id !== what.id)
        const at = beside.indexOf(to.id)
        order(beside.toSpliced(to.edge === 'before' ? at : at + 1, 0, what.id))
        return
      }
      const item = items.find((one) => one.id === what.id)
      const where = landing(to)
      if (item === undefined || where === null) return
      const leaves = item.scoreGroupId !== where.groupId
      // dropped where it is already
      if (!leaves && where.near === undefined) return
      if (leaves && running && item.status === 'active') ask({ kind: 'move', item, to })
      else move({ itemId: item.id, ...where })
    }
    return { accepts, lay, landing }
  }, [items, tree, running, ask, move, order])
  return {
    ...laying,
    move,
    publish: publish.mutate,
    resume: resume.mutate,
    remove: remove.mutate,
    removing: remove.isPending,
  }
}

export type PaperEdits = ReturnType<typeof usePaperEdits>
