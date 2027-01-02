// Everything the demonstration has an example of: what it is, who sees it,
// where, and a question to the database that says how many there are.
//
// A feature of the product that is not on this list cannot be shown without
// making something up in front of the audience first, so whoever adds one
// adds it here; the check that follows a seeding run fails for every line
// that comes to nothing. docs/qualy-demo-guide.md is the same list for
// whoever presents.
//
//   node tools/demo/features.ts [--served]   over QUALY_DEMO_DATABASE_URL

import { Pool } from 'pg'
import type { PersonaKey } from './accounts.ts'
import { DEMO_TENANT } from './accounts.ts'
import { CLOSED, COMPANY, EXPIRED } from './seed/others.ts'
import { demoUrl } from './target.ts'

export type Viewer = PersonaKey | 'admin' | 'retired' | 'anybody'
export interface Feature {
  readonly who: Viewer
  readonly what: string
  readonly where: string
  /** counts the examples; `$t` is the tenant, `$me` the account it is listed under */
  readonly sql: string
  /** made by using the running product (served.ts), and only there with the keys of a provider */
  readonly served?: true
}

const LIVE = `(select id from assessment_batches where tenant_id = $t and status = 'active')`
const MINE = `(select p.id from batch_participants p where p.tenant_id = $t and p.user_id = $me)`
const mine = (where: string) =>
  `select count(*) from entries e where e.tenant_id = $t and e.participant_id in ${MINE} and ${where}`
const scored = (ref: string) =>
  `select count(*) from assessment_items i join assessment_item_revisions r on r.id = i.current_revision_id
    where i.tenant_id = $t and i.batch_id in ${LIVE} and r.scoring_config #>> '{calculator,ref}' = '${ref}'`
const rounds = (where: string) =>
  `select count(*) from assessment_batches b where b.tenant_id = $t and ${where}`

export const FEATURES: readonly Feature[] = [
  // --- the student ---
  {
    who: 'student',
    what: '申报草稿，可继续填写并提交',
    where: '测评 → 进行中的学期 → 我的申报',
    sql: mine(`e.batch_id in ${LIVE} and e.status = 'draft'`),
  },
  {
    who: 'student',
    what: '待补充材料，带截止时间',
    where: '我的申报 → 待补充',
    sql: `select count(*) from review_supplement_requests r join review_instances ri on ri.id = r.review_instance_id
           join entries e on e.id = ri.entry_id
          where e.participant_id in ${MINE} and r.status = 'open' and r.due_at > now()`,
  },
  {
    who: 'student',
    what: '被驳回的申报及原因',
    where: '我的申报 → 未通过',
    sql: mine(
      `exists (select 1 from review_instances ri where ri.entry_id = e.id and ri.outcome = 'rejected')`,
    ),
  },
  {
    who: 'student',
    what: '申诉中的申报，原结果仍然有效',
    where: '我的申报 → 申诉中',
    sql: mine(
      `exists (select 1 from review_instances ri where ri.entry_id = e.id and ri.origin = 'appeal' and ri.state in ('active','blocked','awaiting_supplement'))`,
    ),
  },
  {
    who: 'student',
    what: '经过多轮审核的申报',
    where: '往年学期 → 我的申报 → 处理记录',
    sql: mine(`(select count(*) from review_instances ri where ri.entry_id = e.id) >= 3`),
  },
  {
    who: 'student',
    what: '被重新认定的申报',
    where: '往年学期或推免 → 处理记录',
    sql: mine(
      `exists (select 1 from entry_events v where v.entry_id = e.id and v.kind = 'recognition-corrected')`,
    ),
  },
  {
    who: 'student',
    what: '通过后被撤销的申报',
    where: '往年学期 → 我的成绩',
    sql: mine(
      `exists (select 1 from entry_events v where v.entry_id = e.id and v.kind = 'approval-revoked')`,
    ),
  },
  {
    who: 'student',
    what: '公示中的班级排名与各大类得分',
    where: '往年学期 → 公示结果 → 最终公示',
    sql: `select count(*) from assessment_publications p join batch_participants b on b.batch_id = p.batch_id
          where b.user_id = $me and p.confirmed_at is not null and p.audience->>'others' <> 'none'`,
  },
  {
    who: 'student',
    what: '正在公示的结果，可查看班级和专业排名',
    where: '进行中的学期 → 公示结果 → 阶段性公示',
    sql: `select count(*) from assessment_publications p join batch_participants b on b.batch_id = p.batch_id
          where b.user_id = $me and p.confirmed_at is not null and p.opens_at < now() and p.closes_at > now()`,
  },
  {
    who: 'student',
    what: '当前阶段的倒计时',
    where: '测评首页，或进行中的学期 → 概览',
    sql: `select count(*) from batch_phases where batch_id in ${LIVE} and actual_entry_at is null and planned_entry_at > now() + interval '1 day'`,
  },
  {
    who: 'student',
    what: '项目依据：可以阅读的细则条款和全文',
    where: '我的申报 → 任一项目 → 评审依据',
    sql: `select count(*) from item_clauses where tenant_id = $t and batch_id in ${LIVE} and open`,
  },

  // --- whoever reviews a class ---
  {
    who: 'class-lead',
    what: '本班待审核的申报',
    where: '测评 → 进行中的学期 → 审核工作',
    sql: `select count(*) from review_instances ri join entries e on e.id = ri.entry_id
          where e.tenant_id = $t and e.batch_id in ${LIVE} and ri.state = 'active'
            and ri.current_node_id in (select org_node_id from role_grants where user_id = $me and revoked_at is null)`,
  },
  {
    who: 'class-lead',
    what: '审核时对照的条款、目录和审核要点',
    where: '审核工作 → 打开一条竞赛申报 → 依据',
    sql: `select least((select count(*) from item_dictionaries where batch_id in ${LIVE}), (select count(*) from review_points where batch_id in ${LIVE} and removed_at is null))`,
  },
  {
    who: 'class-lead',
    what: '自己的申报被退回修改，由别人审核',
    where: '我的申报 → 待修改',
    sql: mine(`e.batch_id in ${LIVE} and e.status = 'needs_revision'`),
  },

  // --- the counsellor ---
  {
    who: 'counsellor',
    what: '多次修改后再次提交的申报',
    where: '审核工作 → 按时间',
    sql: `select count(*) from entries e where e.batch_id in ${LIVE} and e.status = 'in_review'
           and (select count(distinct ri.revision_id) from review_instances ri where ri.entry_id = e.id) >= 3`,
  },
  {
    who: 'counsellor',
    what: '提请复核、申诉与工作人员复查',
    where: '审核工作 → 按时间',
    sql: `select least(count(*) filter (where ri.origin = 'appeal'), count(*) filter (where ri.origin = 'reopen'),
                 count(*) filter (where exists (select 1 from review_events v where v.review_instance_id = ri.id and v.kind = 'escalated')))
            from review_instances ri join entries e on e.id = ri.entry_id
           where e.batch_id in ${LIVE} and ri.state = 'active'`,
  },
  {
    who: 'counsellor',
    what: '行政认定：批量导入与撤销',
    where: '推免 → 行政认定 → 操作记录',
    sql: `select count(*) from administrative_entry_imports where tenant_id = $t and batch_id in ${LIVE}`,
  },

  // --- the lead ---
  {
    who: 'lead',
    what: '分值表计分的项目（一个条件与两个条件）',
    where: '进行中的学期 → 项目设置 → 学生干部、科研',
    sql: scored('lookup@1'),
  },
  {
    who: 'lead',
    what: '公式计分的项目',
    where: '进行中的学期 → 项目设置 → 市级以上学术竞赛',
    sql: scored('formula@1'),
  },
  {
    who: 'lead',
    what: '固定分值的项目',
    where: '进行中的学期 → 项目设置 → 无偿献血',
    sql: scored('fixed@1'),
  },
  {
    who: 'lead',
    what: '自动计入、无需申报的项目',
    where: '进行中的学期 → 项目设置 → 品德行为基础分',
    sql: `select count(*) from assessment_items where batch_id in ${LIVE} and item_type = 'constant'`,
  },
  {
    who: 'lead',
    what: '已停用的项目',
    where: '往年学期 → 项目设置 → 志愿服务时长认定（试行）',
    sql: `select count(*) from assessment_items where tenant_id = $t and status = 'voided'`,
  },
  {
    who: 'lead',
    what: '未发布的项目、免审项目和筹备中的批次',
    where: '测评 → 筹备中',
    sql: `select count(*) from assessment_items i join assessment_batches b on b.id = i.batch_id
          where i.tenant_id = $t and i.status = 'draft' and b.status = 'draft'`,
  },
  {
    who: 'lead',
    what: '章程的多个版本与版本对比',
    where: '资源库 → 章程 → 实施细则 → 版本',
    sql: `select count(*) from (select charter_id from charter_editions where tenant_id = $t and published_at is not null group by 1 having count(*) >= 3) many`,
  },
  {
    who: 'lead',
    what: '校对中的章程新版本',
    where: '资源库 → 章程 → 实施细则 → 校对',
    sql: `select count(*) from charters where tenant_id = $t and current_edition_id is not null and draft_edition_id is not null`,
  },
  {
    who: 'lead',
    what: '需要密码的章程文件（出错示例）',
    where: '资源库 → 章程 → 待处理',
    sql: `select count(*) from charter_editions where tenant_id = $t and state = 'locked'`,
  },
  {
    who: 'lead',
    what: '扫描件，等待识别或校对',
    where: '资源库 → 章程 → 待处理',
    sql: `select count(distinct edition_id) from charter_pages where tenant_id = $t and seen is not null or (tenant_id = $t and jsonb_array_length(lines) = 0)`,
  },
  {
    who: 'lead',
    what: '已停用的章程',
    where: '资源库 → 章程 → 关于纸质材料收取的补充规定',
    sql: `select count(*) from charters where tenant_id = $t and withdrawn_at is not null`,
  },
  {
    who: 'lead',
    what: '项目引用的章程或字典有新版本',
    where: '进行中的学期 → 项目设置 → 市级以上学术竞赛 → 依据',
    sql: `select count(*) from item_dictionaries i join dictionaries d on d.id = i.dictionary_id
          where i.batch_id in ${LIVE} and i.edition_id <> d.current_edition_id`,
  },
  {
    who: 'lead',
    what: '字典的多个版本，以及有重复行的草稿',
    where: '资源库 → 字典',
    sql: `select least((select max(number) - 2 from dictionary_editions where tenant_id = $t),
                       (select count(*) from dictionary_editions where tenant_id = $t and published_at is null and repeated > 0))`,
  },
  {
    who: 'lead',
    what: '公示：待确认的草稿',
    where: '推免 → 公示管理',
    sql: `select count(*) from assessment_publications where tenant_id = $t and confirmed_at is null`,
  },
  {
    who: 'lead',
    what: '临时授权，到期自动失效',
    where: '进行中的学期 → 人员权限 → 临时授权',
    sql: `select count(*) from role_grants where tenant_id = $t and resource_type is not null and valid_until > now()`,
  },
  {
    who: 'lead',
    what: '在批次中停用某人的一项权限',
    where: '进行中的学期 → 人员权限 → 人员',
    sql: `select count(*) from batch_access_denies where tenant_id = $t and batch_id in ${LIVE}`,
  },
  {
    who: 'lead',
    what: '移出与恢复参评',
    where: '进行中的学期 → 参评名单 → 已移出、变更记录',
    sql: `select count(*) from batch_participants where batch_id in ${LIVE} and status <> 'active'`,
  },
  {
    who: 'lead',
    what: '无人审核的环节',
    where: '推免 → 审核工作 → 提醒',
    sql: `select count(*) from review_instances ri join entries e on e.id = ri.entry_id
          where e.batch_id in ${LIVE} and ri.state = 'blocked'`,
  },
  {
    who: 'lead',
    what: '学院自定的驳回与复核原因',
    where: '进行中的学期 → 批次设置 → 审核原因',
    sql: rounds(`b.status = 'active' and b.review_reasons::text like '%不在认定目录内%'`),
  },

  // --- the administrator ---
  {
    who: 'admin',
    what: '人员名单导入，其中一次已撤销',
    where: '组织与权限 → 用户 → 导入记录',
    sql: `select count(*) - 1 from directory_imports where tenant_id = $t`,
  },
  {
    who: 'admin',
    what: '已停用的用户',
    where: '组织与权限 → 用户 → 已停用',
    sql: `select count(*) from users where tenant_id = $t and not enabled`,
  },
  {
    who: 'admin',
    what: '角色可以授予哪些角色',
    where: '组织与权限 → 角色 → 审核人任命',
    sql: `select count(*) from role_grant_rules where tenant_id = $t`,
  },
  {
    who: 'admin',
    what: '机构自定的用语',
    where: '设置 → 用语',
    sql: `select count(*) from tenant_setting_values where tenant_id = $t`,
  },
  {
    who: 'admin',
    what: '阶段模板',
    where: '任一批次 → 阶段安排 → 使用模板',
    sql: `select count(*) from phase_templates where tenant_id = $t`,
  },
  {
    who: 'admin',
    what: '审计日志',
    where: '审计日志',
    sql: `select count(*) from audit_events where tenant_id = $t`,
  },
  {
    who: 'admin',
    what: '另一个机构：企业培训学分认定',
    where: `${COMPANY.slug} 的机构地址，同一邮箱登录`,
    sql: `select count(*) from assessment_batches b join tenants x on x.id = b.tenant_id where x.slug = '${COMPANY.slug}' and b.status = 'active'`,
  },

  // --- nobody in particular ---
  {
    who: 'retired',
    what: '账号停用后无法登录（出错示例）',
    where: '登录页',
    sql: `select count(*) from users u join user_auth_bindings b on b.user_id = u.id where u.id = $me and not u.enabled`,
  },
  {
    who: 'anybody',
    what: '停用的机构和到期的机构无法访问（出错示例）',
    where: `${CLOSED.slug}、${EXPIRED.slug} 的机构地址`,
    sql: `select count(*) - 1 from tenants where (slug = '${CLOSED.slug}' and not enabled) or (slug = '${EXPIRED.slug}' and expires_at < now())`,
  },

  // --- made by using the running product ---
  ...(['student', 'class-lead', 'lead', 'admin'] as const).map((who): Feature => ({
    who,
    what: 'AI 助手对话记录',
    where: '右下角 AI 助手 → 历史对话',
    sql: `select count(*) from assistant_conversations where owner_id = $me and deleted_at is null`,
    served: true,
  })),
  {
    who: 'class-lead',
    what: 'AI 审核建议',
    where: '审核工作 → 打开一条申报 → 材料旁的提示',
    sql: `select count(*) from review_checks where tenant_id = $t and state = 'ready'`,
    served: true,
  },
  {
    who: 'student',
    what: '本人同意的协议',
    where: '我的 → 协议',
    sql: `select count(*) from agreement_answers where user_id = $me`,
    served: true,
  },
  {
    who: 'admin',
    what: '机构开通的 AI 能力与确认的条款',
    where: '设置 → AI 辅助',
    sql: `select count(*) from llm_features where tenant_id = $t and enabled`,
    served: true,
  },
]

/** counts every one of them, and answers those that came to nothing */
export const checkFeatures = async (
  pool: Pool,
  emails: Readonly<Record<Exclude<Viewer, 'anybody'>, string>>,
  served: boolean,
): Promise<readonly Feature[]> => {
  const { rows } = await pool.query<{ tenant: string; id: string; email: string }>(
    `select t.id as tenant, u.id, u.email from tenants t join users u on u.tenant_id = t.id
      where t.slug = $1 and u.email = any($2)`,
    [DEMO_TENANT, Object.values(emails)],
  )
  const tenant = rows[0]?.tenant
  const missing: Feature[] = []
  for (const feature of FEATURES) {
    if ((feature.served === true) !== served) continue
    const me =
      feature.who === 'anybody'
        ? undefined
        : rows.find((one) => one.email === emails[feature.who as 'admin'])?.id
    // ids this file put there itself, never anything somebody typed
    const asked = feature.sql.replaceAll('$t', `'${tenant}'`).replaceAll('$me', `'${me}'`)
    const found = await pool.query<{ count: string }>(asked).then(
      (result) => Number(Object.values(result.rows[0] ?? {})[0] ?? 0),
      (error: unknown) => {
        console.log(`  ${String(error)}`)
        return 0
      },
    )
    console.log(`  ${feature.who.padEnd(10)} ${String(found).padStart(6)}  ${feature.what}`)
    if (!(found > 0)) missing.push(feature)
  }
  return missing
}

if (import.meta.main) {
  const { demoAccountsFrom } = await import('./accounts.ts')
  const accounts = demoAccountsFrom(process.env)
  const pool = new Pool({ connectionString: demoUrl(), max: 2 })
  const missing = await checkFeatures(
    pool,
    {
      admin: accounts.presenters.admin.email,
      retired: accounts.retired.email,
      ...(Object.fromEntries(accounts.personas.map(({ key, email }) => [key, email])) as Record<
        PersonaKey,
        string
      >),
    },
    process.argv.includes('--served'),
  )
  await pool.end()
  if (missing.length > 0) {
    console.log(
      `\nnothing to show for:\n  ${missing.map(({ who, what }) => `${who}: ${what}`).join('\n  ')}`,
    )
    process.exitCode = 1
  }
}
