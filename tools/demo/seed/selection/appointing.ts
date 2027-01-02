import { cohortYear } from '../../calendar.ts'
import { Effect } from 'effect'
import { UserProvisioning } from '@qualy/auth-contract/provisioning'
import { transaction } from '@qualy/plugin-database/server'
import { Access } from '@qualy/plugin-rbac/server'
import type { Story } from '../context.ts'
import type { World } from '../world.ts'
import type { SelectionBase } from './setting.ts'

// The reviewers of the majors, appointed before the route change that will
// ask for them.

/** the role the route change asks for, held by a teacher at a major */
const majorReviewerRole = (world: World, story: Story) =>
  Effect.gen(function* () {
    const access = yield* Access
    const t = world.tenantId
    const id = yield* story.step(
      access.roles.create(
        t,
        { code: 'major-reviewer', name: '推免专业负责人', kind: 'org' },
        world.admin,
      ),
    )
    let version = (yield* access.roles.get(t, id, world.admin)).role.version
    version = yield* story.step(
      access.roles.setPermissions(t, id, ['assessment.review.process'], version, world.admin),
    )
    version = yield* story.step(
      access.roles.setEligibility(
        t,
        id,
        {
          holderPolicy: { mode: 'allow-list', userTypeIds: [world.userTypes.faculty] },
          anchorPolicy: { mode: 'allow-list', orgTypeIds: [world.types.major] },
        },
        version,
        world.admin,
      ),
    )
    yield* story.step(access.roles.setStatus(t, id, 'active', version, world.admin))
    return id
  })

export const appointReviewers = ({ world, story, t, ago }: SelectionBase) =>
  Effect.gen(function* () {
    const access = yield* Access
    story.set(ago(24, '10:00'))
    const majorReviewer = yield* majorReviewerRole(world, story)
    const provisioning = yield* UserProvisioning
    const teachers = yield* story.step(
      transaction(
        provisioning.createUsers(
          t,
          (['cs', 'se', 'ne', 'is'] as const).map((major, index) => ({
            displayName: world.nextName(),
            businessNo: `T${cohortYear(2018 + index)}0${index + 5}`,
            userTypeId: world.userTypes.faculty,
            primaryOrgNodeId: world.grade,
          })),
          world.admin,
        ),
      ),
    )
    // big data has nobody: the major with one class has no teacher appointed
    for (const [index, major] of (['cs', 'se', 'ne', 'is'] as const).entries()) {
      yield* story.step(
        access.grants.grant(
          t,
          {
            userId: teachers[index]!.id,
            roleId: majorReviewer,
            target: { kind: 'org-node', orgNodeId: world.majors.get(major)!, coverage: 'self' },
          },
          world.admin,
        ),
      )
    }
    return { majorReviewer, teachers }
  })
