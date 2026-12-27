import { Effect } from 'effect'
import { sql } from 'kysely'
import { Iam } from '@qualy/plugin-auth/server'
import { runSql } from '@qualy/plugin-database/testkit'
import { addMinutes, awake } from '../context.ts'
import type { Filing } from './filing.ts'
import type { SelectionSetting } from './setting.ts'

// What changes under the selection while it runs: the route of its awards,
// and somebody's class.

/** the route change, ten days in */
export const changeRoute = (setting: SelectionSetting, { decide }: Filing) => {
  const { random, options, assessment, t, lead, ago, policies, items, queue, filed } = setting
  if (!options.migrationBefore && options.stage !== 'entry') {
    queue.at(ago(10, '11:15'), 'route-change', () =>
      Effect.gen(function* () {
        for (const key of ['competition', 'research']) {
          const item = items.get(key)!
          const current = yield* assessment.getItem(t, item.id, lead)
          const config = {
            entryChannels: ['participant' as const],
            formConfig: { fields: item.spec.fields },
            scoringConfig: current.currentRevision!.scoringConfig,
            reviewPolicy: policies.policy(true),
          }
          const asked = yield* Effect.result(assessment.updateItem(t, item.id, { config }, lead))
          // nothing under way: the change simply took effect
          if (asked._tag === 'Success') continue
          const report = asked.failure as unknown as { impactToken?: string }
          if (report.impactToken === undefined) return yield* Effect.die(asked.failure)
          yield* assessment.updateItem(
            t,
            item.id,
            {
              config,
              reason: '推免工作组要求：竞赛与科研材料先由专业负责人初审，再交辅导员审核',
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
        // what was moved is now at a new first step; it is decided again from there
        for (const entry of filed) {
          if (
            entry.instanceId === null ||
            entry.scripted ||
            (entry.item !== 'competition' && entry.item !== 'research')
          )
            continue
          const round = (
            (yield* runSql(sql`
              select id from review_instances
               where entry_id = ${entry.entryId} and state in ('active', 'blocked', 'awaiting_supplement')
               order by round_no desc limit 1`)) as { rows: { id: string }[] }
          ).rows[0]
          if (round === undefined) continue
          entry.instanceId = round.id
          queue.at(awake(addMinutes(queue.now, random.int(6 * 60, 3 * 24 * 60))), 'review', () =>
            Effect.gen(function* () {
              // the major step, then the counsellor's
              for (let step = 0; step < 2; step++) {
                const before = yield* assessment.getReviewInstance(t, entry.instanceId!, lead)
                if (before.state !== 'active') return
                yield* decide(entry)
                const after = yield* assessment.getReviewInstance(t, entry.instanceId!, lead)
                if (after.state !== 'active' || after.chain.stageId === before.chain.stageId) return
              }
            }),
          )
        }
      }),
    )
  }
}

/** somebody moved class after the roster was taken */
export const moveSomebody = (setting: SelectionSetting) => {
  const { world, t, ago, applicants, cast, queue } = setting

  queue.at(ago(8, '15:05'), 'transfer', () =>
    Effect.gen(function* () {
      const iam = yield* Iam
      // never somebody a visitor signs in as, nor a class's lead: the
      // demonstration needs them where they are
      const leads = new Set([...world.classLeads.values()].flat())
      const mover = applicants.find(
        (student) =>
          student.major === 'se' &&
          !world.personas.has(student.id) &&
          !leads.has(student.id) &&
          !cast.has(student.id),
      )!
      const target = [...world.classes.values()].find(
        (unit) =>
          unit.major === 'se' && unit.key !== mover.classKey && unit.key.startsWith('2023-'),
      )!
      yield* iam.users.changePeople(
        t,
        {
          userIds: [mover.id],
          change: { kind: 'move', unitId: target.nodeId, dropRoles: false },
        },
        world.admin,
      )
      mover.classKey = target.key
    }),
  )
}
