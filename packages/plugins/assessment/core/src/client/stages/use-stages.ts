import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { Effect } from 'effect'
import { formatPlatformFailure as formatError } from '@qualy/web-i18n'
import { useApi, useApiMutation, useApiQuery, useLeaveGuard } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { toast } from '@qualy/ui/toast'
import { OFFERED_PHASE_CODES } from '../../permission-codes.ts'
import { assessmentApi } from '../api.ts'
import { useClockZone } from '@qualy/web-runtime/when'
import { questionTreeOf } from '../contents/question-tree.ts'
import { useBatchLive } from '../live.ts'
import type { BatchDto } from '../phase/model.ts'
import { planRefusalWords, refusalsOf } from '../refusals.ts'
import {
  edited,
  type Edits,
  gapsOf,
  NO_EDITS,
  type StageEdit,
  standing,
  unsavedOf,
  withEdit,
} from './edits.ts'
import type { Placed } from './arranging.ts'
import { type PhaseDto, shapeOf, stagesOf } from './plan.ts'
import * as m from '#messages'

// The stages of a round as somebody works on them: what is kept, what they
// have written over it and not saved, and the acts that take effect at once -
// moving what has not begun, and entering the next stage.

const NO_PHASES: readonly PhaseDto[] = []

/** what a stage that is added opens, and says of itself */
export interface NewStage {
  readonly name: string
  readonly description: string
  readonly opens: readonly string[]
}

/** a plan as somebody looked at it: how many of its stages have begun, and which one it was */
export interface Arranged {
  readonly ahead: number
  readonly stamp: string
}

export const useStages = (batch: BatchDto) => {
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const queryClient = useQueryClient()
  const params = { batchId: batch.id }
  const zone = useClockZone()
  // what anybody changes is told as it happens, and a write says which plan it was made from
  const plan = useQuery({
    ...query.assessment.getPhases.queryOptions({ params }),
    staleTime: 60_000,
  })
  const items = useQuery({
    ...query.assessment.listItems.queryOptions({ params }),
    staleTime: 60_000,
  })
  const groups = useQuery({
    ...query.assessment.listScoreGroups.queryOptions({ params }),
    staleTime: 60_000,
  })
  const [written, write] = useState<Edits>(NO_EDITS)
  const [refused, setRefused] = useState<string | null>(null)
  const may = batch.manageable && batch.status !== 'archived'

  useBatchLive(batch.id, ({ kinds, stale }) => {
    const told = (...these: Parameters<typeof kinds.has>[0][]) =>
      these.some((kind) => kinds.has(kind))
    if (told('sync', 'plan-changed', 'phase-changed')) {
      stale(query.assessment.getPhases.key({ params }))
      stale(query.assessment.listPhaseChanges.key())
    }
    if (told('sync', 'item-changed')) {
      stale(query.assessment.listItems.key({ params }))
      stale(query.assessment.listScoreGroups.key({ params }))
    }
  })

  const phases = plan.data?.phases ?? NO_PHASES
  const kept = useMemo(() => stagesOf(phases, batch.currentPhaseId), [phases, batch.currentPhaseId])
  const edits = useMemo(() => (may ? standing(kept, written) : NO_EDITS), [kept, written, may])
  const stages = useMemo(
    () => kept.map((stage) => edited(stage, edits.get(stage.id))),
    [kept, edits],
  )
  const tree = useMemo(
    () =>
      questionTreeOf(
        // nobody files on one that was withdrawn, but a stage may still name it
        (items.data?.items ?? []).filter(
          (item) =>
            item.status !== 'voided' || stages.some((stage) => stage.items.includes(item.id)),
        ),
        groups.data?.groups ?? [],
      ),
    [items.data, groups.data, stages],
  )

  const refresh = () => queryClient.invalidateQueries({ queryKey: query.assessment.key() })

  /** why something was not done, in the window or on the page it was asked from */
  const said = (
    error: Effect.Error<
      ReturnType<
        | typeof api.assessment.putPhases
        | typeof api.assessment.arrangePhases
        | typeof api.assessment.advancePhase
      >
    >,
  ): string => {
    switch (error._tag) {
      case 'ASSESSMENT_BATCH_NOT_FOUND':
        return m.error_batchNotFound()
      case 'ASSESSMENT_BATCH_READ_ONLY':
        return m.error_batchReadOnly()
      case 'ASSESSMENT_BATCH_NO_PARTICIPANTS':
        return m.error_batchNoParticipants()
      case 'ASSESSMENT_PHASE_NOT_FOUND':
        return m.error_phaseNotFound()
      case 'ASSESSMENT_TEMPLATE_NOT_FOUND':
        return m.error_templateNotFound()
      case 'ASSESSMENT_ADVANCE_INVALID':
        return m.error_advanceInvalid()
      case 'ASSESSMENT_PLAN_INVALID': {
        const [first] = refusalsOf(error)
        return first === undefined ? m.error_planInvalid() : planRefusalWords(first.reason)
      }
      default:
        return formatError(error)
    }
  }

  const save = useApiMutation({
    mutationFn: () =>
      api.assessment.putPhases({
        params,
        payload: {
          phases: kept.map((stage) => {
            const edit = edits.get(stage.id)
            const now = edited(stage, edit)
            return {
              id: stage.id,
              phaseKey: stage.phaseKey,
              displayName: now.name.trim(),
              description: now.description,
              entryNote: now.note,
              permissionProfile: now.opens,
              // what is left out is left as it is, which is all a stage that is over takes
              ...(edit?.items === undefined ? {} : { itemScope: edit.items }),
              ...(edit?.people === undefined ? {} : { participantScope: edit.people?.ids ?? [] }),
            }
          }),
          expectedPlanFingerprint: plan.data?.planFingerprint,
        },
      }),
    onMutate: () => setRefused(null),
    onSuccess: async () => {
      await refresh()
      write(NO_EDITS)
      toast.success(m.stages_saved())
    },
    onError: async (error) => {
      setRefused(
        error._tag === 'ASSESSMENT_PLAN_INVALID' &&
          refusalsOf(error).some(({ reason }) => reason === 'plan-changed')
          ? m.stages_saveStale()
          : said(error),
      )
      // what was changed meanwhile is shown, with what is not saved still over it
      await queryClient.invalidateQueries({ queryKey: query.assessment.getPhases.key({ params }) })
    },
  })

  const arrange = useApiMutation({
    mutationFn: ({
      next,
      from,
      added,
    }: {
      next: readonly Placed[]
      /** the plan it was made from, which has to be the one that is kept */
      from: Arranged
      added?: NewStage
      done: string
    }) =>
      api.assessment.arrangePhases({
        params,
        payload: {
          phases: next.slice(from.ahead).map(({ id, name, at }) => {
            const plannedEntryAt = at === null ? null : new Date(at).toISOString()
            return id === null
              ? {
                  add: {
                    displayName: name,
                    description: added?.description ?? '',
                    permissionProfile: added?.opens ?? [],
                  },
                  plannedEntryAt,
                }
              : { id, plannedEntryAt }
          }),
          expected: from.stamp,
        },
      }),
    // the window it was sent from says why, or the page where there was none
    onError: () => {},
    onSuccess: (_, { done }) => {
      toast.success(done)
    },
    onSettled: refresh,
  })

  const enter = useApiMutation({
    mutationFn: ({ id, reason }: { id: string; name: string; reason: string | null }) =>
      api.assessment.advancePhase({
        params,
        payload: { to: id, ...(reason === null ? {} : { force: true, reason }) },
      }),
    onError: () => {},
    onSuccess: (_, { name }) => {
      toast.success(m.stages_entered({ name }))
    },
    onSettled: refresh,
  })

  const apply = useApiMutation({
    mutationFn: (templateId: string) =>
      api.assessment.putPhases({ params, payload: { fromTemplateId: templateId } }),
    onError: (error) => toast.error(said(error)),
    onSuccess: () => {
      toast.success(m.stages_applied())
    },
    onSettled: refresh,
  })

  const ready = stages.every(({ name }) => name.trim() !== '')
  useLeaveGuard({
    when: edits.size > 0,
    ...(ready
      ? {
          onSave: async () => {
            try {
              await save.mutateAsync()
              return true
            } catch {
              // why is on the page, where the reader is left to read it
              return false
            }
          },
        }
      : {}),
  })

  const { ahead } = useMemo(() => shapeOf(kept), [kept])
  return {
    batch,
    zone,
    plan,
    /** what an arrangement of the stages begins from */
    arranged: { ahead, stamp: plan.data?.arrangement ?? '' } satisfies Arranged,
    /** the stages as they are kept, which times and order are always read from */
    kept,
    /** and as they would be, with what is not saved */
    stages,
    shape: useMemo(() => shapeOf(stages), [stages]),
    /** the questions a stage may be held to, by the groups they count in */
    items,
    tree,
    /** the stages can be changed, by this reader and now */
    may,
    forces: plan.data?.forces === true,
    edits,
    unsaved: useMemo(() => unsavedOf(kept, edits, OFFERED_PHASE_CODES), [kept, edits]),
    gaps: useMemo(() => gapsOf(stages), [stages]),
    ready,
    refused,
    saving: save.isPending,
    put: (id: string, edit: StageEdit) => {
      setRefused(null)
      write((held) => withEdit(held, id, edit))
    },
    drop: () => {
      setRefused(null)
      write(NO_EDITS)
    },
    save: () => save.mutate(),
    arrange,
    enter,
    apply,
    said,
  }
}

export type Stages = ReturnType<typeof useStages>
