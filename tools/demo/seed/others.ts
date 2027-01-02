import { Effect } from 'effect'
import { Assessment, fixedScoring } from '@qualy/plugin-assessment/testkit'
import { UserProvisioning } from '@qualy/auth-contract/provisioning'
import { Iam } from '@qualy/plugin-auth/server'
import { transaction } from '@qualy/plugin-database/server'
import { Org } from '@qualy/plugin-org/server'
import { Access } from '@qualy/plugin-rbac/server'
import { change, disable } from '@qualy/plugin-tenancy/server'
import { CALENDAR, daysFrom } from '../calendar.ts'
import { principalOf, type Story } from './context.ts'
import { dayAt } from './term/plan.ts'

// The other tenants of the deployment.
//
// A company that has its people's training recognized: the same product with
// other words, other units and rules of its own, and nobody of the school in
// it. Beside it two that nobody gets into: one that was closed, and one whose
// time is up.

export const COMPANY = { slug: 'example-works', name: '示例制造有限公司' } as const
export const CLOSED = { slug: 'closed-college', name: '示例职业学院（已停用）' } as const
export const EXPIRED = { slug: 'trial-school', name: '示例中学（试用到期）' } as const

const ago = (days: number, time: string) => dayAt(daysFrom(CALENDAR.today, -days), 0, time)
const run = (command: string) => ({ command, operator: 'demo' })

const LEVELS = [
  { value: 'national', label: '国家级' },
  { value: 'industry', label: '行业级' },
  { value: 'company', label: '公司级' },
]
const RESULTS = [
  { value: 'lecturer', label: '授课' },
  { value: 'distinction', label: '优秀学员' },
  { value: 'passed', label: '考核合格' },
]
const PEOPLE = [
  ['周既明', '装配一班'],
  ['沈知远', '装配一班'],
  ['陆清和', '装配一班'],
  ['韩见川', '装配二班'],
  ['叶疏桐', '装配二班'],
  ['顾长宁', '装配二班'],
  ['白予安', '质量检验组'],
  ['程望舒', '质量检验组'],
] as const

export const runCompany = (input: {
  readonly tenantId: string
  readonly adminId: string
  readonly story: Story
}) =>
  Effect.gen(function* () {
    const { tenantId: t, adminId, story } = input
    const admin = principalOf(t, adminId)
    const org = yield* Org
    const iam = yield* Iam
    const access = yield* Access
    const assessment = yield* Assessment
    const provisioning = yield* UserProvisioning

    story.set(ago(60, '09:30'))
    const root = (yield* org.readForest(t, undefined, admin)).roots[0]!
    const rootType = (yield* org.listTypes(t, admin))[0]!
    yield* story.step(org.renameNode(t, root, COMPANY.name, admin))
    yield* story.step(org.updateType(t, rootType.id, { name: '公司' }, admin))
    const shop = yield* story.step(org.createType(t, { name: '车间', sortOrder: 10 }, admin))
    const crew = yield* story.step(org.createType(t, { name: '班组', sortOrder: 20 }, admin))
    yield* story.step(
      org.changeRules(
        t,
        {
          allow: [
            { parentTypeId: rootType.id, childTypeId: shop.id },
            { parentTypeId: shop.id, childTypeId: crew.id },
          ],
          forbid: [],
        },
        admin,
      ),
    )
    const shopNode = yield* story.step(
      org.createNode(t, { parentId: root, orgTypeId: shop.id, name: '总装车间' }, admin),
    )
    const crews = new Map<string, string>()
    for (const name of ['装配一班', '装配二班', '质量检验组']) {
      const made = yield* story.step(
        org.createNode(t, { parentId: shopNode.id, orgTypeId: crew.id, name }, admin),
      )
      crews.set(name, made.id)
    }
    const worker = yield* story.step(
      iam.userTypes.create(
        t,
        {
          code: 'employee',
          name: '员工',
          placementPolicy: { mode: 'allow-list', orgTypeIds: [crew.id, shop.id] },
        },
        admin,
      ),
    )
    const staff = yield* story.step(
      transaction(
        provisioning.createUsers(
          t,
          PEOPLE.map(([displayName, at], index) => ({
            displayName,
            businessNo: `E${String(1001 + index)}`,
            userTypeId: worker,
            primaryOrgNodeId: crews.get(at)!,
          })),
          admin,
        ),
      ),
    )
    const foreman = yield* story.step(
      access.roles.create(t, { code: 'foreman', name: '班组长', kind: 'org' }, admin),
    )
    let { version } = (yield* access.roles.get(t, foreman, admin)).role
    version = yield* story.step(
      access.roles.setPermissions(t, foreman, ['assessment.review.process'], version, admin),
    )
    version = yield* story.step(
      access.roles.setEligibility(
        t,
        foreman,
        {
          holderPolicy: { mode: 'allow-list', userTypeIds: [worker] },
          anchorPolicy: { mode: 'allow-list', orgTypeIds: [crew.id] },
        },
        version,
        admin,
      ),
    )
    yield* story.step(access.roles.setStatus(t, foreman, 'active', version, admin))
    for (const index of [0, 3, 6]) {
      yield* story.step(
        access.grants.grant(
          t,
          {
            userId: staff[index]!.id,
            roleId: foreman,
            target: {
              kind: 'org-node',
              orgNodeId: crews.get(PEOPLE[index]![1])!,
              coverage: 'self',
            },
          },
          admin,
        ),
      )
    }

    const year = Number(CALENDAR.today.slice(0, 4))
    story.set(ago(20, '10:00'))
    const batch = yield* story.step(
      assessment.createBatch(
        t,
        {
          name: `${year} 年度培训学分认定`,
          descriptionMd: '员工提交培训证明，班组长核实后计入年度学分。岗位必修课程由系统统一计入。',
          materialRange: { start: daysFrom(CALENDAR.today, -365), end: CALENDAR.today },
          import: { orgNodeIds: [shopNode.id], userTypeIds: [worker] },
        },
        admin,
      ),
    )
    yield* story.step(
      assessment.replacePlan(
        t,
        batch.id,
        {
          specs: [
            {
              phaseKey: 'entry',
              displayName: '提交与核实',
              permissionProfile: [
                'assessment.entry.create',
                'assessment.entry.edit',
                'assessment.entry.submit',
                'assessment.entry.withdraw',
                'assessment.entry.appeal',
                'assessment.review.process',
              ],
            },
            { phaseKey: 'closed', displayName: '结果确认', permissionProfile: [] },
          ],
        },
        admin,
      ),
    )
    const groups = yield* assessment.listScoreGroups(t, batch.id, admin)
    const saved = yield* story.step(
      assessment.replaceScoreGroups(
        t,
        batch.id,
        {
          expectedVersion: groups.version,
          groups: [{ name: '年度学分', parentGroupId: null, cap: '30', floor: '0' }],
        },
        admin,
      ),
    )
    const scoreGroupId = saved.groups[0]!.id
    const stepOf = (id: string, label: string) => ({
      stages: [
        {
          id,
          label,
          selector: { kind: 'roleAt', nodeTypeId: crew.id, roleIds: [foreman] },
          quorum: { type: 'any' },
        },
      ],
    })
    const course = yield* story.step(
      assessment.createItem(
        t,
        batch.id,
        {
          itemType: 'evidence',
          title: '外部培训',
          scoreGroupId,
          maxEntries: 5,
          config: {
            entryChannels: ['participant'],
            formConfig: {
              fields: [
                { key: 'course', type: 'text', label: '课程名称', required: true, maxLength: 80 },
                {
                  key: 'level',
                  type: 'choice',
                  label: '组织级别',
                  required: true,
                  options: LEVELS,
                },
                {
                  key: 'result',
                  type: 'choice',
                  label: '培训结果',
                  required: true,
                  options: RESULTS,
                },
              ],
            },
            scoringConfig: {
              version: 1,
              calculator: {
                ref: 'lookup@1',
                config: {
                  axes: [
                    { key: 'level', title: '组织级别', options: LEVELS },
                    { key: 'result', title: '培训结果', options: RESULTS },
                  ],
                  amounts: [
                    ['10', '8', '6'],
                    ['8', '6', '4'],
                    ['5', '3', '2'],
                  ],
                },
              },
              aggregator: { ref: 'sum@1', config: {} },
              recognitions: ['level', 'result'].map((key) => ({
                handle: key,
                label: key === 'level' ? '组织级别' : '培训结果',
                refinement: null,
                defaultFromFieldId: key,
              })),
              bindings: {
                level: { kind: 'recognition', handle: 'level' },
                result: { kind: 'recognition', handle: 'result' },
              },
            },
            reviewPolicy: {
              normal: stepOf('foreman', '班组长核实'),
              escalation: stepOf('again', '班组长复核'),
            },
          },
        },
        admin,
      ),
    )
    const online = yield* story.step(
      assessment.createItem(
        t,
        batch.id,
        {
          itemType: 'evidence',
          title: '线上课程',
          scoreGroupId,
          maxEntries: 10,
          config: {
            entryChannels: ['participant'],
            formConfig: {
              fields: [
                { key: 'course', type: 'text', label: '课程名称', required: true, maxLength: 80 },
              ],
            },
            scoringConfig: fixedScoring('1', { ref: 'sum@1', config: {} }),
            // counts as it is handed in: nobody looks at it first
            reviewPolicy: { mode: 'none' },
          },
        },
        admin,
      ),
    )
    const duty = yield* story.step(
      assessment.createItem(
        t,
        batch.id,
        {
          itemType: 'constant',
          title: '岗位必修课程',
          scoreGroupId,
          maxEntries: null,
          config: {
            entryChannels: [],
            formConfig: {},
            scoringConfig: fixedScoring('6', { ref: 'sum@1', config: {} }),
            reviewPolicy: { mode: 'none' },
          },
        },
        admin,
      ),
    )
    for (const { id } of [course, online, duty]) {
      yield* story.step(assessment.setItemStatus(t, id, { status: 'active' }, admin))
    }
    const [first] = yield* assessment.getPlan(t, batch.id, admin)
    yield* story.step(
      assessment.advancePhase(
        t,
        batch.id,
        { to: first!.id, force: true, reason: '按年度计划启动' },
        admin,
      ),
    )
    const roster = yield* assessment.listParticipants(t, batch.id, { limit: 50 }, admin)
    const participantOf = new Map(roster.map((one) => [one.userId, one.id]))
    const COURSES = [
      ['焊接工艺质量控制', 'industry', 'distinction'],
      ['精益生产实务', 'national', 'passed'],
      ['设备点检与保全', 'company', 'lecturer'],
      ['测量系统分析', 'industry', 'passed'],
    ] as const
    for (const [index, { id }] of staff.entries()) {
      const as = principalOf(t, id)
      story.set(ago(12 - index, '12:20'))
      const [name, level, result] = COURSES[index % COURSES.length]!
      for (const [itemId, payload] of [
        [course.id, { course: name, level, result }],
        [online.id, { course: '安全生产知识更新' }],
      ] as const) {
        const entry = yield* story.step(
          assessment.createEntry(t, { itemId, participantId: participantOf.get(id)!, payload }, as),
        )
        yield* story.step(assessment.setEntryStatus(t, entry.id, 'in_review', as))
      }
    }
    return batch.id
  })

/** closes one and lets another's time run out; both were made as any is */
export const shutOthers = (story: Story) =>
  Effect.gen(function* () {
    story.set(ago(15, '17:00'))
    yield* story.step(disable(run('disable'), CLOSED.slug))
    yield* story.step(change(run('set'), EXPIRED.slug, { expiresAt: ago(3, '23:59'), limits: [] }))
  })
