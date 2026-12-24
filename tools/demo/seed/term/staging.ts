import { Effect } from 'effect'
import { amendedDescription, type Stage } from '../stages.ts'
import { exerciseOf, specOf } from './plan.ts'
import type { TermSetting } from './setting.ts'

// The stages of a term, entered on their dates, and what is changed of them on
// the way.

export const stageTerm = (term: TermSetting) => {
  const { plan, staging, scoped, assessment, t, lead, at, batch, queue, itemOf, announcement } =
    term

  // by key rather than by place: a stage added once the term is under way
  // moves every later one down
  const enter = (stage: Stage, first: boolean) =>
    queue.at(at(...stage.enters), 'phase', () =>
      Effect.gen(function* () {
        const to = (yield* assessment.getPlan(t, batch.id, lead)).find(
          (phase) => phase.phaseKey === stage.phaseKey,
        )!.id
        yield* assessment.advancePhase(
          t,
          batch.id,
          first ? { to, force: true, reason: `按学院通知启动本学期${exerciseOf(plan)}` } : { to },
          lead,
        )
      }),
    )
  staging.stages.forEach((stage, order) => enter(stage, order === 0))
  if (scoped !== undefined) {
    // filing reopened for some questions, in after the stage current then
    queue.at(at(...scoped.added), 'phase', () =>
      Effect.gen(function* () {
        const current = yield* assessment.getPlan(t, batch.id, lead)
        const itemScope = scoped.items.map((key) => itemOf(key).id)
        const specs = current.flatMap((phase) => {
          const kept = { id: phase.id, phaseKey: phase.phaseKey, displayName: phase.displayName }
          return phase.phaseKey === scoped.after
            ? [kept, { ...specOf(scoped.stage), itemScope }]
            : [kept]
        })
        yield* assessment.replacePlan(t, batch.id, { specs }, lead)
      }),
    )
    enter(scoped.stage, false)
  }
  const amended = staging.amended
  if (amended !== undefined) {
    // a stage renamed while it is current, and the batch saying why
    queue.at(at(...amended.at), 'phase', () =>
      Effect.gen(function* () {
        const current = yield* assessment.getPlan(t, batch.id, lead)
        const specs = current.map((phase) => ({
          id: phase.id,
          phaseKey: phase.phaseKey,
          displayName:
            phase.phaseKey === amended.phaseKey ? amended.displayName : phase.displayName,
        }))
        yield* assessment.replacePlan(t, batch.id, { specs }, lead)
        announcement.text = amendedDescription(announcement.text, amended)
        yield* assessment.updateBatch(
          t,
          batch.id,
          { descriptionMd: announcement.text, reason: amended.reason },
          lead,
        )
      }),
    )
  }
}
