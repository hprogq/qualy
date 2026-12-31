import { useCallback, useRef } from 'react'
import { nextStageId, type StageDraft } from '../../editor/draft/shape.ts'
import { stagesOn } from '../../editor/draft/writing.ts'
import type { Setup } from '../setup.ts'
import { type Chain, isBlank } from './steps.ts'
import * as m from '#messages'

/** a step nobody has said anything about */
const startedStep = (chain: Chain): StageDraft => ({
  key: nextStageId(),
  label: '',
  kind: 'roleAt',
  nodeTypeId: '',
  roleIds: [],
  roleId: '',
  participation: 'any',
  chain,
})

/** what can be done with the steps of a question, on a desk and in the hand */
export const useSteps = ({ question }: Pick<Setup, 'question'>) => {
  const { draft, problems } = question
  const latest = useRef(question)
  latest.current = question
  const stepOf = (key: string) => draft.stages.find((step) => step.key === key)
  return {
    stepOf,
    placeOf: (step: StageDraft) =>
      stagesOn(draft, step.chain).findIndex(({ key }) => key === step.key),
    isLast: (step: StageDraft) => stagesOn(draft, step.chain).at(-1)?.key === step.key,
    problemOf: (step: StageDraft) =>
      problems.find(({ entity }) => entity?.kind === 'stage' && entity.key === step.key),
    /** a new one, with nothing in it yet */
    start: (chain: Chain, at: number): string => {
      const step = startedStep(chain)
      question.applyStage(step, at)
      return step.key
    },
    change: (step: StageDraft) =>
      question.patch({ stages: draft.stages.map((one) => (one.key === step.key ? step : one)) }),
    move: (step: StageDraft, to: number) => question.applyStage(step, to),
    /** one that was left as it came goes again */
    tidy: useCallback((key: string) => {
      const step = latest.current.draft.stages.find((one) => one.key === key)
      if (step !== undefined && isBlank(step)) latest.current.removeStage(key)
    }, []),
  }
}

/** where a claim comes from on each way, what comes of it, and what is said while it has no step */
export const wayWords = ({ draft }: Setup['question'], chain: Chain) => {
  const filed = draft.participant || !draft.administrative
  return chain === 'normal'
    ? {
        name: m.setup_steps(),
        from: m.setup_fromFiled(),
        to: m.setup_toCounted(),
        owes: m.setup_stepsOwe(),
        must: true,
      }
    : {
        name: m.setup_stepsAgain(),
        from: filed ? m.setup_fromAgain() : m.setup_fromAppeal(),
        to: m.setup_toSettled(),
        owes: draft.administrative ? m.setup_stepsAgainOwe() : m.setup_stepsAgainNone(),
        must: draft.administrative,
      }
}
