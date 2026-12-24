import { Effect } from 'effect'
import { fixedScoring } from '../../src/scoring/configuration.ts'
import { Assessment } from '../../src/server/index.ts'
import { GATED, type Seeded } from './round.ts'

// A question that has to be determined, and claims on it.

export const REVIEW_OPEN = [...GATED, 'assessment.review.process', 'assessment.review.escalate']

/** a question the office records against, published and ready */
export const recordItem = (f: Seeded, batchId: string, over?: { scoring?: unknown }) =>
  Effect.gen(function* () {
    const assessment = yield* Assessment
    const admin = f.principal(f.admin)
    const groups = yield* assessment.listScoreGroups(f.t, batchId, admin)
    const item = yield* assessment.createItem(
      f.t,
      batchId,
      {
        itemType: 'evidence',
        title: '违纪扣分',
        scoreGroupId: groups.groups[0]!.id,
        maxEntries: null,
        config: {
          entryChannels: ['administrative'],
          formConfig: {},
          scoringConfig: over?.scoring ?? fixedScoring('-1.00'),
          // an administrative record walks no route when it is written -
          // it is approved as it is filed - and keeps one anyway, because
          // that is where an appeal against it is heard
          reviewPolicy: {
            normal: {
              stages: [
                {
                  id: 's1',
                  selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
                  quorum: { type: 'any' },
                },
              ],
            },
            escalation: {
              stages: [
                {
                  id: 'appeal',
                  selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
                  quorum: { type: 'any' },
                },
              ],
            },
          },
        },
      },
      admin,
    )
    yield* assessment.setItemStatus(f.t, item.id, { status: 'active' }, admin)
    return item
  })
