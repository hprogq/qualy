import ExcelJS from 'exceljs'
import { Effect } from 'effect'
import { sql } from 'kysely'
import { authTerms } from '@qualy/auth-contract/terms'
import { Assessment, schedulePhase } from '@qualy/plugin-assessment/testkit'
import { Iam } from '@qualy/plugin-auth/server'
import { runSql } from '@qualy/plugin-database/testkit'
import { DirectoryImport } from '@qualy/plugin-directory-import/server'
import { Org } from '@qualy/plugin-org/server'
import { Access } from '@qualy/plugin-rbac/server'
import { SettingsStore } from '@qualy/plugin-settings/server'
import { CALENDAR, cohortYear, daysFrom } from '../calendar.ts'
import type { DemoAccounts } from '../accounts.ts'
import { principalOf, type Story } from './context.ts'
import { stageWorkbook } from './files.ts'
import { partsOf, type Library } from './library.ts'
import { reviewPolicyOf, scoringConfigOf, type Versions } from './items.ts'
import { itemsOf } from '../rules.ts'
import { FILING, REVIEW, APPEAL } from './stages.ts'
import { dayAt } from './term/plan.ts'
import type { World } from './world.ts'

// What whoever runs things has done and left undone in the last days, in the
// round that is running and beside it: every list an administrator or a lead
// opens has something on it that waits, something that was decided and
// something that came to nothing.

const ago = (days: number, time: string) => dayAt(daysFrom(CALENDAR.today, -days), 0, time)
const until = (days: number) => ago(-days, '23:59').getTime()

export interface TodayInput {
  readonly world: World
  readonly story: Story
  readonly library: Library
  readonly versions: Versions
  readonly accounts: DemoAccounts
  /** the semester's round that is running */
  readonly running: string
  readonly password: string
}

/** reasons of the college's own, somebody off the roster and back, and who may do what */
const tendRound = ({ world, story, running }: TodayInput) =>
  Effect.gen(function* () {
    const assessment = yield* Assessment
    const t = world.tenantId
    const lead = principalOf(t, world.staff.manager.id)
    const counsellor = world.staff.counsellors[1]!

    // what reviewers may give as a reason, in the college's words
    story.set(ago(10, '09:20'))
    yield* story.step(
      assessment.addReviewReason(t, running, { act: 'reject', label: '不在认定目录内' }, lead),
    )
    yield* story.step(
      assessment.addReviewReason(
        t,
        running,
        { act: 'escalate', label: '涉及跨学院团队项目' },
        lead,
      ),
    )

    // somebody who left, and somebody taken off by mistake
    const people = (
      (yield* runSql(sql`
        select p.id, p.user_id from batch_participants p
         where p.batch_id = ${running} and p.status = 'active'
           and not exists (select 1 from entries e where e.participant_id = p.id and e.source = 'self')
         order by p.id limit 40`)) as { rows: { id: string; user_id: string }[] }
    ).rows.filter(({ user_id: id }) => !world.personas.has(id))
    const [left, mistaken] = people
    story.set(ago(9, '16:10'))
    for (const [one, reason] of [
      [left, '本学期已办理休学，不参加本次考核'],
      [mistaken, '名单核对时误认为已转出'],
    ] as const) {
      const whom = { participantIds: [one!.id] }
      const seen = yield* assessment.previewRemoval(t, running, whom, lead)
      yield* story.step(
        assessment.removeParticipants(t, running, { whom, stamp: seen.stamp, reason }, lead),
      )
    }
    story.set(ago(8, '10:05'))
    yield* story.step(
      assessment.readmitParticipants(
        t,
        running,
        { participantIds: [mistaken!.id], reason: '经核对本人仍在本院就读，恢复参评' },
        lead,
      ),
    )

    // help for the busy days: two people for this round alone, one until next week
    const options = yield* assessment.appointmentOptions(t, running, lead)
    const reviewer = options.roles.find((role) => role.id === world.roles.classLead)
    const unit = world.classes.get(world.cast.classLead.classKey)!
    const helpers = world.students
      .filter(
        (one) =>
          one.classKey === unit.key &&
          !world.personas.has(one.id) &&
          !(world.classLeads.get(unit.key) ?? []).includes(one.id),
      )
      .slice(0, 2)
    if (reviewer !== undefined) {
      story.set(ago(6, '11:00'))
      yield* story.step(
        assessment.makeAppointments(
          t,
          running,
          {
            who: { people: helpers.map((one) => one.id) },
            roleId: reviewer.id,
            at: { kind: 'named', unitIds: [unit.nodeId] },
            validUntil: until(6),
            note: '期末材料集中，临时协助本班初审',
            from: null,
          },
          lead,
        ),
      )
    }
    // one of the counsellors does not look over appeals in this round
    story.set(ago(5, '17:40'))
    yield* story.step(
      assessment.turnAccess(
        t,
        running,
        {
          whom: { userIds: [counsellor.id] },
          codes: ['assessment.review.reopen'],
          off: true,
          reason: '本学期由另一位辅导员统一负责复查',
        },
        lead,
      ),
    )
  })

/** when the stages that are still to come begin: what everybody counts down to */
const dateStages = ({ world, story, running }: TodayInput) =>
  Effect.gen(function* () {
    const assessment = yield* Assessment
    const t = world.tenantId
    const lead = principalOf(t, world.staff.manager.id)
    // some minutes before the run began, for nothing of the story to be later
    story.set(new Date(CALENDAR.now.getTime() - 10 * 60_000))
    const ahead = [ago(-14, '18:00'), ago(-17, '10:00')]
    const toCome = (yield* assessment.getPlan(t, running, lead)).filter(
      (phase) => phase.actualEntryAt === null,
    )
    for (const [index, phase] of toCome.entries()) {
      const at = ahead[index]
      if (at === undefined) break
      // a planned time is moved as far back as the step that wrote it
      // (timeline.ts, COMPANION_COLUMNS): it is written that much later
      const back = Date.now() - story.at.getTime()
      yield* story.step(schedulePhase(t, running, phase.id, at.getTime() + back + 400, lead))
    }
    story.set(ago(1, '12:00'))
  })

/** the next round, begun and not finished: every kind of thing that is still missing */
const beginNext = ({ world, story, library, versions }: TodayInput) =>
  Effect.gen(function* () {
    const assessment = yield* Assessment
    const t = world.tenantId
    const lead = principalOf(t, world.staff.manager.id)
    const { last } = CALENDAR
    story.set(ago(2, '14:30'))
    yield* story.step(
      assessment.createTemplate(
        t,
        {
          name: '学期考核标准流程',
          kind: 'timeline',
          phases: [
            { phaseKey: 'entry', displayName: '材料填报', permissionProfile: [...FILING] },
            { phaseKey: 'review', displayName: '审核整理', permissionProfile: [...REVIEW] },
            { phaseKey: 'appeal', displayName: '结果申诉', permissionProfile: [...APPEAL] },
            { phaseKey: 'archive', displayName: '归档', permissionProfile: [] },
          ],
        },
        // a template is everybody's in the tenant, so it is the administrator's to make
        world.admin,
      ),
    )
    const draft = yield* story.step(
      assessment.createBatch(
        t,
        {
          name: `${last.spring ? '秋季' : '春季'}学期综合素质考核（筹备中）`,
          descriptionMd: '细则修订稿征求意见中，项目和阶段安排确定后发布。',
          materialRange: {
            start: daysFrom(last.material.end, 1),
            end: daysFrom(last.material.end, 180),
          },
          import: {
            orgNodeIds: [world.majors.get('ne')!],
            userTypeIds: [world.userTypes.student],
          },
        },
        lead,
      ),
      600,
    )
    const groups = yield* assessment.listScoreGroups(t, draft.id, lead)
    const saved = yield* story.step(
      assessment.replaceScoreGroups(
        t,
        draft.id,
        {
          expectedVersion: groups.version,
          groups: [{ name: '综合素质考核', parentGroupId: null, cap: '100', floor: '0' }],
        },
        lead,
      ),
    )
    // one question that counts as it is handed in, and two nobody has published yet
    const practice = itemsOf('25-26-2').find((one) => one.key === 'practice')!
    const blood = itemsOf('25-26-2').find((one) => one.key === 'blood')!
    for (const [spec, title, review] of [
      [practice, '志愿服务时长', reviewPolicyOf(world)],
      [blood, '无偿献血（免审）', { mode: 'none' }],
    ] as const) {
      yield* story.step(
        assessment.createItem(
          t,
          draft.id,
          {
            itemType: 'evidence',
            title,
            scoreGroupId: saved.groups[0]!.id,
            maxEntries: spec.maxEntries,
            config: {
              entryChannels: ['participant'],
              formConfig: { fields: spec.fields },
              scoringConfig: scoringConfigOf(spec, versions),
              reviewPolicy: review,
              ...partsOf(spec.key, library, 'term'),
            },
          },
          lead,
        ),
        120,
      )
    }
    return draft.id
  })

/** accounts and roles, as the administrator finds them */
const tendPeople = ({ world, story, accounts, password }: TodayInput) =>
  Effect.gen(function* () {
    const iam = yield* Iam
    const access = yield* Access
    const org = yield* Org
    const t = world.tenantId
    const { admin } = world
    const local = (yield* iam.providers.list(t)).find((one) => one.code === 'local')!.id

    // somebody who taught here until last month: they try the door and are told
    story.set(ago(33, '10:00'))
    const retired = yield* story.step(
      iam.users.create(
        t,
        {
          displayName: world.nextName(),
          businessNo: `T${cohortYear(2015)}022`,
          email: accounts.retired.email,
          userTypeId: world.userTypes.faculty,
          primaryOrgNodeId: world.grade,
        },
        admin,
      ),
    )
    yield* story.step(iam.users.putBinding(t, retired, local, { secret: password }, admin))
    yield* story.step(
      access.grants.grant(
        t,
        {
          userId: retired,
          roleId: world.roles.counsellor,
          target: { kind: 'org-node', orgNodeId: world.grade, coverage: 'subtree' },
        },
        admin,
      ),
    )
    story.set(ago(4, '09:00'))
    yield* story.step(
      iam.users.changePeople(
        t,
        { userIds: [retired], change: { kind: 'status', status: 'disabled' } },
        admin,
      ),
    )
    world.personas.add(retired)

    // who may ask the assistant: a role of its own, given to those who work in
    // the rounds and to the student the demonstration follows, until a day
    const helper = yield* story.step(
      access.roles.create(
        t,
        { code: 'assistant-user', name: 'AI 助手使用', kind: 'tenant' },
        admin,
      ),
    )
    let { version } = (yield* access.roles.get(t, helper, admin)).role
    version = yield* story.step(
      access.roles.setPermissions(t, helper, ['assistant.use'], version, admin),
    )
    version = yield* story.step(
      access.roles.setEligibility(
        t,
        helper,
        {
          holderPolicy: {
            mode: 'allow-list',
            userTypeIds: [world.userTypes.demoStudent, world.userTypes.faculty],
          },
          anchorPolicy: null,
        },
        version,
        admin,
      ),
    )
    yield* story.step(access.roles.setStatus(t, helper, 'active', version, admin))
    for (const userId of [
      world.cast.student.id,
      world.cast.classLead.id,
      world.staff.counsellors[0]!.id,
    ]) {
      yield* story.step(
        access.grants.grant(t, { userId, roleId: helper, target: { kind: 'tenant' } }, admin),
      )
    }

    // a unit that is no more, and words of the school's own
    story.set(ago(7, '15:00'))
    const unit = yield* story.step(
      org.createNode(
        t,
        { parentId: world.college, orgTypeId: world.types.department, name: '就业指导办公室' },
        admin,
      ),
    )
    yield* story.step(org.renameNode(t, unit.id, '就业与创业指导办公室', admin))

    // what the school calls the number everybody has
    const settings = yield* SettingsStore
    const number = (yield* settings.readTerminology(t)).terms.find(
      (one) => one.id === authTerms.businessNumber.id,
    )
    if (number !== undefined) {
      yield* story.step(
        settings.writeTerm(
          t,
          number.id,
          { version: number.version, override: { ...number.override, 'zh-CN': '学号或工号' } },
          admin,
          'zh-CN',
        ),
      )
    }
  })

/** a list of people as an office sends one */
const listOf = async (rows: readonly (readonly string[])[]) => {
  const book = new ExcelJS.Workbook()
  const sheet = book.addWorksheet('名单')
  sheet.addRow(['学号', '姓名', '年级', '专业', '班级'])
  for (const row of rows) sheet.addRow([...row])
  return Buffer.from(await book.xlsx.writeBuffer())
}

/** the newest class brought in from a file, and a file that was the wrong one, taken back */
const importPeople = ({ world, story }: TodayInput) =>
  Effect.gen(function* () {
    const directory = yield* DirectoryImport
    const t = world.tenantId
    const { admin } = world
    const year = CALENDAR.cohort + 3
    const short = String(year).slice(2)
    const rowsOf = (className: string, from: number, count: number) =>
      Array.from({ length: count }, (_, index) => [
        `${short}0990${String(from + index).padStart(3, '0')}`,
        world.nextName(),
        `${year}级`,
        '软件工程',
        className,
      ])
    const bringIn = (filename: string, rows: readonly (readonly string[])[]) =>
      Effect.gen(function* () {
        const bytes = yield* Effect.promise(() => listOf(rows))
        const attachmentId = yield* stageWorkbook(t, bytes, filename, admin)
        const request = {
          attachmentId,
          sheet: '名单',
          headerRow: 1,
          userTypeId: world.userTypes.student,
          mapping: {
            displayName: { column: 'B' },
            businessNo: { column: 'A' },
            organization: {
              anchorNodeId: world.college,
              levels: [
                { orgTypeId: world.types.grade, column: 'C' },
                { orgTypeId: world.types.major, column: 'D' },
                { orgTypeId: world.types.class, column: 'E' },
              ],
            },
          },
        }
        const seen = yield* directory.preview(t, request, admin)
        return yield* directory.commit(
          t,
          { ...request, expectedPlanFingerprint: seen.planFingerprint },
          admin,
        )
      })
    story.set(ago(16, '10:10'))
    yield* story.step(
      bringIn(`${year}级新生名单.xlsx`, rowsOf(`软件${year}级1班（软工）`, 1, 24)),
      600,
    )
    story.set(ago(14, '15:30'))
    const wrong = yield* story.step(
      bringIn(`${year}级名单（未核对）.xlsx`, rowsOf(`软件${year}级2班（软工）`, 101, 9)),
      1500,
    )
    yield* story.step(
      directory.reverse(
        t,
        wrong.importId,
        { reason: '教务处尚未完成分班，名单作废后重新提供' },
        admin,
      ),
    )
  })

export const fillToday = (input: TodayInput) =>
  Effect.gen(function* () {
    yield* importPeople(input)
    yield* tendRound(input)
    yield* beginNext(input)
    yield* tendPeople(input)
    yield* dateStages(input)
  })
