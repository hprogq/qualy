import { Effect } from 'effect'
import { addMinutes } from '../context.ts'
import { reviewPolicyOf } from '../items.ts'
import type { Deciding } from './deciding.ts'
import type { Reviewing } from './reviewing.ts'
import type { Filed, TermSetting } from './setting.ts'

// A route changed while claims are on it.

export const makeRerouting = (term: TermSetting, { review }: Reviewing, { walk }: Deciding) => {
  const { world, random, assessment, t, lead, at, queue, itemOf, currentRoundOf, filed } = term

  /**
   * The lead adds a counsellor's confirmation after the class lead's step
   * on competitions, and moves every competition under review onto the new
   * route from its start. What was moved is judged again from there; the
   * persona's own claim by its episode, the rest as they come.
   */
  const rerouteCompetition = (held: { entry?: Filed }) =>
    Effect.gen(function* () {
      const item = itemOf('competition')
      const current = (yield* assessment.getItem(t, item.id, lead)).currentRevision!
      const base = reviewPolicyOf(world)
      const config = {
        entryChannels: [...current.entryChannels],
        formConfig: current.formConfig,
        scoringConfig: current.scoringConfig,
        displayConfig: current.displayConfig,
        reviewPolicy: {
          ...base,
          normal: {
            stages: [
              ...base.normal.stages,
              {
                id: 'counsellor-confirm',
                label: '辅导员确认',
                selector: {
                  kind: 'roleAt',
                  nodeTypeId: world.types.grade,
                  roleIds: [world.roles.counsellor],
                },
                quorum: { type: 'any' },
              },
            ],
          },
        },
      }
      const asked = yield* Effect.result(assessment.updateItem(t, item.id, { config }, lead))
      if (asked._tag === 'Failure') {
        const report = asked.failure as unknown as { impactToken?: string }
        if (report.impactToken === undefined) return yield* Effect.die(asked.failure)
        yield* assessment.updateItem(
          t,
          item.id,
          {
            config,
            reason: '竞赛类加分改为班级审核后由辅导员确认',
            effects: {
              impactToken: report.impactToken,
              review: {
                open: 'reroute-all',
                missingCurrentStage: 'restart-route',
                landing: 'route-start',
              },
            },
          },
          lead,
        )
      }
      for (const entry of filed) {
        if (entry.claim.item !== 'competition') continue
        const round = yield* currentRoundOf(entry.entryId)
        if (round === null) continue
        const seen = yield* assessment.getReviewInstance(t, round, lead)
        if (seen.state === 'completed') continue
        const moved = round !== entry.instanceId
        entry.instanceId = round
        if (entry === held.entry) {
          queue.at(at(3, '20:00'), 'episode', () => walk(entry, { kind: 'approve' }, 15 * 60))
        } else if (moved && !entry.scripted) {
          review(entry, addMinutes(queue.now, random.int(4 * 60, 30 * 60)))
        }
      }
    })

  return rerouteCompetition
}
