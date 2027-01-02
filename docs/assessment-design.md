# Qualy 综合素质测评域 · 完整设计与实施规范

> 状态：**核心业务规则已实施并持续维护**（2026-08-08 起）
>
> 本文是综测领域的**唯一权威文档**。早期设计稿、沙箱归属增补与后续用户裁决已经合并到
> 正文和 §32；原始逐会话教程不再留在当前文档树，需要追溯时使用 Git 历史。§7 的五条原则
> 另有 ADR 副本：`docs/adr/0004-0008`。

## 阅读说明

1. **`AGENTS.md` 是工程工作入口，本文档是领域定案。** Effect 纪律、API、测试、i18n 与租户等工程规则按 `AGENTS.md` 的任务路由读取；本文只在接口点处引用。两者冲突时停下来向用户报告，不要自行裁决。
2. 第一部分先讲业务，再进入架构和施工细节。不了解综测对象、参与者和流程时，不应直接把领域实现成通用 CRUD。
3. §7–§20 的设计决策已经过多轮讨论与外部审计收敛，视为冻结；实现时不重开方案讨论，发现与仓库现实冲突时报告并提出最小修正。§27 的推迟项**禁止提前建设**；§30 的问题遇到即问用户，不得替政策做假设。
4. §26 保留原实施顺序供追溯；当前修改以现有代码、测试和后续裁决为基线。验收必须真实执行，结果写在提交或交接中；`STATUS.md` 只在当前状态发生变化时更新。

---

# 第一部分 · 业务认知

## 1. 这个项目在做什么

**综合素质测评（简称"综测"）**是中国高校每学期对每位学生进行的一次量化评价，实行 100 分制：

```text
品德行为表现 15 分   = 基础分 9（教师评价 8 + 学生互评 1）+ 奖扣分
学业表现     75 分   = 课程加权平均 × 75% + 加扣分
文体表现     10 分   = 基础分 3 + 学生干部奖励 3 + 文体活动奖励 4
```

它是奖学金评定、评优评先、研究生推免和就业推荐的重要依据——**分数错一位小数都会引发真实争议**，这是整个系统对审计与可解释性要求极高的根源。

加扣分条目五花八门，举几个真实政策条款让你建立手感：

- 献血：凭献血证期末加 1 分（编码不得重复通过，管理员可限定为学校组织的几场活动）。
- 退役复学：所在学期加 3 分（上传退役证书，审核通过即得）。
- 优秀学生教官 +2、国旗班成员 +2、**兼具者共 3 分**（两个事实、一个组合上限——见 ADR-5）。
- 优秀寝室：学期查寝平均 ≥90 的寝室成员 +0.8、寝室长 +1（数据来自寝室管理域）。
- 专业竞赛：第一名国家级 3 / 省 2 / 市 1，第二名起每名递减 0.2，集体项目减半（参数化公式）。
- 科研：论文/课题/专利 × 主持人/第一~四参与人的二维查分表。
- 社会实践/志愿服务：1 项 0.5、2 项 0.8、3 项 1（**非线性计数分档**，不是逐条求和）。
- 各大项与若干子项均有封顶（品德加分后不超 15、文体内部 3+3+4 再封 10……）。

流程由政策刚性规定：**每年 3 月和 9 月公示学期综测成绩；学生自公示之日起三个工作日内可提出异议；工作小组三个工作日内答复；自第一次公示起六个工作日内进行第二次公示**；之后归档、打印材料、签字上报。

最后一个决定架构的政策事实：学校有统一办法，但**各学院可制定实施细则**（政策第八条）。同一道"献血"，不同学院的字段约束、审核链、甚至存在与否都可能不同。所以：**机制进代码（题型驱动），细则进配置（题目实例 = 数据行）**——这就是"插件化综测系统"的含义，不是每条政策一个插件。

## 2. 参与者与组织语境

租户 = 一所学校。组织树由 org 插件维护（ltree）：`学校 → 学院 → 年级 → 专业 → 班级`。批次的 scope 是任意子树（全校、某学院、某年级）。用户单类型单归属：学生通常挂在班级节点，编制特例（一个专业只有一人）可能直属专业——这会导致审核链上"班级"一级天然不存在，系统必须正确处理（ADR-4）。

| 角色            | 锚定位置              | 在综测里做什么                                                          |
| --------------- | --------------------- | ----------------------------------------------------------------------- |
| 学生            | 班级（或特例上级）    | 填报材料、查看成绩明细、对公示结果申诉                                  |
| 班长 / 学习委员 | 班级节点              | 大多数材料的第一级审核（normalTerminal）；可代录本班漏报材料（§13）     |
| 专业负责人      | 专业节点              | 疑点上审链的中间层                                                      |
| 年级负责人      | 年级节点              | 疑点上审链的中间层；部分高分项的普通终点                                |
| 辅导员          | 年级/学院（继承语义） | 审核链条终点：疑点与申诉的最终裁决者，唯一能在这两种流程中驳回/更正的人 |
| 学院/批次管理员 | 学院及以上            | 批次全生命周期：建批次、配题目、管阶段、跑公示、处理异常、归档          |

角色是 RBAC 授予，锚在组织节点上；"找到学生 A 的班长"永远意味着"从 A 在**本批次冻结的锚点**出发，向上找到最近的班级型节点，取该节点上持有班长角色的人"——不是全树搜索，也不是看 A 现在的实时归属（ADR-3）。

## 3. 一个学期的完整流程

把三种人的视角压进一条时间线（这也是默认阶段模板的由来）：

```text
[管理员] 创建批次：名称、组织范围、材料日期范围(daterange)、说明(markdown)
         套用阶段模板 → 配置 ScoreGroup 树与题目实例 → 激活 → 生成花名册快照
    ↓
预填报期        学生可新增/编辑草稿，不能提交（提前准备材料）
    ↓ scheduled
正式填报期      学生提交；代录漏报材料（§13）；第一级审核并行进行
    ↓ scheduled（提交截止 ≠ 审核截止，所以有下一阶段）
审核整理期      学生侧冻结；审核继续清尾；BLOCKED/疑点逐个处理
    ↓ 管理员：preflight 全绿 → 生成 ScoreRun → Publication READY → 预告(SCHEDULED)
    ↓ 到点自动 PUBLISHED，同一事务切入下一阶段
申诉期          学生查看第一次公示(S1)，对具体行/决定发起申诉；截止时间在发布时设定
    ↓ scheduled（申诉截止 = 不再受理新申诉）
申诉处理期      既有申诉继续裁决（维持/更正/上提）
    ↓ 管理员：发布第二次公示(S2，吸收更正，含排名)，同事务切入下一阶段
结果确认期      查看终版成绩与排名
    ↓
归档期          批次只读；打印材料、签字；多年后仍可逐字节还原当年结果
```

学生首页看到的不是内部状态机，而是这条时间线的人话版："当前：正式填报期 · 提交截止 9月5日 23:59 · 第一次成绩公示：9月10日 09:00（已预告）· 申诉截止：9月13日 17:00 · 最终成绩：待定"。**没有预告就显示"待定"，永远不显示"管理员尚未创建公示"这种系统内部语言。**

## 4. 一条材料的一生（用献血走一遍所有机制）

1. 张三在"无偿献血"题下**新增条目**：从 event_pick 里选"2026-03-31 · XX爱心献血屋"（日期+地点是一个整体选项，防止拼出不存在的组合）、填献血编码（正则校验）、上传献血证照片 → 生成 **EntryRevision 1**（不可变）。
2. **提交** → 系统按张三冻结的锚点解析出**有效审核链快照**：`班长/学委@软件2401(any, normalTerminal) → 专业负责人 → 年级负责人 → 辅导员`，创建 ReviewInstance；同键待审条目若已存在则给出软提示。
3. 班长收件箱（**拉模型**：按"当前 stage 的角色@节点 × 我的 RBAC 授予"实时查询）出现该条目。班长觉得证书日期模糊，点"**不确定，向上提审**"→ 进入 escalated 模式。
4. 专业负责人、年级负责人只能 comment / recommend / 继续上提；**辅导员（终点）approve** → 事务内占用 source_claim（编码在配置的唯一域内不得重复）→ 条目 approved。
5. 计分引擎把它作为已确认事实：+1 进品德组，封顶后计入总分。张三随时能在"我的成绩"看到**实时预览**与逐行 breakdown。
6. 第一次公示 S1 发布：张三 83.25。他对另一条**被驳回**的条目不服 → 从 S1 该行的 BreakdownLine 发起**申诉轮**（origin='appeal' 的新一轮 review_instances，锚定 publication + line，不指实时条目）→ 在同一条已快照链上越过 normalTerminal 继续 → 辅导员（终点）approve = **更正原决定**。
7. 第二次公示 S2：84.25，含年级排名。S1 原样保留——管理员可以解释"第一次 83.25 → 申诉更正 +1 → 第二次 84.25"。
8. 归档。三年后重新打印，看到的仍是当年的 Revision、审核事件与 S2，不重算。

## 5. 我们从哪里来：旧 Excel

此系统之前，整个流程靠一张班委手填的 Excel 横表：行 = 学生，列 = 各题字段，公式自动算总分；"避免重复加分"靠班委人工翻既往学期的旧表核对；填错格式靠"打回"。旧表教给我们的，分三类处理：

- **保留的便宜能力**：字段正则校验（活动名必须含届次/年份/"校赛"——直接消灭大半"打回"）、`enum_with_other`（佐证材料类型 A–G + 手动输入）、`event_pick`、规范化 source_key（重复核对从人肉变成唯一约束）。
- **改变的交互**：学生自填为主；**修改永远只有本人**——审核人发现填错在驳回里附修改建议，由学生自己照着改（管理员在线 Excel 改学生内容不做）。**代录**只是创建代理：替学生提交其本可自提的漏报材料，subject=学生、照常走审核链（§32.16）。行政事实（扣分、特殊加分）是另一条 trusted 路径，见 §13。
- **明确推迟的旧机制**：跨学期补录补差、累计限额、月度小结平均、自定义公式沙箱——旧表里存在 ≠ 新细则需要，等真实需求触发（§27）。

## 6. 为什么不能做成普通 CRUD

八个决定架构的业务特征：① 校规统一但院系细则不同（驱动+配置）；② 不同材料审核路线完全不同（受限审核链）；③ 审核人取决于学生的组织位置（锚点解析）；④ 材料只由本人修改（代录仅创建，行政事实由权威录入），每次变更必须完整审计（不可变 Revision）；⑤ 第一次公示后允许申诉，公示结果必须永久可追溯（不可变 Publication）；⑥ 分数有分组、封顶、取最高、查表、计数分档（纯函数计分 + ScoreGroup 树）；⑦ 数据来源混合：学生填报 / 教师评价 / 成绩库 / 寝室系统（interaction: entry|task|derived）；⑧ 批次持续数周，期间换届、转组织，历史业务不能漂移（快照结构 + 实时身份）。

核心问题一句话：**把一个长周期、多角色、多规则、可申诉、必须可审计的评价流程，建模成稳定的业务系统**——既不能退化成 CRUD，也不许膨胀成 BPMN / 低代码平台 / 万能规则引擎。

---

# 第二部分 · 冻结的架构决策

## 7. 五条 ADR（写入 docs/adr）

**ADR-1 正式公示永远是不可变快照。** 系统只有两类成绩：实时预览（provisional，随审核/撤回/评分/更正不断变化）与正式公示（released，immutable）。学生申诉必须能指着"第一次公示中的这一行"；因此 S1 永不原地改成 S2，申诉更正产生新输入、生成 S2，S1 原样保留。~~只有完整、通过 preflight、由 READY 的 ScoreRun 支撑的快照才可进入 SCHEDULED；SCHEDULED 存续期间一切影响其输入的写操作被拒绝（先取消预告）~~（已由 §32.117 取代：公示写明数据截止时间，不冻结批次）。不存在"动态正式公示"。

**ADR-2 审核中的"不确定"与学生"申诉"是两个工作流。** 审核员点"不确定，向上提审"= Review Escalation，走主链的疑点延伸段，动作词汇是 通过/驳回/上提；学生对已公示结果或既有决定的异议 = Appeal，终局动作词汇是 **维持原决定 / 更正原决定 / 上提复核**。（修订 2026-08-09：**概念仍分，存储统一为"轮"**——申诉/复查是 review_instances 的新一轮而非独立表，词汇、锚定、仅终点可驳、审计可分四条动机全部保留，见 ADR 0005 修订段与 §15、§32.14。）（**再修订 2026-09-25**：审核员只回答「通过 / 不通过，通过时认定为什么」，「维持 / 更正 / 撤销」由系统比较前后事实派生，不是审核员的按钮；复核链改为意见流水线；复查走完整复核链，见 §32.87。）

**ADR-3 审核路线冻结，普通审核人实时解析。** 每个参与者在批次内有唯一冻结的 assessmentAnchor；审核路线（有效链结构：哪些 stage、锚在哪些节点、quorum、normalTerminal、被跳过的 stage 及原因）在提交时快照。但 **single/any 节点不保存具体审核人 user id**——收件箱按"当前 stage 的角色@节点 × RBAC 授予"实时解析：班长换届，旧班长收件箱即时清空、新班长即时可见，零任务迁移。只有 all / atLeast(n) 计票节点在进入时快照 voter set（稳定分母）；已投票永久有效。

**ADR-4 缺审核人三分，绝不静默转移审批权。**

- _结构性缺失_：锚点祖先链上根本不存在该 nodeType 节点（专业直属生没有班级）→ 跳过该 stage、记录原因、normalTerminal 向后顺延。这是合法组织形态。
- _职位空缺_：节点存在但无人持有角色 → 条目/实例 `BLOCKED`，告警管理员补任命或转派。**不能偷偷找上一级替代**——那是静默转移审批权。
- _自审冲突_：解析结果含提交人本人 → 从候选中剔除；single/any 剔空则该 stage 对本条目跳过（记录 `self_review_conflict` 事件，normalTerminal 照 a 顺延）；计票节点剔除后 quorum 不可达 → 按 b 处理。绝不允许自己审自己。
- 任何情况下：terminal stage 必须存在且解析非空，否则拒绝提交并告警。不允许零人审核。

**ADR-5 Claim 与 ScoreGroup 分离。** 题目回答"这个事实成立吗、单独值多少分"；ScoreGroup 回答"多个事实组合后计多少"。教官 +2 与国旗班 +2 是两个题目（分别举证/审核/申诉），挂进同一 cap=3 的组 → 2 / 2 / min(4,3)=3。禁止在题型内部写 `if 国旗班 then …`；组合规则（封顶、互斥、取最高）永远属于组，不属于单个题型。

## 8. 领域对象总览

```text
AssessmentBatch（聚合根）
├── PhasePlan：BatchPhase[]（有名业务阶段 + 权限档案 + 进入方式）
├── Roster：BatchParticipant[]（冻结 assessmentAnchor）
├── ScoreGroup 树（品德15 / 学业75 / 文体10 及子组，嵌套 cap）
├── AssessmentItem[]（题型驱动 id + 实例配置数据行）
│     └── Entry ── EntryRevision[]（不可变） ── ReviewInstance（主链投影）
├── ScoreRun[]（冻结输入的批次级计算）
├── Publication(preliminary) ── 申诉/复查轮（review_instances origin='appeal'，锚定 S1 的行）
├── Publication(final)
└── Archive（引用终版，只读打印）
```

## 9. Batch 与 Roster

**AssessmentBatch**：`name, description_md, material_range(daterange), timezone(默认 'Asia/Shanghai'), status(draft|active|archived), config_revision, current_phase_id(投影)`；scope 落在配套表 `batch_scope_nodes(batch_id, node_id)`——**节点集合，不是单一子树**（裁决 §32.35）。

- **材料日期用 `daterange` 左闭右开**（`[2026-03-01, 2026-09-01)`）：证书只有日期没有时间，彻底避开 23:59:59.999 与时区噪音。daterange 自定义类型**仿照 org 插件 `src/db/ltree.ts` 先例**实现。题型可继续缩窄：合法日期 = `batch.material_range ∩ item.dateConstraint`。阶段等流程时间一律 `timestamptz`，按 batch.timezone 展示。（2026-09-25 裁决 #26：阶段时间按批次时区显示并标示，输入、阶段边界解释、历史事件都用 batch.timezone；数据库仍只存 timestamptz。**实现**：排期输入的墙上时间按 batch.timezone 换算成 instant，与读者设备的时区无关；夏令时拨快跳过的墙上时间一律取其后第一个存在的时刻（即切换时刻，纽约 02:30 → 03:00），拨回重复的取先出现的一次，各时区同一规则，排期输入处当场提示将按哪个时刻保存；阶段边界、历史事件、「今天 / 昨天」与按日分组都按批次日历；阶段安排、排期输入与阶段流程处标示时区，排期输入处括注的偏移取所填时刻的偏移；读者设备与批次在前后半年内任一时候读数不同（如伦敦设备看拉各斯批次，夏季同为 GMT+1、冬季差一小时），进入批次工作区时弹出一次自动关闭的通知，不占正文空间，同批次切页不重复；阶段时间、批次列表、首页批次卡片与参评批次记录的主文案仍按批次时区显示；设备在所示时刻的偏移与批次不同时，以虚线下划线标示，悬停或键盘聚焦可查看本地时间。管理员可在批次设置修改时区；只改变时间的显示、批次日历与新排期输入的解释，不改写已保存的计划和实际时刻。**已知偏离，待定**（实现时的取舍，未经 owner 裁决，不是裁决内容）：跨批次的个人记录页（某人的申报记录）行上没有批次时区，暂按设备时区显示，与裁决「历史事件都用 batch timezone」不符，补齐依赖服务端在该列表的行视图（userEntryView，裁决 #21 收紧过的端点）上带出批次时区。）
- **scope = 人群的定义（intent），roster = 人群的事实**（裁决 §32.35，"纯导入模式"否决——导入完成后系统不再知道批次面向谁，**新迁入检测因此失明**：转入生既不在花名册也不在任何落库定义里，无从发现）。scope 是**节点集合**（`batch_scope_nodes`，"只允许 1/2/3 班填报"= 一个批次三个节点，~~v1 不做不连续多 scope~~ 撤销）；只存 node_id，**路径实时解析**——引用的是"这些组织单位"，单位挪动批次跟着单位走，原 scope_path 快照列取消（要冻结的是 roster，不是 intent）。刻意**不带 org_nodes 外键**：节点被删除 → diff 面板出 **scope 完整性警告**，生成与新迁入检测跳过该节点，roster 既有成员因 lineage 冻结不受影响。校验：同租户；**拒绝互为祖先后代的选择**（并集语义下嵌套无害但必然困惑管理员）；集合非空。管辖判定随之泛化：创建与管理批次要求操作者的 batch.manage reach **覆盖每个 scope 节点**。draft 期 scope 可改（active 锁定——roster 已依赖它）。范围外手工纳入（借读生等锚点不在任何 scope 子树内者）v1 不做，触发条件记 §27。新迁入谓词 = 在任一 scope 子树内 ∧ 类型匹配 ∧ 不在 roster。description_md 是管理员业务数据，i18n 上属 **literal**，不进 message catalog。
- **One Batch = One Rule Set**（不变量，裁决 §32.19）：一个批次内所有 participant 共用同一套 Item / ScoreGroup / 评分规则。软件学院与英语学院细则不同 → **开两个批次**，而不是在一个全校批次里加 item 适用性 DSL 或按院覆盖计分——那会让系统复杂度翻倍。未来真需要学校统一管理多个子批次时再建 `AssessmentCampaign` 上层编排（触发条件记 §27），绝不现在做。
- **批次生命周期只有四步，且没有"激活"这个动作**（裁决 §32.43）：`草稿 →(为首阶段排期/直接开始) 待开始 →(首阶段实际进入) 进行中 →(末阶段进行中 + 管理员归档) 已归档 →(凭事由重新开启 + 新阶段) 进行中`。存储仍是 `draft|active|archived` 三值,**「待开始」是派生的**（`active` 且 `current_phase_id is null`),中文一律说草稿/待开始/进行中/已归档,**不出现"激活"**。可逆性边界:**任一 phase 曾 `actual_entry_at != null`,批次永不回草稿**;取消首阶段排期(且无任何实际进入)= 释放尚未兑现的承诺,回草稿并丢弃名单快照;**删除只针对从未开始的草稿**(配置而已,不是任何人的历史),已跑过的一律归档不删除;**归档普通流程不可逆**,要继续只能**向前重新开启**。「有没有用户访问过」不作为删除判据——访问不是可靠的领域事实,判据是**有没有产生业务事实**。
- **配置生命周期是分级的，不是"出现提交后冻结"**（裁决 §32.8——配置错误恰恰是被填报过程发现的，把修改做成重流程等于逼管理员绕过系统）：
  - 批次 **draft**：随便改，零仪式。
  - **激活后、S1 前、无 SCHEDULED**：自由编辑；每次保存追加一条配置事件（操作人、前后 diff、可选理由），保存时给影响提示（"本题已有 37 人提交"）作**确认对话框**而非审批流程；在途 ReviewInstance 保持已快照的链不受影响（"重新路由在途条目"开关**删除**——与链快照不可变冲突；将来真需要 = 取消旧实例 + 开新实例，触发条件记 §27）。
  - （本条已由 §32.117 ②取代：公示之后规则和名单照常可以修改）**S1（preliminary）已发布后：评分语义冻结**（ADR 0009；冻结绑定于"存在未被 retract 的 preliminary publication"——retract 即解冻回上一档规则，新 S1 发布再冻）——calculator/aggregator/组树（cap/floor/结构）/题目计分配置/参与者集合不可普通修改；要改必须 `retractPreliminary(reason)` 撤回公示 → 修正 → 重新 ScoreRun → 重新发布可申诉的 preliminary。S1 后仍可变的只有：申诉/复查裁决、既有事实状态变化、行政认定录入（S2 preflight 显式确认）、装饰性文本（审计）。S1 后要新增题目/改计分再开补充期，**强制走 retract**——新题的分也要经过一次可申诉的公示。
  - （本条已由 §32.117 ②取代）存在 **SCHEDULED** 公示：冻结，拒绝写入，先取消预告（§17）。
  - **归档后**：只读（业务事实与配置只读；授权只许收不许放，见 §32.90①，裁决 #28）。
  - **理由必填按操作类型挂，不按阶段挂**：题目作废必填；active 批次上任何**计分语义变更**（calculator/参数/聚合器/cap/换组）必填；装饰性修改（标题、说明、字段 label）理由可选——S2 与 S1 的规则性差异说明素材由此而来。
  - **"改了必须可重算"是现有快照体系的免费推论**：批次上单调递增的 config_revision 进 ScoreRun 的 input_manifest，配置一改旧 run 的 manifest 落后，preflight 自动判"试算已过期需重跑"，零新机制。`BatchConfigRevision` 因此降级为 **append-only 配置事件日志 + 单调计数器**，不是审批实体。
  - 材料范围修改前做 impact check（列出将越界的既有条目）。

**BatchParticipant**：`batch_id, user_id(唯一对), assessment_anchor_node_id, anchor_path(ltree 快照), user_type_id, status(active|excluded), included_at, excluded_at?`。

- **创建批次时**同步生成（裁决 §32.45 再次提前；单条 `INSERT…SELECT`，EXISTS 于 scope 节点集合的并集 + 用户类型过滤，事务内完成，不上队列；嵌套选择已在写入时拒绝，子树两两不相交）——与访问授权基线同一个事务：草稿期两者都可检查，改动 scope 或人员类型则重新绘制；首次排期只校验与推进状态，不再初始化任何东西（裁决 §32.45 取代 §32.43 的「首次排期冻结」）。
- **锚点是批次自治的边界，不是在途条目的稳定器**（表述修正，裁决 §32.7）：在途条目的稳定靠 ReviewInstance 提交时快照的**有效链**——链钉死的是节点，实时解析的是"该节点此刻谁持有角色"，所以学生转走后旧链照常由**原节点**的现任审核（有意为之：否则任何转移都会把在途条目甩进可能无人的新链）。roster 的 `assessment_anchor_node_id + anchor_path` 买的是**此后**的语义：新提交与申诉按冻结锚点路由（学期中转走的学生在原单位完成本学期综测，材料不会出现在新学院毫无上下文的收件箱）、排名分区确定（partition key 取锚点祖先）、行政录入的管辖判定稳定、以及管理员的控制杆——转移不静默改变批次行为，而是进 diff 面板显式应用，应用时当场校验新链（"新锚点下班长一级无人，应用后**该生此后的新提交**将 BLOCKED，确认？"——在途条目保持已快照链不受影响）。仅有 anchor_path 还不够（第二轮审计 P0）：ltree 冻结了 ID 链，但没冻结**每一级当时的节点类型**，而 org 的节点类型变更是仓库的真实设计面——类型漂移后 `RoleAt(nodeType)` 会解析错位。所以 participant 另存 **anchor_lineage jsonb**：`[{nodeId, nodeTypeId}]` 自锚点到根逐级冻结，`RoleAt` 从 lineage 找节点、再在该冻结节点上实时解析角色持有人——组织语境 frozen、持有人 live，这才完整兑现 ADR 0006。存 jsonb 不建独立表：快照的本义是与活数据脱钩，独立表配 FK 反而把冻结数据重新拴回可能被删的活节点，且 lineage 永远整条读取、不按层查询。anchor_path 保留，继续服务子树范围判断（管辖 canAt、diff）。成员资格已用快照（excluded 保历史），位置若实时会得到嵌合体语义——两者是"谁、以什么位置参加本批次"这同一事实的两半。可配糖："该生**首次提交前**锚点变更自动同步"（低风险开关）；首提之后必须走 diff 面板。不从用户实时 membership 推断；本系统单归属，未来双学位歧义在 enrollment 层解决，禁止改 org 全局约束。
- **永不自动增删，转入转出对称**（裁决 §32.7）：组织树变化后 diff 面板列出新迁入（未纳入）/已迁出（仍在册）/锚点变更/**用户类型或资格变更**，外加 **scope 完整性警告**（scope 行指向已删除节点），管理员显式应用。**漂移检测 on-read 派生**（面板打开现算、徽标同源），不进巡检也不用每分钟扫——漂移有天然的请求驱动发现路径（转入生自己会打开批次页，管理员会开面板）且不阻塞任何在途流程；真需要主动提醒时在五分钟巡检摘要里加一个 diff 计数（触发条件留档，现在不做）。**转入不自动纳入**——转出不自动删 + 转入自动加 = 每次学期中转移都制造**双重参与**（同一学期两个批次同时算分、公示、排名），而"这学期他在哪边评"是政策与两院协调问题，且系统只能看见自己（对方学院可能不用本系统，跨批次查重只覆盖子集），纳入判断的 owner 是人。系统辅助：纳入时查该 user 在其他未归档批次的 active 记录并警告；当场校验新锚点下的有效链。"填报截止前自动纳入"开关保留但**默认关**，且加"其他批次无 active 记录"守卫。scope 内未纳入的学生打开批次页显示"你尚未被纳入本批次，如有疑问联系学院"。已迁出者置 `excluded` 保留全部历史（Entry/Review/Score/Publication/Appeal 的业务归属不能悬空）；~~显式移出时管理员当场决定其条目去向~~（被 §32.88 取代：移出即失去一切写权，在途轮在移出事务里按 origin 终结，不再有逐条去向选择）。锚点变更只影响此后新提交条目的路由，在途条目保持已快照的链。
- **实时组织树与 roster 的差异不是公示 blocker**——快照的意义就是隔离漂移。只有真正的 roster 完整性问题才 block：participant 缺 anchor、重复行、管理员已明确要求纳入但未裁决的新生。
- 花名册是一切的分母：计分迭代对象、评价任务完整性基准、公示覆盖范围。无任何提交的学生也在计分与公示中（基础分由规则给出，**不为默认分预创建记录**——事实落表、规则进引擎）。

## 10. Phase：时间管理的主模型

管理员思考的是"现在什么阶段、这个阶段能干什么"，不是一堆能力窗口的集合运算——所以 **Phase = 有名称的业务状态 + 权限 Profile + 进入方式**，是配置与用户认知的主模型。公示不是阶段（§17）。

**batch_phases**：`batch_id, ordinal(唯一对), phase_key(kind), display_name, entry_trigger(**scheduled|manual|publication**), planned_entry_at?, actual_entry_at?, entry_offset(jsonb?), estimated_entry_at?, opens_publication_id?, permission_profile(jsonb: code[]), source_template_id?, source_template_version?`。三种时间形态各有落点（第三轮审计 §2——模板应用是复制，offset 不落列则事件发生时无据可物化）：`entry_offset` 存模板复制来的时长规格（锚"前一边界的 actual"，上游事件发生时物化进 planned_entry_at，物化前可改）；`estimated_entry_at` 纯展示"约"，与任何 trigger 共存；`opens_publication_id` 的**绑定生命周期**（裁决 §32.26——约束挂在武装时刻，不是创建时刻）：创建时 NULL 合法（= 未武装态，模板建批次天然合法）；`schedulePreliminary` 绑定并武装；**未进入前可重绑**（公示 CANCELLED 即释放绑定、阶段回未武装、下游已物化 planned 清空——"取消回待定"的机械实现）；`actual_entry_at` 一旦产生，绑定永久不可改。约束三条：非 publication trigger 必须 NULL；publication trigger 可 NULL；部分唯一 `WHERE opens_publication_id IS NOT NULL` 保一一对应。M1 落 nullable uuid 列（无 FK——publications 表 M5 才建，届时一条 ALTER 补 FK）。这是四成员的受限领域联合，不是规则引擎。配套两张 join 表 `phase_item_scopes(phase_id, item_id)` 与 `phase_participant_scopes(phase_id, participant_id)`（补充期的作用范围，§11；两者同为空 = 普通阶段）。

- **不存 start/end**。区间 = `[本阶段 actual_entry_at, 下一阶段 actual_entry_at)`，派生而非存储——空隙和重叠在这个表达下写不出来；末阶段 `[start, ∞)`。批次冗余 current_phase_id 作查询投影。
- **actual_entry_at = 语义生效时刻**（裁决 §32.10）：scheduled 边界触发时写入的是 **planned 值**——阶段在法律意义上于计划时刻开始，哪怕调度 fiber 晚了 47 秒才扫到；机器执行时刻另记 `phase_events.processed_at`。manual 边界的 actual = 动作事务时间。这与 Publication 的 `publish_at`（承诺）/`published_at`（执行）是同一个模式，两处对称。**planned 与 actual 分离，历史永不改写**：未发生的 planned 可改（审计 + 可选通知学生）；actual 一旦产生永久不可修改。要"重开填报"就在序列中插入新阶段（补充填报期）——历史于是能被准确讲述。
- **PhaseGate 按时钟判定，不按物化状态**：`effectivePhase(now)` 在当前物化阶段基础上向后看——下一边界是 scheduled 且 planned 已过、**或是 publication 边界且其所绑公示 effectivePublished(now) 为真**（§17），即视为已进入（连续多个都过了就循环推进），物化只是追认。"9.5 00:00 截止"精确到秒兑现，与调度延迟彻底解耦（调度器宕机七分钟也说得清 00:03 提交的那条算不算数）。
- **时间线是队列，武装前缀精化**（第三轮审计 §2）：**武装前缀 = 从队头起，穿过 scheduled 边界与"已绑定 SCHEDULED 公示"的 publication 边界，止于首个未武装边界**（manual，或未绑草稿的 publication）。调度器只推进武装前缀内到点的边界；前缀之外的任何 scheduled 时间都不会被触发。公示被 retract/cancel 时，其下游已物化的 planned 一并清空回"待定"。下游时间只有三种形态：① **硬计划**（绝对时间、自动生效）——只允许出现在"队头到第一个未发生的 manual 边界"的连续前缀上（校验强制），学期初能定死的日历段属于此类；② **偏移量**——挂在事件边界之后的段在模板里存**时长**（申诉期 = 发布后 +1 天 / +3 工作日），**锚的语义时刻一旦确定即可物化**（裁决 §32.34）：manual 边界在事件发生时确定；SCHEDULED 公示的 publish_at 在 schedule 时刻就已确定——申诉截止此刻已是对学生的承诺，允许提前物化，cancel/retract 再清除；③ **预计**——纯展示的软时间（"第一次公示：约 9 月 10 日"），不武装、不生效、可随便改。物化下游时间时若早于上游 actual → 拒绝并要求重设，不静默压缩阶段。
- **边界分两类**：**承诺型**（面向学生的 deadline：填报截止、申诉截止）到点必然生效、一秒不差，绝不因内部状态延迟——这是对用户的信用；**里程碑型**（面向流程：审核结束、公示发布、归档）guard 优先于时钟——到点但 guard 红 → 告警给人，绝不强行切。公示 preflight 是这一原则的第一个实例，审核期结束是第二个。**公示发布是会转化的边界**（裁决 §32.34）：进入 SCHEDULED 之前是 guard 控制的里程碑；一旦 SCHEDULED，就转化为**承诺型**——到点必须发布（§32.18 的照发语义由此而来）。
- **审核期怎么结束**（一个 manual 边界的三个旋钮，裁决 §32.11）：提审关闭后待审数单调递减（`count(review_instances where state in (active, blocked))`，blocked 计入；插入 scoped 补充期会让计数回升——显式动作，回升即预期），"全部审完"因此是稳定谓词。① **手动按钮（默认）**：batch-admin 常驻"剩余 n 条在审"计数器（分列 在审/疑点上行/卡死），归零时"结束审核期"点亮，未归零时变为"强制结束"（force-advance + 必填理由）；动作内断言当前 profile 的 entry.submit 已关闭且无 active 补充期。② **计划时间 = SLA（可选）**：给该 manual 边界填 planned——不自动切，只做逾期检测（到点未归零 → 批次告警 + 滞留清单）。③ **归零自动切（可选开关）**`auto_advance_on_review_completion`：骑在巡检上（§14），归零即 advance——硬编码的领域条件，与 publishPreliminary 同一性质，**不是**通用条件引擎。推荐默认：手动 + SLA——"结账"是值得人类按下的按钮，它同时是对"可以进入公示准备"的确认。
- **phase_events**（append-only）：计划修改与实际切换全部落审计事件（kind, phase_id, planned_at / actual_at, processed_at, actor, reason）。
- **调度器**：core layer 内 fork 一根 Effect fiber，每分钟幂等扫描 ① 队头 scheduled 边界 ② due 的 SCHEDULED publication；另挂五分钟档的监护巡检（§14）。单实例假设（与迁移器同款表述），动作幂等可重入。**不引入 Redis/BullMQ/分布式锁**。
- **PhaseTemplate**：租户级预设（阶段名/顺序/权限 Profile/**时间形态：硬计划锚点或偏移时长**/trigger）。应用 = **复制**并记 source_template_id/version（仅审计溯源），绝不运行时继承；改模板不影响既有批次。
- 手动切换 `advancePhase(to, reason?)` 走 `assessment.batch.manage`；跳过 guard 的强制切换要求 `assessment.batch.force-advance` + 必填理由。插入阶段只能插在当前阶段之后（ordinal 事务内重排，外部无引用），**允许插到序列末尾**（裁决 §32.37）；权限 profile 可直接套用模板段。

**默认阶段序列**（含公示创建期）：

```text
预填报        scheduled  硬计划
正式填报      scheduled  硬计划
审核整理      scheduled  硬计划（承诺型截止：提交关闭，审核继续清尾）
公示创建      manual    "结束审核"（里程碑型；guard=待审归零，可挂 SLA / 自动切）
申诉          由 SCHEDULED Publication 发布驱动进入；显示时间直接取 publication.publish_at
              （单一事实源，不复制进 planned，杜绝两处不同步）
申诉处理      scheduled  发布时刻按模板偏移物化（承诺型截止：申诉关闭，存量继续裁决）
结果确认      由 publishFinal 驱动进入（里程碑型）
归档          manual    terminal（里程碑型）
```

**没有"公示期"**（公示不是阶段），但有**公示创建期**：它给学生"审核已完成、公示准备中"的明确信号；`publishPreliminary` 的 guard 检查当前处于此阶段——先结账、再 preflight、再预告，向导式一条流。时间线渲染的取值优先级一次定死：`actual（已发生）> 队头 scheduled 的 planned（确定）> 关联 publication 的 publish_at（已预告）> 预计（约）> 待定`——任何时刻的时间线都是诚实的：日历段确定，事件段随事件逐格点亮。

## 11. 三层授权

```text
authorize(principal, code, resource) =
  RBAC.can(principal, code, resource.scope)            # 身份与组织授权（既有 rbac，不动）
  ∧ PhaseGate.allows(currentPhase, code)               # 时间开放上限（只减不加）
  ∧ ResourcePolicy.allows(resource.state, action)      # 对象状态机 guard
```

**PhaseGate**：**rbac 原封不动，零改动**（裁决 §32.13）。曾考虑给权限目录加 `phaseControlled?: boolean` 元数据，被分层反对否决——`phaseControlled` 是 PhaseGate 的词汇，PhaseGate 住在 assessment；`PermissionDefinition` 的契约注释本就写明"刻意不放别人的关切"（哪个通道可携带、谁默认持有都被刻意排除），往里加上层旗标恰好违反这个契约自己文档化的原则。而且事实基础是：**所有被门控的权限全部是 `assessment.*` 自己的码**——"哪些码受门控"这份注册表是门的属性，不是权限定义的属性。

实现落在 assessment 自己的 `src/permissions.ts` 叶子（照 org 先例）：权限声明 `Access.permissions` 照常上车（纯 rbac 契约形状），旁边同文件导出 `PHASE_GATED: Set<string>` 白名单——成员 = 下表 ✓ 列，一字不多。启动断言集合 ⊆ 本插件声明的码（防手滑）。判定：`PHASE_GATED.has(code) ? code ∈ currentPhase.permission_profile : true`，**fail closed** 语义不变——新增受控权限在旧 Profile 缺席即拒绝。阶段编辑器的数据源就是这个集合（code + name 同文件可取）。

由此获得一个**结构性安全升级**：原方案里任何插件理论上都能给任意权限打旗（需要额外校验拦"给 auth.login 打旗"），现在 `auth.login / org.* / iam.*` 在结构上就不可能出现在阶段编辑器——它们不在 assessment 的集合里，不需要任何校验去拦。PhaseGate 只限制、绝不授予：阶段开放 review.process 不会让无审核 RBAC 的学生获得审核权。未来某驱动插件要新增受门控权限时，给 `ItemTypeDriver` 加 `gatedPermissions?: readonly string[]`，prepare 相与题型目录一起并入集合——与驱动注册题型同一条机制，现在不建。

**ResourcePolicy** 即条目/申诉状态机的动作 guard：正式填报期 + RBAC 允许 entry.edit，但条目 IN_REVIEW → 仍拒绝。

**scoped 补充期**（裁决 §32.11 的配套）：PhaseGate 签名为 `allows(phase, code, ctx?)`——item-scope 仅约束**创建族**（create/edit/submit/withdraw/proxy/record）：检查 `ctx.itemId ∈ phase_item_scopes`；**resubmit 天然不受 item scope 限制**（它锚定公示行，本就跨题——第三轮审计裁决）；participant-scope 对 entry 动作族全体生效（`ctx.participantId ∈ phase_participant_scopes`）；两 scope 空集 = 不限。`review.process` 与 `review.reopen` **永不受 scope 限制**——新交上来的东西总得有人审。item-scope 服务"改题/新增题后开补充提交期，只对被改的题操作"；participant-scope 服务"审核期后才被纳入的转入生，单独开补充期，全班不受影响"。UI：scoped 阶段下填报中心只点亮范围内的题，其余锁定注明"本阶段仅开放：…"；范围外学生时间线显示"补充提交（仅限指定题目/人员）"。

**authorize 返回结构化拒因，不是布尔**：三层再叠 scope 之后拒因已有六七种，"已过提交截止 / 本阶段仅开放部分题目 / 条目审核中不可编辑 / 该题已作废"是完全不同的用户体验——拒因枚举一次定义，全端复用。

**两种授权来源，不是一种**（§32.46）：**RBAC 权限目录**（`./permissions`，`Access.permissions` 上车）只收「因职责被委托去操作别人或共享资源」的能力；**参评人操作码**（`PARTICIPANT_ACTION_CODES`，不进目录、不可被任何角色授予）是「对自己的东西做什么」，资格来自在花名册里。两者共用一套 code 命名，因为阶段开关（`permissionProfile`）管的是「此刻开放哪些业务操作」，它不关心某个操作的资格来自角色还是花名册。

**权限目录**（`./permissions` 纯常量，`Access.permissions` 上车）：

| code                             | phaseControlled | 说明                                                                                                                                               |
| -------------------------------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| assessment.batch.manage          | ×               | 批次/阶段/题目/花名册管理（org-scope）                                                                                                             |
| assessment.batch.force-advance   | ×               | 强制切换阶段（必填理由）                                                                                                                           |
| assessment.publication.manage    | ×               | 生成、设置、确认和结束公示，由公示插件提供；另须能管理整个批次（§32.119 ⑥）                                                                        |
| assessment.entry.proxy           | ✓               | **代录**：替学生提交其本可自提的材料（subject=学生，走正常审核链，§13）。**暂不提供**（§32.91⑥，裁决 #22）：不进目录、批次接纳与阶段编辑器，码保留 |
| assessment.entry.record          | ✓               | **行政认定**：扣分与特殊加分，trusted 直接生效不走审核（§13）                                                                                      |
| assessment.entry.resubmit        | ✓               | 对**终态条目**发起新一轮（申诉窗内即申诉轮，§15）                                                                                                  |
| assessment.review.process        | ✓               | 审核链动作（approve/reject/escalate/投票）                                                                                                         |
| assessment.review.reopen         | ✓               | 复查：替参评人对已定结论发起申诉，走完整复核链，不消耗其申诉（§32.87）                                                                             |
| assessment.entry.redetermine     | ×               | 重新认定：流程外直接给出新结论，系统管理员不天然拥有（§32.87）                                                                                     |
| assessment.entry.read-all        | ×               | 查看全部申报：无任务上下文地查看参评人提交过的全部申报与成绩账页，只读（§32.98）                                                                   |
| assessment.statistics.view       | ×               | 查看统计：成绩、项目和审核的统计，只含覆盖范围内的参评人；管理批次的人不需要它（§32.121 ⑥）                                                        |
| ~~assessment.result.view-peers~~ | ✓               | 已删除：看到他人的什么由每次公示的设置决定（§32.119 ⑥）                                                                                            |
| ~~assessment.ranking.view~~      | ✓               | 已删除：同上                                                                                                                                       |

**参评人操作码**（不在上表，也不在 RBAC 目录里）：`assessment.entry.create / edit / submit / withdraw` 与 `assessment.result.view-self`。
前四个受阶段开关控制，`result.view-self` 不受控（任何阶段都可进成绩页，页面内容随状态变化：预览→S1→S2）。

`assessment.review.reassign` **v1 删除**（拉模型下语义悬空；空缺的正道是补授角色 + 巡检自愈）；
reviewer override 设计留档，触发条件："出现不能正式授予角色、但需要此人审这一个实例的真实场景"，
届时按 review_stage_override(instance, stage, explicit_user_ids, reason) 建，名字用 override。
appeal.create / appeal.process **随统一轮模型取消**（§15）——申诉窗是 phase 开关组合，不是独立权限族。

**权限码用连字符分段**（`force-advance`、`view-self`），与仓库既有 `iam.tenant-role.bind` 一致；
段内下划线是本设计稿的写法，落库时统一（裁决 §32.3）。表中 phaseControlled 列的 ✓ 即
**PHASE_GATED 集合成员**——它是 assessment 自有的白名单，不是 rbac 字段（裁决 §32.13）。

**默认阶段权限矩阵**（全是 permission_profile 配置，零特判代码）：

| Phase    | create/edit | submit    | proxy | record | review | resubmit | reopen | view-peers | ranking |
| -------- | ----------- | --------- | ----- | ------ | ------ | -------- | ------ | ---------- | ------- |
| 预填报   | ✓           | ×         | ×     | ✓      | ×      | ×        | ×      | ×          | ×       |
| 正式填报 | ✓           | ✓         | ✓     | ✓      | ✓      | ×        | ×      | ×          | ×       |
| 审核整理 | ×           | ×         | ×     | ✓      | ✓      | ×        | ✓      | ×          | ×       |
| 公示创建 | ×           | ×         | ×     | ×      | ×      | ×        | ×      | ×          | ×       |
| 申诉     | ✓(scoped)   | ✓(scoped) | ×     | ✓      | ✓      | ✓        | ✓      | 按配置     | ×       |
| 申诉处理 | ×           | ×         | ×     | ✓      | 按需   | ✓†       | ✓      | 按配置     | ×       |
| 结果确认 | ×           | ×         | ×     | ×      | ×      | ×        | ×      | 按配置     | ✓       |
| 归档     | ×           | ×         | ×     | ×      | ×      | ×        | ×      | ×          | ×       |

† 申诉处理期的 resubmit **仅限 S1 后新立的不利终局**（ResourcePolicy 谓词放行，§15 裁决 §32.31）；
普通终态条目的申诉在申诉期截止。**proxy = 原子"创建+提交"**，自身即窗口（预填报 ×——预填报连
submit 都关，代录没有落点）；
**申诉行的 ✓(scoped)** = create/submit 开放但 item_scope 锁定为内建"成绩异议"题（§15），
普通题不受影响；resubmit 全域（锚公示行，跨题）。

行政认定（record）在审核整理与申诉阶段仍开放：违规名单与处分决定往往在填报截止乃至 S1 之后
才由职能部门送到（S1 后新录条目进 S2 前经 preflight 显式确认，§17）。**公示创建期全 ×**
（第二轮审计 §十）：进入它意味着审核账已结清；发现问题应显式插入新的审核整理阶段，
而不是一边"公示创建中"一边继续改。申诉期的"申诉窗"= 开放 resubmit（仅限终态条目）+
审核链继续 + 关闭非链尾驳回，就是这三个开关的组合（§15）。

## 12. 题型：驱动 + 实例

core 拥有 ExtensionPoint `assessment.item-type`（prepare 相编目录，一比一镜像 auth 的 `Login.driver`：协议族=驱动插件、实例=数据行、同 id 双注册硬失败）。**禁止** plugin-blood-donation / plugin-veteran 这类"一条政策一个插件"。

驱动概念接口（TS 伪代码，**实际 Effect/Schema API 以仓库同版本 `repos/` 源码为准，禁止照抄**）：

```ts
interface AssessmentItemTypeDriver {
  id: string // 'evidence' | 'appraisal.teacher' | 'grades.derived' …
  configSchema: Schema // 实例配置校验
  buildEntrySchema(config, batchCtx): Schema // 由配置生成条目 payload 校验（date 自动 ∈ materialRange）
  buildSourceKey?(config, payload): SourceClaim | null
  interaction: 'entry' | 'task' | 'derived' // 学生填报 / 任务型(教师评价) / 派生型(成绩库,无条目)
  scoring: { calculator: CalculatorRef; aggregator: AggregatorRef }
  client?: { entryForm?: ClientComponentRef; entryView?: ClientComponentRef } // 缺省用 evidence 通用渲染
}
```

**AssessmentItem（实例）**：`batch_id, item_type, title, current_revision_id, score_group_id, max_entries, sort_order, status(active|voided)`。**题目配置有真正的版本实体**（第二轮审计 P0）：`assessment_item_revisions`（不可变）——`item_id, revision_no, form_config, scoring_config, review_policy, display_config, created_by/at, reason?`。每次配置保存 = 追加一个 ItemRevision；**EntryRevision 记 `item_revision_id`**，payload **永远按自身引用的 ItemRevision 的 form_config 解码**——渲染、导出、打印、审核详情一律如此（裁决 §32.33）；**ScoreRun 的 input_manifest 精确引用各题所用的 scoring ItemRevision**。**保存新配置的验证不变量**：用新 scoring 映射**实测 {in_review, approved} 状态条目的 current revision**——消费不了则拒绝保存并引导"作废 + 替换"；draft 与 rejected 不进验证集（它们经新表单重入：编辑器对 draft 一律加载最新 schema，兼容字段迁移、失效字段标记，下次保存的 revision 记新 item_revision_id）。不建通用 schema 兼容引擎，实测现存 payload 即可。批次级配置事件日志与它不重复：事件是"谁何时为何改了什么"，ItemRevision 是"可被引用的数据版本"。**ScoreGroup**：`batch_id, parent_group_id?, name, cap?, floor?, sort_order`，树形嵌套。**floor 默认 null（不托底）**，只在真正需要的组显式设置——默认树的品德/学业/文体三个大项显式 floor=0（seed 写死）；若所有中间组都默认 0，纯扣分子组的负值在到达大项前就被吃掉，扣分凭空蒸发（第三轮审计 §7，改判早先"默认 0"）。默认树 = 品德(15) / 学业(75) / 文体(10)，文体下 基础(3)/干部(3)/活动(4)；教官与国旗班两题挂 cap=3 子组（ADR-5 示范）。

**题目生命周期**（裁决 §32.8）：批次 draft 期**只删不作废**（零仪式——没人见过它）；激活后**只作废不删**，作废必填理由（记操作人/时间）。作废语义：填报中心灰卡"本题已作废"（**零条目的作废题直接隐藏**——没人交互过的题灰卡是纯噪音），ResourcePolicy 拒绝新建；在途 ReviewInstance 以终态事件 `cancelled_item_voided` 结束（state 离开 active，拉模型下收件箱自然清空——零遍历零通知），**其条目落 `voided`（reason=item_voided）**——与 admin void 共用终态、区分 reason；已终态条目保留原状态 + 横幅"该题目已作废"；计分跳过 voided 题但 breakdown 保留一行"本题已作废，不计分"（学生 S1 拿过这题的分、S2 没了，必须看得懂为什么）。**作废事务内释放 source_claims**（该题条目占用的行删除，事件表留审计）——否则"配错作废重建"的新题会被旧占用把学生重报全部拦死；恢复作废反向重占，冲突即恢复失败并提示先处理新题的占用；恢复不复活已终结的审核实例，学生在阶段允许时重新提交。管理端决策指引：**能改则改，改不了才作废重建**——只是分值/参数错 → 原地编辑（config_revision 递增让旧 run 自动过期，零折腾）；字段结构错、题本身立错 → 作废 + "作废并替换"便捷动作（克隆配置为新题、同组、新 id），**不做条目迁移**——payload schema 都变了，迁移只会制造脏数据，学生在补充期重交。

**多条目是统一形态**：一切题型天然多条目，`max_entries=1` 只是配置。允许超出组上限继续填报（撤销缓冲 + "不确定哪张证书能过全交上去"）；封顶只作用于计分层，UI 明示"已通过 5.5 → 按上限 4 计入"。

**evidence 驱动字段 DSL（v1 只做真实需要的，不做低代码表单平台）**：`text(pattern?)、number(min/max)、date(∈materialRange, 可再缩窄)、enum、enum_with_other、event_pick、attachment(required/maxCount/accept)、boolean`。其中 `event_pick` 专治献血类：管理员维护 `[{date, location, label}]` 整体选项（"2026-03-31 · XX爱心献血屋"），用户整体单选，杜绝"3.31 + B献血车"这种隐式非法组合；可配 allowOther。

**首发三实例**（seed/fixtures）：① 退役复学（hello world）：attachment ×1，fixed(3)，max_entries=1，M2 用单 stage 链、M3 换四段默认链；② 献血（M3 验收件）：event_pick + 编码 text(pattern) + attachment，fixed(1)，uniqueness=tenant，多条不限；③ 教官 / 国旗班（M4 验收件）：两个独立题各 fixed(2)，同 cap=3 组。

## 13. Entry · Revision · SourceClaim

**entries（轻量业务身份）**：`batch_id, item_id, participant_id, current_revision_id, current_review_instance_id?(指向最新轮), status(draft|in_review|approved|rejected|voided), source(self|proxy|record|import|system), created/updated`。工作流投影**不塞回 entries**，归 ReviewInstance（§14）。状态机（裁决 §32.14/§32.16）：

```text
draft ──submit──▶ in_review ──approve@normalTerminal──▶ approved
  ▲                   │ └─escalate─▶ (escalated mode, 下一 stage)
  └──withdraw─────────┘ └─reject──▶ rejected ──编辑新 revision──▶ draft ──submit──▶ 新一轮
任意 ──admin void(必填理由)──▶ voided        blocked 由 ReviewInstance 承载（可恢复）
record/import 来源 ──创建即──▶ approved（trusted，不建审核实例）
```

- **withdraw = 取消当前审核实例**（事件 `CANCELLED_BY_SUBMITTER`）→ entry 回 draft；**没有独立的 withdrawn 状态**。下次 submit 开全新一轮实例，绝不复用——每次正式提审都有独立审核历史。
- **从未提交过的空草稿允许硬删**：无业务历史，没必要永存。
- source 语义：`self` 学生自填；`proxy` **代录**（他人替学生提交其本可自提的材料，subject=学生、actor=录入人，走正常审核链）；`record` **行政认定**（手工）；`import` 行政认定（批量，v1 无入口）；`system` 派生。**source 与 actor 全部服务端推导，客户端永远不提交 source**（安全不变量，裁决 §32.34）——由路由、持有权限与题目 entrySource 共同决定。

**entry_revisions（不可变）**：`entry_id, revision_no(唯一对), payload(jsonb), actor_id, subject_id, source, note?, created_at`。学生自改、代录提交、驳回重提、行政录入——**一律追加，禁止 UPDATE 内容**。审核决定、公示行、复审轮全部锚定具体 `revision_id`，杜绝"公示按旧材料算、点开看到新材料"。附件走**关系表** `entry_revision_attachments(revision_id, attachment_id, position)`——不用 `uuid[]`（要真实 FK 与顺序）。

**谁能创建条目，由题目说了算；该不该审，由这条事实的性质说了算——不是何时录**（裁决 §32.16，取代早先"按时间分流"的表述）。题目配置 `entryChannels`（可同时打开两扇门；原单选 `entrySource` 已由裁决 §32.79 取代，下文 `student` 即 `participant` 通道）：

- `student`：学生本人创建、编辑、提交、撤回自己的条目。**修改永远只有本人**——审核人发现填错走"驳回 + 修改建议"（下段）。**代录（source='proxy'）是一个原子动作 = 创建代理 Revision 并立即提交**（裁决 §32.20）：持 `assessment.entry.proxy` 的人（受 org-scope 管辖）替学生提交其本可自己提交的东西（漏报的教官证书），subject=学生、actor=录入人，学生端明示，**照常走完整审核链**。不存在"代理草稿"中间态——"班长提前造的 draft 归谁"在结构上不存在；原子动作完成后条目与学生自提完全同构（撤回/修订/重提都是学生自己的事，proxy actor 无任何后续特权）。proxy 自身作为受控码就是它的窗口（矩阵：预填报 ×、正式填报 ✓）；模板校验 lint："proxy ✓ 而 submit × 的 profile 语义存疑"。
- `administrative`：**只有持 `assessment.entry.record` 的人**能创建，学生完全无入口。两个 source 的分界是**行政事实经什么入口形成，不是它一次作用于几个人**（裁决 §32.78）：`source='record'` 是工作人员在产品内直接作出的认定，既可针对单个参评人，也可把同一份认定内容一次性物化给多个参评人；`source='import'` 是由外部文件批量导入的行政事实，文件及其行关系本身就是来源凭据，因而逐行的人员、材料与认定值可以各不相同。二者都是 trusted administrative fact，**不因目标人数不同而改变 source**。承载组织以自身权威断言的事实：处分决定、职能部门定级名单、正式扣分、立功通报、低频特殊加分（三等功、合理化建议采纳、见义勇为定级）。**trusted：不建 ReviewInstance，创建即 confirmed fact**——让下级审核链去审上级的正式认定是层级倒置，录入方即裁定方。约束四条：`entry.record` 权限（org-scope、管理层级）；**依据必填**（文号/名单引用，可附文件），学生端显示"来源：学院录入 · 依据 XX 号文件"；SCHEDULED 冻结期照禁；救济 = 学生申诉轮或 staff 复查轮（终点=辅导员，恰合政策"更正需辅导员复核批准"）。由此"提审关闭后待审数单调递减"**无条件成立**：record 任何时段都不产生审核实例，proxy 与 submit 同受门控、收尾期本就关闭。

**驳回附修改建议**：审核人驳回时可以在学生已填的内容上直接改出一份**建议稿**（模态框内编辑，也可在学生上传的图片上圈画），连同必填的文字审核意见一起下发。建议**只是给学生看的参考**：学生端只读展示，**不提供一键套用、不提供复制**（裁决 §32.2——一键套用会让"谁填的"这个事实变得可疑，是合规风险）。学生自己改完重新提交，产生新 revision；建议文本随驳回决定事件留痕，**圈画图等附件挂 `review_event_attachments`**（§15——此前它没有 FK 落点）。

**绝不实现"以张三身份操作"**，也绝不替学生**修改**已填内容：`source='proxy'` 是 student 题目上的**原子代录**（见上），`record/import` 才是 administrative 路径；actor 与 subject 永远分别记录。

**source_claims（防重复）**：`tenant_id, namespace, scope_key, normalized_key, entry_id`，唯一 `(tenant_id, namespace, scope_key, normalized_key)`。namespace 如 `evidence:blood-donation`；scope_key 表达唯一域（题型配置 `none|batch|tenant`：batch 域填 batch uuid，tenant 域填常量 'tenant'）；normalized_key = trim+upper+去分隔符，**claim 行记 `normalizer: id@version`**——tenant 终身唯一域跨年生效，改变等价语义 = 显式迁移重算全 namespace 的 normalized_key（带冲突报告），禁止静默换算法绕过终身唯一（第三轮审计 P1）。提交时软提示（"该编号已有另一条待审申报"）；**审核通过的事务内占用**，冲突则通过失败。kernel 不硬编码"献血编码全国唯一"之类业务假设。

**claim 生命周期不变量**（第二轮审计 §十三）：entry approved → 占用；已通过的 entry 其后被 void/撤销（复查轮 reject）→ 释放；item 作废 → 释放其名下有效 claim；participant 被显式移出且其条目被管理员选择 void → 释放；**批次归档 → 不释放**——tenant 终身唯一域（献血）依赖它跨批次生效。claim 不是缓存，是"系统已正式认定使用过这个唯一事实"的 **durable ledger**。

## 14. Review 引擎：受限审核链，不是 BPMN

**一个 Item 只配置一条完整链 + normalTerminal**（普通流程天然是疑点链的前缀，不存在 normalFlow/doubtFlow 两张图）：

```jsonc
// item.review_policy
{
  "stages": [
    {
      "selector": {
        "kind": "roleAt",
        "nodeTypeId": "<uuid: class>",
        "roleIds": ["<uuid: 班长>", "<uuid: 学委>"],
      },
      "quorum": { "type": "any" },
    },
    {
      "selector": { "kind": "roleAt", "nodeTypeId": "<uuid: major>", "roleIds": ["<uuid>"] },
      "quorum": { "type": "any" },
    },
    {
      "selector": { "kind": "roleAt", "nodeTypeId": "<uuid: grade>", "roleIds": ["<uuid>"] },
      "quorum": { "type": "any" },
    },
    {
      "selector": { "kind": "nearestRole", "roleId": "<uuid: 辅导员>" }, // 仅真正有继承语义的角色
      "quorum": { "type": "any" },
    },
  ],
  "normalTerminal": 0, // 献血：班长批准即完成；科研类可设 2（到年级负责人）
}
```

- **RoleAt**：从冻结 anchor_lineage 向上找**最近的指定 nodeTypeId 节点**，只在该节点解析 roleIds 持有者（**锚点精确匹配**，裁决 §32.23——学院节点上误授的"班长"不会被找到，subtree coverage 不参与成员资格）。**NearestRole** 沿链找最近持有者，仅用于辅导员类角色。Quorum 三型 `any | all | atLeast(n)` 覆盖或签/会签/N-of-M；**禁止**任意 DAG / 条件表达式 / ScriptTask。
- **ReviewInstance（独立投影实体，不塞回 entries；同时是"轮"的载体，§15）**：`entry_id, revision_id(受审版本), round_no(同 entry 内递增), origin('initial'|'appeal'|'reopen'), initiator('participant'|'staff'), publication_id?(appeal 轮通常非空;S1 后新立事实的复议轮可空,§15), anchor_line_id?, reason?, re_entry_stage_index?, effective_chain(jsonb 快照: 各 stage 的 selector+解析节点+quorum+被跳过stage及原因+normalTerminal 映射), mode(normal|escalated), current_stage_index, state(active|blocked|completed), outcome?, current_role_ids(uuid[]), current_node_id(uuid), current_node_path(ltree)`。角色与节点一律 **uuid** 引用（裁决 §32.3 贯彻到实例列，路径列仅服务子树查询）。有效链在提交时按 ADR-4 计算并快照（含解释链路，写入首个事件）；普通节点**不保存具体 reviewer id**。**每次正式提审 = 一行新实例**，绝不复用旧实例。
- **收件箱 = 拉模型，成员资格 = 锚点精确匹配**（裁决 §32.23）：按 `(state='active', current_node_id, current_role_ids)` 与我的 RBAC 授予做**等值 join**——stage 成员 = 在该 (roleId, nodeId) 上**锚点恰为该节点**的授予；subtree coverage 只服务权限检查（canAt/管辖），**不参与 stage 成员资格**，否则学院上 subtree 授予的"班长"会从收件箱后门绕过"RoleAt 找不到误授"的承诺——两条路径必须一个口径。path 列（GiST）退居其他查询。keyset 分页。换届即时生效；`reassign` **v1 删除**——拉模型下它语义悬空，空缺的正道是补授角色 + 巡检双向自愈（§32.19，override 设计留档带触发条件）。**不转投递模型**（裁决 §32.9）：投递不解决空缺（分配那一刻同样可能无人可派），却新增换届迁移、逐 assignee 自审回避、"任务昨天属于 B 今天属于 C"的审计怪相；拉查询是索引 join，一所学校几万活跃实例毫无压力；通知定向在发送时刻现场解析接收人即可，不需要落库。
- **到站检查**（ADR 0007 强化）：条目**每次进入一个 stage**——提交、通过流转、上提——都当场解析该 stage 的审核人集合，为空立即 `state=blocked, reason=ASSIGNEE_NOT_FOUND` 并进管理告警。不只在提交时查。**自审冲突集 = {subject_id, 受审 revision.actor_id}**（第三轮审计 P1）——班长代录后不得自己审核自己录入的材料；quorum panel 剔除同规则。
- **监护巡检是唯一被信任的正确性机制，不做写路径钩子**（裁决 §32.9）：改变解析结果的来源太多（授予/撤销角色、组织树重构、锚点变更、review_policy 编辑、用户类型变化），钩子挂不全就是隐性卡死，挂全了等于把巡检碎片化撒进十个写路径；且依赖方向不允许——rbac 不该知道 assessment 的存在。巡检挂在调度 fiber 的五分钟档：把 active 实例按 `(roleId, nodeId)` 去重（成员资格已是锚点精确匹配，一个批次最多几十上百组），逐组重解析（quorum stage 按 §32.28 的可达性公式，不是简单"有没有人"）——原本有人现在空 → blocked + 告警；原本 blocked 现在有人 → **自动转回 active** + 事件。**双向自愈**：补任命一个班长，卡住的条目自己活过来，零迁移。幂等可重入；与人工操作的并发用条件更新守卫（`UPDATE … WHERE state='blocked'`），三方竞态无害。
- **告警是派生视图，不是实体**：告警面板 = `state='blocked'` 实例按 (batch, role, node, reason) 分组的投影，实例恢复即消失，不存在"删除告警"这个动作。即时性走读路径的显式动作：面板每张卡带"立即复查"按钮（对该组的 scoped 巡检）——管理员补完任命点一下秒级恢复，不点五分钟内也自愈。
- **滞留水位**（同一次巡检顺手做）：实例同 stage 停留超 N 天 → 不 block，进 batch-admin 审核异常面板（"软件2401 班长处 12 条滞留 5 天"）——运营上更常见的卡死不是没人，是有人不干活。preflight 的 BLOCKED 计数继续作公示前兜底。学生侧对这一切保持中性文案"等待审核中"——组织配置问题是管理员的事。
- **计票节点：快照 panel ∩ 当前精确持有者**（裁决 §32.28——统一的实时拉取会让新任者看到旧 panel、被撤者名存实亡，快照分母失效）：进入时快照 panel（review_stage_panels），投票入 review_votes（append-only）；**可行动集合 = panel ∩ 当前仍在该 (roleId, nodeId) 精确锚点持有角色者**；新任 holder **绝不自动进入**旧 panel；已投票即使其后撤角色**永久有效**。可达性 = 已有有效票数 + panel 内仍具资格的未投票者（够不到 quorum → BLOCKED 告警）。收件箱 SQL 相应分叉：single/any 走等值匹配，quorum stage 额外 join panel 过滤成员。**不可达的恢复路径，零新机制**：① 原成员恢复任职 → 交集回涨 → 巡检双向自愈自动解 BLOCKED（巡检对 quorum stage 的重解析即按此可达性公式）；② 仍具资格的任一成员 escalate 短路上行；③ 都不行走管理员终态裁决（void）。**panel 重组（重新快照成员）不做**——旧票是否计入新分母的语义等真实发生再设计，触发条件记 §27。**任一成员 escalate 即短路当前 stage**（保留已产生的意见），不许"2 人已同意、第 3 人有疑问"卡死会签。
- **动作与文案解耦**：底层 outcome 枚举 `APPROVE | REJECT | ESCALATE | RECOMMEND_APPROVE | RECOMMEND_REJECT | COMMENT`。普通模式 stage：approve/reject/escalate；escalated 模式中间 stage：comment/recommend_*/escalate，**仅 terminal 可 approve/reject**。（**修订 2026-09-25，§32.87**：审核员在任何环节都只答通过 / 不通过（+ 认定）/ 提复核；复核链中间环节的通过与不通过是意见（`opinion-approved` / `opinion-rejected`），随轮上提，下一环节以认定建议预填、仍须自行判断；只有路线的最后一个有效环节产生权威认定与条目状态。普通链语义不变。）前端文案（通过/驳回/不确定，向上提审）走 i18n message。**驳回票数已冻结（裁决 §32.15）：quorum 只管 APPROVE，普通模式下任一有效审核人 REJECT 即整体驳回**——驳回是低成本可恢复动作（修订重提开新轮、S1 后还有申诉窗），通过才是授益动作（计分、占用 claim），不对称门槛正当；现行政策也没有任何条款真正要求投票驳回。补三条使其完备：① 驳回即刻终结该 stage，已投的 approve 票作为事件保留（不伪造未投者立场），其余人收件箱随实例离开 active 自然清空；② escalate 与 reject 竞态无需仲裁——先落库者生效，事务序即答案；③ escalated 模式下终点若配了 panel，approve 照 quorum、reject 仍一票，同一条规则无特例。rejectionQuorum 留档为升级路径，触发条件："某学院细则明文要求驳回须多数决"——届时连同弃权与双阈值死锁规则一起设计。
- **审核决定不带分值**（裁决 §32.4）。全链任何人（含终点）只有 approve / reject（+建议）/ escalate 三个动作，decision 事件里没有分数字段。需要人定值的条款（见义勇为 1–6、三等功额外加分、建议采纳 1–2）一律是 **administrative 题目**：值由录入者写进条目 payload，按配置的 `[min,max]` 在**创建时**校验，越界当场拒绝。于是"审核只裁真伪、定价永远来自配置或录入事实"成为不变量，收件箱里也不再有数值输入框。
- **事件 + 投影，不做 Event Sourcing**：一个事务内 `validate guard → append review_events/votes → update ReviewInstance 投影`。事件服务审计/时间线/申诉回放；投影服务查询/索引/收件箱。**禁止** replay 重建当前态的架构（不承担 projection rebuild / event schema migration 成本）。

## 15. 申诉与复查：审核的后续"轮"，不是第二套系统

**概念仍分，存储统一**（裁决 §32.14，ADR 0005 修订段）。escalation 是审核员在一轮**内部**的
向上流转；申诉/复查是对**已定结果**发起的**新一轮**。独立的 AppealCase 被三个 phase 开关的
组合取代——申诉期 = 开放对终态条目的重新提审（resubmit，仅限被驳回与已通过的条目）+ 审核链
继续 + 关闭非链尾驳回。原分离设计的四条动机全部保留：锚定不可变对象（轮携带 publication 引用）、
词汇分离（按 origin 换文案）、仅终点可驳（phase 开关）、审计可分（按 initiator/origin 统计）。

- **表**：没有 appeal_cases / appeal_events / appeal_stage_panels / appeal_attachments，
  也没有 AppealPolicy 与 appeal.\* 权限点。轮就是一行新的 `review_instances`
  （round_no 递增，列见 §14），事件/panel/votes 复用同三张表；**轮的证据挂
  `review_event_attachments(review_event_id, attachment_id, position)`**（裁决 §32.21 配套）
  ——它同时是审核人驳回圈画图的落点（§13）。
- **同一 Entry 同时最多一个未终结轮**（DB 不变量）：部分唯一
  `UNIQUE(entry_id) WHERE state IN ('active','blocked')` + `UNIQUE(entry_id, round_no)`；
  开轮事务锁 entry 分配 round_no——学生连点两次 resubmit、两个管理员同时 reopen、
  participant 申诉与 staff 复查竞态，全部被数据库拒绝而不是靠事务顺序碰运气。
- **复审轮进行中，entry 保持上一轮已生效的终态**（裁决 §32.21，取代早先"分数悬置"说法）：
  approved + 轮 active 仍是 approved，实时预览照原事实计算——轮是对既有终态的
  reconsideration，不是撤销；status/decision/claim 只在轮终局事务里原子变更
  （更正→approved+占 claim / 维持→不动 / 撤销→rejected+释放 claim）。
  S2 preflight：**任何 active/blocked 复审轮 = blocker**。
- **修订权三分**（第三轮审计 §6）：`rejected` 的 student 条目——resubmit 原子产生本人新
  Revision 再开轮（改材料是他的权利，更正也需要新材料）；`approved` 条目与一切
  administrative 条目——复审轮**默认审原 Revision**，新增证据全走事件附件，
  `current_revision_id` 在轮中**绝不前移**（否则 scorer 面对"未批准的新版本"语义含糊）；
  行政事实本身要改 = record 权限人行政纠错（void 旧条 + 建新条），学生永不写行政 Revision。
- **锚定**（吸收 BreakdownLine provenance，§16）：学生从 S1 该行的 BreakdownLine 发起 →
  系统由 line 的 provenance 解析出 entry/revision/decision → 在该 entry 上开
  `origin='appeal'` 的轮，`publication_id + anchor_line_id` 落库。申诉指向不可变快照，
  绝不指向实时条目。
- **链**：有前轮快照的（student 条目）复用原链，越过 normalTerminal 继续爬
  （`re_entry_stage_index` 记入口）；**首轮无链的通则**（第三轮审计 §4）——record/import
  条目从未建过审核实例，第一次 appeal/reopen 开轮时，按该 EntryRevision 引用的
  `item_revision.review_policy` + participant 冻结 `anchor_lineage` **现场解析并快照进本轮**。
  推论：**administrative 题目必须配置 review_policy**（正常录入永不走它，它是救济链），
  配置校验强制。（**修订 2026-09-25，§32.87**：申诉与复查都从复核链第一个有效环节走完整条链，中间环节只给意见，最后有效环节终局；下文「staff 轮直达 terminal」作废。）入口：participant 轮从 normalTerminal 之后第一个存活 stage 进入
  （normalTerminal 已是末位则直达 terminal），staff 轮直达 terminal。中间节点只能
  comment / recommend / escalate，仅终点可终局。
- **终局动作映射**（**修订 2026-09-25，§32.87**：以下词汇不再是审核员的按钮，而是系统比较轮前后事实派生的结果描述 upheld / corrected / revoked / overturned，按钮始终是通过 / 不通过；申诉可往任何方向，含调低与撤销原通过）：被驳回条目的申诉轮——终点 approve = **更正原决定**（entry 转 approved、
  占用 claim）、终点 reject = **维持原决定**；已通过条目的复查轮——终点 reject =
  **撤销原通过**（释放 claim）。前端文案按 origin 渲染"维持原决定 / 更正原决定 / 上提复核"。
- **origin 三值**（裁决 §32.32）：`initial`（首轮与驳回后修订重提的新轮）、`appeal`（participant
  异议，约束 initiator=participant）、`reopen`（staff 主动复查，约束 initiator=staff）——
  审核整理期的 reopen 不必再硬穿 appeal 词汇，前端文案按 origin 渲染。
- **申诉次数与重新认定**（2026-09-25，§32.87）：每个不可变结论只享有一次参评人申诉，申诉轮自己的结论不能再被参评人申诉，新 Revision 经审核形成的新结论重新获得一次（数据库部分唯一索引钉住：一个结论至多被一次得出结论的申诉争过，被系统终止的申诉不计次，reroute 不算第二次）；复查不消耗该次数，复查与重新认定形成的新结论参评人各可申诉一次。**重新认定**（`assessment.entry.redetermine`）不走任何流程：持有者直接给出通过 / 不通过（+ 认定），系统比较当前结论写 `recognition-corrected / approval-revoked / rejection-overturned`，无变化不写事实，在途申诉 / 复查轮以 `superseded-by-redetermination` 终结。
- **发起权**：`assessment.entry.resubmit`（participant，受 phase 门控 + ResourcePolicy）；
  `assessment.review.reopen`（staff，工作组主动复查——政策"经过复查，确有错漏，经辅导员
  复核批准，予以更正或增补"本就不要求学生先申诉；staff 轮默认**直达链条终点**，恰好对应
  "辅导员复核批准"）。参与者集合冻结后的例外处置（申诉期内学生被开除等）也走 staff 复查轮，
  逐案审计。（**修订 2026-09-25，§32.87**：复查是工作人员替参评人发起申诉，从复核链第一个有效
  环节走完整条链，不再直达终点；题目未配置复核链时不能复查，改用重新认定。）
- **S1 后新形成的不利终局，学生有一次复议权**（裁决 §32.31——本轮最隐蔽的救济缺口，含审计
  未扫到的孪生案）：两种事实在申诉窗关闭后才出生——S1 后新录的行政条目（处分迟到）、
  申诉处理期 staff 复查轮**撤销**了 S1 里的 approved（发现造假）。公示申诉窗约束的是
  **公示过的结果**，不能约束窗口关闭后才出生的事实。统一原则：**S1 冻结之后新形成的不利终局，
  在 final 输入冻结之前，赋予受影响 participant 一次锚定该事实的复议轮**（origin='appeal'，
  `publication_id/anchor_line_id = NULL`，锚定 revision_id + 触发事件 id；**每个触发事实限
  一轮**）。实现零新权限：resubmit 在申诉与申诉处理两阶段开放，ResourcePolicy 收窄——普通
  终态条目仅在申诉窗内且有 S1 锚时放行；S1 后新立不利终局（`source='record' ∧ created_at >
  S1 冻结时刻`，或存在 S1 冻结后的撤销决定事件）额外放行。学生端入口 = 条目卡与成绩页行上的
  "对此认定提出异议"；文案区分承诺："对公示结果的申诉已截止；本条为公示后新增认定，可在最终
  公示前提出异议"。S2 preflight 的"任何 active 轮 = blocker"天然保证 final 前清账。
- **无条目的争议**（派生题分数、cap/floor 调整行、总分性异议——这些行没有 entry 可锚）：
  数据错误走事实域纠错（grades 修数 → 重算）；程序性异议走**内建"成绩异议"题**
  （第三轮审计 P1 的正式建模）：evidence 驱动实例、calculator `none@1`（贡献恒零）、
  terminal-only 救济链、payload 含 line 引用 + 理由 + 附件。它在申诉期可创建的机关：
  **phase_item_scopes 只约束创建族，申诉期默认模板 = create/submit ✓ 且
  item_scope = {成绩异议题}**；无 entry provenance 的行在 UI 上"对此行异议"直接路由到
  该题预填。
- **裁决进 S2**：轮的终局决定是替换/终版 ScoreRun 的输入；S1 永不修改，事后可完整解释
  "S1 82.3 → 献血复核 +1 → S2 83.3"。**管理员不补录学生 revision**（与 §32.1 一致，
  第二轮审计 §八）——更正只产生新的 decision；若产生了新的行政事实，建 administrative 条目。

## 16. Scoring：事实与规则分离

**数据库存事实，计分器存规则。** 不为"人人默认 8 分"预创建几千行记录——`calc(无评价事实) → 8` 是规则。`calcParticipant(participant, 规则配置@revision, 已确认事实, 外部事实版本) → Breakdown` 是**纯函数、全系统唯一实现**，服务实时预览、试算、正式 ScoreRun 三处；确定性、可回放。

- **数值精度（M4 冻结，裁决 §32.17）**："同输入同结果"在 JS float 上是空话（0.1+0.2≠0.3），权威计分路径**禁止 JS 浮点**。内部一律 **1e-4 定点整数**（0.8 存 8000；DB `numeric`，程序内整数/bigint）；舍入函数 **HALF_AWAY_FROM_ZERO**（正数即日常四舍五入；负数远离零：-0.125 → -0.13——扣分场景必须写明这半句），弃 HALF_EVEN 的理由：可解释性是立身之本（83.245 用手机计算器验算得 83.25，银行家舍入在校园语境是申诉制造机），且与旧 Excel 的 ROUND 连续；偏差对所有人同规则，不扭曲排名。**量化点在行级**：每个条目/调整行的最终贡献量化到百分位（2dp），之后组内求和、cap、floor、大项、总分全部是 2dp 精确算术，总分 = 各大项精确和，不再独立舍入——学生从任何层级手加明细，永远严丝合缝。属性测试不变量："breakdown 逐行相加恒等于各级小计与总分"。sandbox 的 custom 输出 1e-4 缩放整数或 decimal 字符串，宿主统一量化。**排名与 tie-break 一律用展示精度（2dp）的分数**——否则页面同分的两人排名不同没法解释，且全精度下"品德→学业→文体"tie-break 链形同虚设。
- **BreakdownLine 是正式证据链**（第二轮审计 P0）：`lineId(确定性), label(冻结的展示名), itemId, valueBeforeAdjustment, adjustment, valueAfterAdjustment, provenance{entryId?, entryRevisionId?, reviewDecisionEventId?, externalFactRef?, calculatorRef}`。**lineId 确定性生成，禁 uuidv7**（否则"同冻结输入逐字节一致"自毁）：`entry:{entryId}` / `item:{itemId}` / `grp:{groupId}:{cap|floor}` / `derived:{itemId}:{key}` / `custom:{itemId}:{idx}`。**label（题名/组路径名）随行冻结**——S1 展示永不回查 live 题名，管理员后来改题名不漂移历史。PublicationRow 把 provenance 一起冻结；调整行（cap 截断、floor 托底）同样有 lineId。**排除性锚定行**（裁决 §32.30——§4 的核心场景"对被驳回材料的行发起申诉"要求 rejected 条目在 S1 里**有行可锚**，而 scorer 只吃"已确认事实"会让它们凭空缺席）：快照冻结时处于 {rejected, voided} 且**曾正式提交过**的条目，每条生成一行 `value=0.00, kind='excluded-evidence'` 的 BreakdownLine，provenance = 受审 revision + 终局决定事件——这些行**完全不进入任何聚合器的输入**（sum/max/min/countTier 一律不吃，min 的扣分题不被 0 污染），行求和不变量以 +0.00 天然保持；实时预览同样渲染（学生公示前就能看到被驳回条目的位置与申诉入口）。两个边界：从未提交过的 draft 无行；`cancelled_item_voided` 的条目不生成行——题级"已作废不计分"行是锚，对作废本身的异议走成绩异议题或复查轮。申诉锚定 `(publication_id, participant_id, line_id)`，系统从冻结 line 反解当时的 revision 与 decision（§15）。
- **算法实现也要版本化**（第二轮审计 §二十一）：内置计算器/聚合器注册表按 **`id@version`** 键（`fixed@1`、`count-tier@1`……），破坏评分语义的修改铸 `@2`、保留 `@1`（纯函数体积小养得起）；ScoreRun 记 `scoringEngineVersion` 与装配指纹。对题型驱动只承诺**记录到可解释**，不承诺永久可执行旧驱动代码——历史纠错的正道是 retract + 重发，不是养代码博物馆。

- **内置计算器（M4）**：`fixed`（通过即 +3）、`lookup`（1–2 个枚举字段查配置矩阵：科研表）、`range`（值由 administrative 条目的 payload 携带，创建时按 [min,max] 校验；**不是审核人在审核时填**，见 §14）、`decrement`（名次递减：base − step×(名次−1)，集体减半；随竞赛实例落地）。计算器与聚合器经 core 的 registry ExtensionPoint **`assessment.calculator`** 解析（prepare 相编目录，core 自身贡献内置项）——为 M9 的 custom 计分器留出即插即用的缝，同时保证内置集合永久冻结在最小规模：一切校本逻辑走 custom，不往内核加计算器。（实现情况，2026-12-23：`fixed@1`，以及 `lookup@1` 即分值表，见 §32.115 ①；`range` 由公式取代，见 §32.77 一；`decrement` 未实现，用分值表或公式表达。）
- **custom 计分器/聚合器（M9）**（公式的现行做法见 §32.118，以下为最初的执行契约，其中 QuickJS 与 TypeScript 的部分已被取代）：管理员或 AI 生成的**纯函数**，由 `@qualy/plugin-sandbox` 提供的服务在 QuickJS-WASM 内执行（**交付主体是 sandbox 不是 formula**，增补 01 §8.1）。执行契约（缺一不可）：① 输入为单一 JSON（实例配置 + 该生该题的已确认 entries + 声明的外部事实快照 + run 冻结时间戳字段），输出为 JSON `{score, lines?: [{label, value}]}`（lines 并入 Breakdown，保住可解释性）；② 确定性——**`Date` 整体不可用**（不是只禁 `Date.now`：无参构造非确定，而"带参构造纯不纯"的甄别不值得做；材料日期以 epoch ms / ISO 字符串作为普通数据字段进 input）、无 `Math.random`、无网络/IO/异步/import，宿主零对象暴露；③ 中断句柄 + 内存上限 + 输出尺寸上限；④ TS 源码与编译后 JS 双存，**JS 工件的 sha256 进 ScoreRun input_manifest**——§16 不变量①对 custom 同样成立；⑤ **边界 = 单题内部**：不得跨题读数据、不得在函数内做组合封顶（ADR-5，组合永远归 ScoreGroup）；⑥ 失败语义：超时/越权/异常 → 整个 run FAILED 并定位到 (item, participant, input)，确定性保证可复现，**禁止静默给零分**。契约中 ②③ 的实施主体是 sandbox，①⑤⑥ 是 formula。
- **v1 聚合器**：`sum@1`、`max@1`、`min@1`、`countTier@1`（1 项 0.5 / 2 项 0.8 / 3 项 1）。**`min` 不是过度设计**（第三轮审计 §7 抓出的真 bug）："同一事项重复扣分只扣最高"在负数域是 `min(-1,-2)=-2`——用 `max` 恰好选出扣得最少的那条，§32.6 的映射据此改写。计算器另有 `none@1`（贡献恒零，内建"成绩异议"题用，§15）。
- **组树自底向上**：entry → item 聚合 → 子组 floor/cap → 父组 floor/cap → 总分（每级 `min(max(raw, floor), cap)`）。Breakdown 逐行保留截断与托底过程（"教官/国旗班组合封顶 −1.00"、"扣分后 −0.6 → 品德最低 0 分调整 +0.6 → 最终 0"）——学生必须能看懂"分是怎么来的"，这是砍申诉量最有效的投资。
- **计分不变量（修正版，属性测试必须按此实现）**——因存在负分事实（扣分条目），"撤销任一条目总分单调不增"这类全局单调不变量**不成立，禁止使用**。正确集合：① 相同冻结输入 → 逐字节相同 Breakdown；② 任何 group 终值 ≤ cap（cap 幂等）；③ 移除一条**正分**已确认事实，在无特殊规则时其对应原始贡献不得增加；④ 移除一条**负分**事实，其对应原始贡献不得进一步降低；⑤ countTier 若要求单调，先校验 tier 配置本身单调。不要写超出业务模型保证范围的 property test。
- **ScoreRun**（批次级；单个学生实时看分**直接现算**，几十行数据，不建缓存/MQ）：`purpose(trial|publication), status(pending|computing|ready|failed|superseded), input_manifest(+hash), started/completed`。启动时**事务内冻结输入清单**（participant 集、各 entry 的 revision_id 与终态 decision 集、items config_revision、外部事实版本），随后异步计算；期间后台数据变化不污染本 run。产物 `score_results(run_id, participant_id, breakdown, category_scores, total)`。

## 17. Publication：与 Phase 完全正交

> 本章保留最初的设计。现行规则见 §32.117 与 §32.119：写明数据截止时间，保存当时的整个批次，不冻结批次，不分第一次和最终，不改变阶段；「公示不是阶段」「正式公示是不可变快照」两条不变。表、接口和状态以[批次历史与公示](architecture/publication.md)为准。

Phase 回答"现在允许干什么"，Publication 回答"正式对外公布了哪个结果版本"。**没有公示期这种阶段**。Publication + PublicationRow 本身就是 immutable snapshot envelope，v1 不另建 ResultSnapshot 聚合。

**publications**：`batch_id, kind(preliminary|final), score_run_id, status(draft|ready|scheduled|published|**retracted**|cancelled|superseded), publish_at?(对学生承诺的生效时刻), published_at?(调度实际执行时刻), appeal_deadline?(仅 preliminary), visibility(jsonb), ranking_policy(jsonb), created_by`。RETRACTED 见 ADR 0009：S1 后发现评分语义配置错误的唯一出口——撤回（内容永久保留并标记）→ 修正 → 重算 → 重新发布可申诉的 preliminary。

- **谓词分裂**（裁决 §32.29，取代早先单一 effectivePublished——publishFinal 会把 S1 置 SUPERSEDED、retract 置 RETRACTED，单谓词下 S2 一发布 S1 反而"没发布过了"）：`wasReleased = status ∈ {PUBLISHED, SUPERSEDED, RETRACTED} ∨ (SCHEDULED ∧ now ≥ publish_at)`——历史可读性、归档打印、"S1 已撤回仍可查"挂它；`isEffective = 未被 supersede/retract 的 PUBLISHED（含 due-SCHEDULED 待物化）`——申诉锚定、评分语义冻结（"存在 isEffective 的 preliminary"）、惰性物化触发挂它。**RETRACTED / SUPERSEDED 永远可读、永远不可再锚新申诉**。状态转移补全：PUBLISHED → SUPERSEDED（publishFinal）、PUBLISHED → RETRACTED（retract）；cancel 与 retract 的分界 = publish_at（语义已发布的只能 retract）。**存在 isEffective 的 final 后禁止 retractPreliminary**——届时唯一出口是 §27 留档的 correctedFinal。调度 fiber 只负责**物化追认**；读路径（GET S1、发起申诉轮）发现 due-SCHEDULED 先幂等 `ensurePublicationMaterialized()` 再继续——调度器宕机，学生 09:03 打开页面立即 catch-up，业务生效时间仍是 09:00。SCHEDULED 公示即以其 publish_at 武装所绑阶段边界，队头武装模型（§10）免费吃下。**publication_rows 自包含物化**（READY 时从 ScoreRun 复制，此后不可改）：`participant_id, breakdown, category_scores, total, ranking_partition_key, rank?, source_score_run_id`——正式公示页不再实时调计分引擎。

**工作流（不许混成一个按钮；二段式 preflight——排名并列只有算完才知道，第三轮审计 §8）**：

```text
① Input Preflight 全绿（待审/BLOCKED/任务/配置/roster 完整性）
→ ② 事务内冻结 ScoreRun 输入 → ③ COMPUTING → ④ ScoreRun READY
→ ⑤ Output Validation（participant 覆盖率、breakdown 完整性、排名候选、unresolved ties、
     **新鲜度**：重算当前权威输入 hash 与 input_manifest.hash 比对，不一致 = "run 已过期"blocker）
→ ⑥ 管理员写 ranking_tie_resolutions（锚 score_run_id）→ Output 全绿
→ ⑦ 一次性物化 PublicationRows + rank → ⑧ Publication READY → 管理员预览
→ ⑨ schedulePreliminary：事务开头 **CAS 复验新鲜度**，通过才原子 READY → SCHEDULED
     （即"公示预告"）+ 冻结标记 + 武装所绑阶段边界 —— 不 advance phase
→ ⑩ 生效时刻（到点追认或读路径惰性物化）：SCHEDULED → PUBLISHED
     + 申诉期 actual_entry_at := publish_at、processed_at := now，同一事务
（立即发布 = 当场执行 ⑨⑩ 的后半段）
```

API 仍是一个 `/preflight`，前端两个 section；rows 物化必须在全部 tie 裁决之后一次完成——
READY 后 rows 不可改与"裁决并列"因此不再互相矛盾。

- **Input Preflight 项与出路**：待审/在途复审轮 n（审完 / 管理员裁决 void）、escalated 在途 n、BLOCKED n（补任命）、未完成 EvaluationTask n（M7：补录 / 转派 / 作废+理由）、题目/组树配置完整（引用驱动已装配、calculator 参数合法、**custom 计分器版本已发布且测试通过**、**administrative 题目配有救济 review_policy**）、roster 完整性问题（缺 anchor / 重复 / 未裁决的显式纳入）。**Output Validation 项**（ScoreRun READY 后）：participant 覆盖率、breakdown 完整性（逐行相加恒等）、排名候选与 unresolved ties 裁决（**仅当本 Publication 的 policy 要求物化 rank 才是 blocker**——S1 默认 rank:× 时不做并列裁决、rows.rank 落 NULL，裁决 §32.34）、**新鲜度**（裁决 §32.27：用与冻结时同一套 manifest 收集器重算当前权威输入 hash，与 `input_manifest.hash` 比对——冻结到 SCHEDULED 之间 record/reopen/裁决/void 都合法发生，run 算完那一刻可能已过期，出路只有重跑；不建增量计数器——计数器要求每条写路径记得 bump，与"记得查冻结"同类遗漏隐患，重算 hash 从数据派生。**SCHEDULED 之前的漂移 = 正常业务，禁止预告；之后的外部漂移才归 §32.18 照发 + CRITICAL**。既有"config_revision 落后 → 试算过期"泛化为全 manifest 判定，试算过期徽标同源）；**final 公示另加**："S1 后新增行政条目 n 条"作为**显式确认项**（非 blocker——公示后才下达的处分未经申诉窗直接进 S2，学生异议走复查轮，不受申诉窗限制）。**实时组织树 diff 不在其中**（§9）。blocker>0 不能生成可发布快照；管理员不是点"忽略错误继续"，而是把每个业务对象推进到明确终态。正式公示中**不允许出现"张三 83.2（复核中）"**。
- **SCHEDULED 即冻结**（集合精确化，裁决 §32.12）：批次打 `input_frozen_by_publication_id` 标记；**拒绝**——审核决定、提交送审、对非草稿条目追加 revision、题目配置修改（含作废）、roster 变更、申诉裁决；**放行纯草稿编辑**（从未提交过的 draft 不构成任何可见分歧，冻结它只是折磨学生）。错误码 `PUBLICATION_SCHEDULED_FROZEN`，提示"存在已预告公示，请先取消预告"。取消预告需 `publication.manage` + 理由，时间线回落"待定"；取消 = SCHEDULED→CANCELLED→修正→重算→重新准备。**发布时刻断言分裂**（裁决 §32.18，取代早先"不一致即中止"）：_外部漂移_（live 数据与 manifest 不符 = 冻结守卫被绕过）→ **照发 + CRITICAL 告警** + 事后调查、必要时 retract——冻结的 rows 就是管理员预览确认并预告出去的官方结果，到点不发才是被消灭过的失败模式；_快照内部损坏_（rows 与自身 manifest 对不上，如行数缺员）→ **中止 + 告警**——那不是守约，是发布残次品，且应在 READY 期就查死。**已向学生承诺 9:00 公布，就不允许 9:00 因后台复检失败而不公布**——复检发生在 SCHEDULED 之前，发布本身是纯机械动作。
- **发布编排（领域代码显式写死，两段式——裁决 §32.22，取代早先单事务版）**：guard 检查当前处于**公示创建期**（§10：先结账、再 preflight、再预告）。**schedule 段**：READY→SCHEDULED + 武装所绑 publication 边界 + 表单落 appeal_deadline（预填 publish_at+偏移，写入申诉处理期 planned；"+3 个工作日"辅助计算器纯前端，落库普通 timestamptz，**v1 不建 BusinessCalendar**）——**不 advance phase**（管理员 8.31 预告 9.10 的公示，8.31 绝不能就进申诉期）。**effective 段**（调度追认或读路径惰性物化）：SCHEDULED→PUBLISHED + 申诉期 `actual_entry_at := publish_at`、`processed_at := now`，同一事务——publish_at 与 actual_entry_at 是同一事实的两面，谁也不是谁的副本。立即发布 = 当场执行 effective 段。`publishFinal()` 同构（+ supersede S1 状态，内容永远可查）。**retract 编排**（ADR 0009 补全）：retract → 当前申诉期落边界 → 进入/保持"申诉处理"性质阶段（resubmit ×、review/reopen ✓）→ 清完在途轮 → 需学生补交则插 scoped 补充期 → **向后插入**新的公示创建期 → 新 S1（旧轮未清则新 S1 的 preflight 天然拦截）。绝不回退原 ordinal。不建设"任意事件 → 任意阶段"通用规则引擎。
- **排名只存在于正式 Publication**：ranking_policy = `{partitionNodeType?(年级/学院…，分区键**从冻结的 anchor_lineage 按 nodeTypeId 找祖先，禁查 live org**——否则类型漂移防线白建；缺省=整批次), tieBreak: 总分→品德→学业→文体, 纳入范围}`；仍并列 → 标记 unresolved tie 交学院裁决——裁决是**实体**不是裸 UPDATE：`ranking_tie_resolutions(score_run_id, partition_key, tied_participant_ids, resolved_order, reason, actor_id, created_at)`（锚 score_run，publication 派生），rank 由它导出，可审计；**禁止用 user_id/created_at 静默破除并列**。批次范围 ≠ 排名范围。填报期无任何实时排名。
- **可见性三权分立**（已由 §32.119 ⑤⑥取代：他人的结果与名次由每次公示的设置决定）：view_self（恒可）、view_peers（租户配置）、ranking.view。默认：S1 `{own:✓, peers:按配置, rank:×}`；S2 `{own:✓, peers:按配置, rank:✓}`。

## 18. 归档

> 「final Publication 已 PUBLISHED」这一条件已由 §32.117 ③取代：归档以最后一次公示为准，没有公示时提醒，不阻拦。

Batch 终态。Gate：final Publication 已 PUBLISHED + **全部复审轮（reconsideration rounds）终态** + 无业务 blocker。之后禁止业务写入；学生仍可查看自己终版结果、允许的排名、**打印材料**——打印引用 final publication_rows 与对应 EntryRevision，不重算当前库。几年后重进批次，两次公示、当年材料版本、审核与复审过程完整可还原。final 发布后、归档前发现错误的纠错出口（correctedFinal supersedes）留触发条件于 §27。

## 19. Storage 插件

`@qualy/plugin-storage`（infra）。窄接口四个：`put / open(经 authorizer hook) / metadata / retire`。`attachments`：`tenant_id, owner_user_id, filename, mime, size, sha256, storage_key, status(**staged|bound|retired**), bound_at?`——上传即 staged，被 EntryRevision 引用时转 bound；孤儿清理（staged 且超过 N 天）留为后续廉价任务，字段现在就留（第二轮审计 §十八）。v1 仅本地文件系统 provider。**附件不可变**：改材料 = 传新附件 + 新 EntryRevision；附件只支持 retire 逻辑退役。**retire 的历史引用语义**（裁决 §32.34）：`retired = 禁止新增引用 + 普通入口隐藏`；已被不可变 Revision/Event/Publication 引用的**授权读取永久有效**，物理删除不属于 v1——否则 Archive 的"多年可回放"会被 storage 自己打破。授权：core 注册 authorizer——**bound 附件可读者 = entry 的 subject（学生看得到行政依据与代录材料）∪ 具审核/复查资格者 ∪ batch admin ∪ 归档打印读者；staged 附件仅上传者**（第三轮审计 P1——proxy 上传的 owner 是班长、record 依据的 owner 是辅导员，仅按 owner 授权会把学生锁在自己材料门外）。**内容安全基线**（不属于预防性建设，是 Web 基线）：下载一律 `Content-Disposition: attachment` + `X-Content-Type-Options: nosniff`，不信任上传方 MIME；SVG/HTML 等主动内容不在主站 origin inline；管理员 markdown（批次说明等）渲染前 sanitize 或禁 raw HTML。**不提前建设**预签名 URL / CDN / 缩略图 / S3 / 多副本。multipart 在 Effect v4 beta 的支持**必须实查 `repos/` 上游源码**。

**依赖如实声明**（第二轮审计 §十七）：core 拥有 `entry_revision_attachments` 且其 FK 指向 `attachments`——外键在哪，依赖就在哪。自 M2 起 `@qualy/plugin-assessment` 的 dependsOn **正式包含 storage**。

## 20. 插件边界

```text
packages/plugins/
├── assessment/ core | evidence | appraisal | formula     # 新分组
├── data/       grades | dormitory                        # 新分组
└── infra/      database | ui-registry | web | storage | sandbox | llm
```

**infra 成员资格**（增补 01 §10 成文，供未来机械判定）：一个包进 `plugins/infra/`
当且仅当同时满足**零业务语义、零自有业务数据、以装配与否作为部署级治理开关有独立意义**；
"存在跨领域消费路径"是加分项不是必要条件。据此 database/ui-registry/web/storage/
sandbox/llm ✓，formula ✗（有综测语义）、grades ✗（有自有业务数据）。**归置决策不适用
"复杂度由需求触发"元规则**——归置没有推迟收益，功能建设才有。

**何时新建 Plugin（满足其一）**：独立数据生命周期 / 可独立启停 / 是某 ExtensionPoint 的驱动。否则一律 assessment/core 内部 module（batch/ phase/ roster/ item/ entry/ review/ scoring/ publication/ archive/——复审轮归 review，没有独立 appeal 模块；index.ts 保持组合根 facade）。**不拆** eval-batch/flow/scoring/publication 四件套——共享实体、共享事务、生命周期同步、强外键耦合，拆开只制造 contract 仪式。批次的"耦合"是聚合的本质：publish 与 advancePhase 同事务、作废与终结审核释放 claim 同事务——这些事务边界就是插件边界不该穿过的地方（仓库先例：auth 的 users/user-types/sign-in/session/placement、rbac 的 roles/grants/diagnostics 都是单插件内部模块）。

**不抽通用工作流/时间线能力**：审核链引擎与 Phase 模型今天只有一个消费者，词汇（锚点、花名册、批次）全是综测的——现在抽成通用能力就是在造 §27 禁止的 BPMN。触发条件：第二个真实领域需要受限审核链时，先按 infra 四判据评估（届时它大概率仍不满足"零业务语义"）。Publication/打印/归档是纯综测语义，永不外抽。扩展缝已经够用：题型走 `assessment.item-type`，计分走 `assessment.calculator`，附件/沙箱/LLM 走 infra 服务。

**grades 集成方向（M6 届时定，两候选记录在此）**：assessment 不依赖 grades 插件不变；候选 A（倾向）——grades 暴露零依赖契约叶 `@qualy/grades-contract`（服务 key + `getStudentTermGrades` 类型），grades 插件提供服务，assessment core 的 derived 驱动经契约可选消费（配置引用了未装配能力 → 硬失败，复用既有规则），仿 auth 依赖 rbac-contract 而非 rbac 的先例；候选 B——grades 反向 dependsOn assessment 并贡献驱动。A 保住"grades 独立成立"，B 保住"core 零 grades 知识"，届时按谁的代价小定。

依赖：core → database / ui-registry / org / rbac / auth（M2 起 + storage；真实插件 id，"server" 不是插件）。**assessment 不依赖 grades/dormitory**——反向通过驱动/contract 消费；没有 grades 时纯材料型综测照常运行。题目实例引用了未装配能力（evidenceSource=dormitory 而插件未启用）→ 配置校验/装配期**硬失败**，由管理员显式改配置；**禁止静默降级为人工模式**。

| 插件                               | 职责                                                               | dependsOn                                            | 里程碑        |
| ---------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------- | ------------- |
| @qualy/plugin-assessment           | 综测 bounded context 全部核心 + item-type / calculator 扩展点      | database,ui-registry,org,rbac,auth（M2 起 +storage） | M1,M3–M5      |
| @qualy/plugin-storage              | 附件基础设施                                                       | database                                             | M2            |
| @qualy/plugin-assessment-evidence  | 通用举证题型驱动（献血/退役/教官/证书/竞赛/科研证明…全走实例配置） | assessment,storage                                   | M2–M4         |
| @qualy/plugin-grades               | 成绩事实域（即使没有综测也成立）                                   | database,ui-registry,org                             | M6            |
| @qualy/plugin-assessment-appraisal | 教师评价/学生互评（任务型 interaction，非 Entry Form）             | assessment                                           | M7            |
| @qualy/plugin-dormitory            | 寝室事实域（生命周期跨批次）                                       | database,ui-registry,org                             | M8            |
| @qualy/plugin-sandbox              | 确定性 JS 执行沙箱（**无表、无 API、无 UI、租户盲**）              | （无）                                               | M9a（可提前） |
| @qualy/plugin-llm                  | OpenAI 兼容端点接入（薄：一个 `Llm.chat`，无 provider 动物园）     | （无）                                               | M9b           |
| @qualy/plugin-assessment-formula   | custom 计分驱动 + AI 授权流水线（`assessment.calculator` 驱动）    | assessment,sandbox,llm                               | M9b           |

**dependsOn 写真实插件 id**：`database` = @qualy/plugin-database、`ui-registry` =
@qualy/plugin-ui-registry，依此类推；设计稿里的 "server" 不是插件——API 组经描述器
`Api.group` 上车，无需依赖项（裁决 §32.3）。

---

# 第三部分 · 施工规范

## 21. 表清单与 ownership（最终归属；按里程碑分批建，不一次建全）

- **assessment/core**：`assessment_batches`（daterange、timezone、current_phase_id、config_revision 计数）；`batch_scope_nodes`（scope 节点集合，**node_id 无外键**——删除出警告不阻塞，路径实时解析）；`batch_user_types`（batch 级用户类型集合，join 表）；`batch_phases`（(batch,ordinal) 唯一，actual_entry_at 不可回改）；`phase_events`（append-only，含 processed_at）；`phase_item_scopes` / `phase_participant_scopes`（补充期作用范围，空=不限）；`phase_templates`；`batch_participants`（(batch,user) 唯一、anchor_path ltree、**anchor_lineage jsonb**）；`batch_config_revisions`（append-only 配置事件日志）；`score_groups`（自引用，cap/floor）；`assessment_items`（轻量身份 + current_revision_id）；`assessment_item_revisions`（**不可变**，(item,revision_no) 唯一）；`entries`（轻量）；`entry_revisions`（不可变，(entry,revision_no) 唯一，**含 item_revision_id**）；`entry_revision_attachments`（关系表）；`source_claims`（(tenant,namespace,scope_key,normalized_key) 唯一，durable ledger）；`review_instances`（**含轮列** round_no/origin/initiator/publication_id/anchor_line_id；收件箱索引：(tenant,state,current_node_path) + GiST）；`review_stage_panels`；`review_votes`；`review_events`；`review_event_attachments`（轮证据与驳回圈画图）；`score_runs`（input_manifest 含各题 item_revision、engine 版本）；`score_results`；`publications`（含 retracted 态）；`publication_rows`（自包含物化，BreakdownLine 带 lineId+provenance，READY 后不可改）；`ranking_tie_resolutions`。**没有 appeal\_\* 表**（§15）。
- **storage**：`attachments`（status staged|bound|retired、bound_at）。grades / dormitory 的表在 M6/M8 设计时追加到本文档。
- 全表遵守仓库既有形态：uuidv7 主键库侧默认、timestamptz、复合租户外键 `(tenant_id, id)`、跨插件取表走 dependsOn + 实体闭包、迁移 `pnpm qualy generate`（destructive 走 drop-guard）。ltree/daterange 自定义类型仿 org 先例。

## 22. API 面

原则：第一段产品域 `assessment`；名词复数、无动作段（禁止 /doApprove /publishResult）；状态变化 `PUT …/status`；领域决定作为一等资源 `POST …/decisions`、`POST …/votes`；列表一律 keyset 分页；响应带 capabilities/manageable；**新增/改名与 `tools/tests/support/frozen-routes.ts` 同笔更新**。路由预案：

| 方法 路径                                                                                                                                 | 说明                                                                             |
| ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| GET/POST `/assessment/batches`；GET/PATCH `/assessment/batches/{id}`                                                                      | 批次                                                                             |
| GET/PUT `…/{id}/phases`；PUT `…/{id}/phase`                                                                                               | 阶段计划编辑；推进（manual/force 带 reason）                                     |
| GET `…/{id}/timeline`                                                                                                                     | 学生视角派生时间线                                                               |
| GET `…/{id}/participants`；GET/PATCH `…/{id}/participant-placements`（§32.86）；PUT `…/participants/{pid}/status`                         | 花名册                                                                           |
| GET/POST `…/{id}/items`；GET/PATCH `/assessment/items/{id}`；GET/PUT `…/{id}/score-groups`                                                | 题目与组树                                                                       |
| POST `/assessment/entries`；GET `…/{id}`；POST `…/{id}/revisions`；PUT `…/{id}/status`                                                    | 条目：新建/详情/追加修订(**仅本人**——代录是原子创建无后续修订权)/submit·withdraw |
| GET `/assessment/review/inbox`；POST `/assessment/review/instances/{id}/decisions`；POST `…/votes`                                        | 收件箱与审核                                                                     |
| GET `/assessment/batches/{id}/my-result`                                                                                                  | 实时预览（含 breakdown）                                                         |
| POST/GET `/assessment/batches/{id}/score-runs`                                                                                            | 试算                                                                             |
| ~~POST `/assessment/publications`~~（已由 §32.119 取代）：`/assessment/batches/{id}/publications`、`/assessment/publications/{id}` 及其下 | 公示，契约见公示插件的 `src/api.ts`                                              |
| POST `/assessment/entries/{id}/rounds`（锚定 publication+line；resubmit/reopen 按权限分流）                                               | 申诉/复查 = 对终态条目开新一轮；决定复用 review decisions                        |
| PUT `/assessment/batches/{id}/status`                                                                                                     | active / archived                                                                |

## 23. 导航、URL 与页面（2026-08-11 定案）

### 23.1 全站导航(2026-08-12 修订,裁决 §32.44)

~~左侧一根常驻侧边栏~~作废。顶部一排**应用**,进入一个批次才出现工作区:

```
┌──────────────────────────────────────────────────────────────────────┐
│ Qualy   测评   工作台   资源库   组织与权限              🔔   张三   │
└──────────────────────────────────────────────────────────────────────┘
```

| 应用       | 路径            | 里面                                                            |
| ---------- | --------------- | --------------------------------------------------------------- |
| 测评       | `/assessment`   | 有权访问的批次列表,进入某个批次即进入工作区                     |
| 工作台     | `/workbench`    | 跨批次的「我现在有什么事」:待我审核、我的待办、通知(未建)       |
| 资源库     | `/resources`    | 政策 / 题型 / 阶段模板 / 时间线模板——创建一次、多批次复用(未建) |
| 组织与权限 | `/organization` | 组织架构 / 用户管理 / 角色管理 / 用户类型                       |

应用下面一行是**该应用的分区**(小字横排,只在多于一个分区时出现);**没有常驻侧边栏**。
「资源库」而不是「配置中心」:政策、题型、模板都是**可下放权限的业务资产**,不是系统配置;
「组织与权限」独立成应用,因为它是平台身份与授权基础设施,与业务资产不是一回事。
真正的系统设置(站点、邮件、认证、存储、插件)进头像菜单,不占一级 Tab。

**进入批次后切换为工作区**:同一排应用不动,下面出现上下文栏与导航栏——

```
← 全部测评   2026—2027 学年综合素质测评   进行中          [归档]
─────────────┬────────────────────────────────────────────────
概览         │
个人         │              页面内容
  我的填报   │
  结果公示   │
  我的申诉   │
工作         │
  填报进度   │
  审核工作   │
管理         │
  阶段安排   │
  参评名单   │
  公示管理   │
  批次设置   │
```

三层职责不重叠:**顶栏 = 我在哪个应用;上下文栏 = 我在操作哪个批次;导航栏 = 这个批次能做什么**。
按权限整组消失:学生只有「概览 + 个人」,审核员多一条「审核工作」,管理员才看见「管理」。
**已建**:管理 → 阶段安排、参评名单;其余不预留占位。

### 23.2 URL

批次进入后不占用左侧三级导航,改用页面内的批次子导航:

| 路径                                        | 状态 | 内容                              |
| ------------------------------------------- | ---- | --------------------------------- |
| `/assessment/batches`                       | 已建 | 批次列表                          |
| `/assessment/batches/:batchId`              | 已建 | 重定向到第一个分区(现为 phases)   |
| `/assessment/batches/:batchId/overview`     | 未建 | 概览(将成为重定向目标)            |
| `/assessment/batches/:batchId/phases`       | 已建 | 阶段安排                          |
| `/assessment/batches/:batchId/participants` | 已建 | 参评人员(名单,偏静态)             |
| `/assessment/batches/:batchId/publications` | 已建 | 公示管理                          |
| `/assessment/batches/:batchId/published`    | 已建 | 公示（参评人）                    |
| `/assessment/batches/:batchId/settings`     | 未建 | 批次设置                          |
| `/assessment/templates/phases`              | 未建 | 阶段模板                          |
| `/assessment/templates/timelines`           | 未建 | 时间线模板                        |
| `/assessment/submissions`                   | 未建 | 填报管理(按权限自动限定范围)      |
| `/assessment/submissions/:submissionId`     | 未建 | 某人的填报(代填也在这里,按权限)   |
| `/assessment/reviews`                       | 未建 | 审核工作台(填报审核 + 申诉审核)   |
| `/assessment/reviews/:reviewId`             | 未建 | 单条审核,页面结构统一、动作按类型 |
| `/assessment/my/submissions[/:batchId]`     | 未建 | 我的填报                          |
| `/assessment/my/appeals[/:appealId]`        | 未建 | 我的申诉                          |

**participants 与 submissions 不得混**:前者配置「哪些人属于这个批次」,后者管理「这些人实际填到什么状态」。

**页面宽度分三档**(`PageContainer` size):`default` 读与填(表单、摘要)、`wide` 横向对比
(表格、计划、队列)、`full` 占满(树、画布、分栏)。壳不替页面决定宽度——1600px 的表单读不回行首,
1100px 的名单白白折行。

**审核工作台不拆两个入口**:普通审核与申诉审核在同一页,用顶部筛选区分(`?kind=`),
页面主体高度复用,业务类型只决定可用动作。

### 23.3 什么进 URL

> 值得刷新后恢复、值得复制给别人、值得后退键恢复的状态,才进 URL。

- **path** = 我在哪个资源 / 哪个功能里(批次、分区、单条审核)
- **query** = 我怎么看这个资源(搜索、筛选、排序、分页、跨页跳转带的 `?batch=`)
- **不进 URL** = 编辑模式、排期对话框、开放操作抽屉——它们是未提交的本地事务,
  刷新后草稿已经不在,恢复一个 `editing=true` 毫无意义

批次概览里的「填报完成率 82% [查看填报情况]」直接跳 `/assessment/submissions?batch=:batchId`,
「待审核 37 [处理审核]」直接跳 `/assessment/reviews?batch=:batchId`——跨入口跳转靠 query 带批次,
不靠再复制一层路径层级。

### 23.4 页面内容基准

| 页面         | 内容                                                                                                                                                                          |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 批次概览     | 审核状态 4231/4250 · 待处理 14 · 疑点 5 → [运行发布前检查];填报完成率与待审数各自可跳转                                                                                       |
| 学生填报中心 | 派生时间线 + 三大类分组的题目卡(题名 / 当前计入分 / 组上限 / 条目状态汇总 / 新增入口)                                                                                         |
| 条目编辑     | 条目列表 + schema 驱动表单;条目卡统一解剖:状态徽章 / Revision 摘要 / 分值 / 审核到哪级 / 附件 / 时间线 / 动作区                                                               |
| 审核详情     | 左:原始材料与当前结果;右:申请人、流程、历史;底部动作条按类型给出(填报审核 通过/驳回/补充,申诉审核 维持/修改/补充)                                                             |
| 我的结果     | **核心产品页**:品德 13.2/15 → 教师评价 7.5、献血 +1、教官 +2、国旗班 +2、组合封顶 −1……逐行可解释;公示后切 S1/S2 视图。大量真实申诉源于"不知道为什么算成这样",此页做透申诉减半 |

体验红线:用户永远看到**业务流程**而非内部状态机——"第一次成绩公示:待定"而不是"管理员尚未创建公示"。
管理员配置的一切文案(题名、说明、选项 label)i18n 上是 literal;系统文案(状态徽章、动作名)走插件 message catalog。

## 24. 测试重点（不变量优先于 CRUD 覆盖）

- **Phase**：PHASE_GATED fail closed（集合内缺席于 Profile 即拒，集合外恒放行）；scheduled transition 幂等；actual_entry_at 不可回改；PhaseGate 只能收窄 RBAC。**时间模型**：effectivePhase 按时钟精确到秒（调度停机不影响截止判定，物化只是追认）；队头武装——manual 边界之后的 scheduled 绝不自燃；硬计划越过未发生的 manual 边界被校验拒绝；偏移在事件时刻物化，早于上游 actual 被拒；scoped 阶段只放行范围内的创建族动作；review.process/reopen 不受两种 scope，resubmit 不受 item-scope 但受 participant-scope。
- **配置生命周期**：active 批次自由编辑落配置事件；config_revision 递增使旧 ScoreRun 过期（preflight 判"试算需重跑"）；作废终结在途实例、释放 source_claims、breakdown 留痕；恢复作废遇占用冲突失败；SCHEDULED 冻结集合逐项拒绝、纯草稿放行；发布时刻断言中止带病发布。
- **巡检**：双向自愈（撤角色 → blocked，补任命 → 自动 active）；与手工操作并发安全（条件更新）；"立即复查"scoped 生效；滞留进面板不 block；到站检查覆盖提交/流转/上提三个入口。
- **轮与驳回**：每次提审新实例（withdraw 取消回 draft、rejected 修订开新轮，round_no 递增）；申诉轮锚定 (publication, line) 且在原链上越过 normalTerminal；复查轮走完整复核链且不消耗申诉（修订 §32.87）；每个结论一次申诉（申诉轮的结论不可再申诉、同一结论的第二次得出结论的申诉被唯一索引拒绝，被系统终止的申诉不计次）；复核链中间环节只给意见、最后有效环节终局；重新认定无变化不写事实、终结在途轮；职位空缺在提交 / 流转 / 上提 / 申诉 / 复查 / reroute 各入口都落 blocked 而不拒绝；一票驳回（已投 approve 票留事件、竞态先落库者生效、escalated 终点 panel 的 reject 仍一票）；record 条目任何时段不建实例（单调谓词无条件成立）。
- **精度**：行级 2dp 量化后逐行相加恒等于各级小计与总分；HALF_AWAY_FROM_ZERO 边界（83.245→83.25、-0.125→-0.13）；权威路径无 JS float；排名用展示精度。
- **S1 后**：普通途径改评分语义被拒；retract → 修正 → 重发新 preliminary 全流程；effectivePublished 时钟判定（调度停机不延迟公示可见与申诉窗）、取消预告仅限 publish_at 前。
- **Review**：普通路径恒为疑点链前缀；禁止自审；职位空缺不自动上浮；terminal 必须存在；voter panel 分母稳定；single 换届实时生效；escalate 短路会签。
- **Entry**：Revision append-only；审核锚定具体 revision；proxy 的 actor/subject 不混淆。
- **Scoring**：§16 修正版五条不变量；正负分场景分别按语义测试；**禁止**"撤销任一条目总分单调不增"这类错误全局不变量。
- **Publication**：READY/SCHEDULED/PUBLISHED 后 rows 不可改；SCHEDULED 冻结拒绝写入、CANCELLED 后恢复；S1 不因 S2 改变；Appeal target 恒指向不可变对象；publish_at（承诺）与 published_at（执行）分离，调度延迟不移动申诉截止。
- 全部经 `createTestContext()`（业务插件不得自持数据库），fixture 走 testkit `runSql`；关键页面（EntryForm、收件箱）浏览器测试自 M3 起。

## 25. 工程接口点（详规以 AGENTS.md 的任务路由为准）

实现前必读：`AGENTS.md` → [领域入口](domain/README.md) → 本文相关章节 → 当前插件描述器实现 → rbac contract → org ltree 实现 → database 插件封装。Effect API 另按[源码政策](agents/effect-source-policy.md)实查。描述器上车：表 `Db.entities`（+baselineDir 幂等片段装 extension/自定义类型）；权限 `Access.permissions`（纯 rbac 契约形状，**零扩展**；PHASE_GATED 门控白名单是 assessment 自有数据，与权限声明同文件，见 §11）；API `src/api.ts` HttpApiGroup + `Api.group`，域错误 `src/server/errors.ts` 入全局错误码门禁；页面 `Ui.page` / `Ui.react` / collection；扩展点按 plugin-kit ExtensionPoint（prepare 相）。HttpApi / multipart / Schedule / Fiber / Layer / Schema 一律实查 `repos/` 同版本源码；keyset 分页、租户纪律（tenantId 只来自 session/配置/服务端关联对象）、frozen-routes 与 error-codes 同笔更新——逐条适用。

---

# 第四部分 · 里程碑（垂直切片，每步端到端可演示）

**M1 — Batch + Phase + Roster + 三层授权（运行时骨架）**

交付：§9–§11 全部,按 §32 的后续裁决为准 —— 批次 CRUD 与 daterange;阶段序列/模板/`phase_events`(+`processed_at`);**队列武装模型与 effectivePhase 时钟判定**(时间形态已按 §32.34 收敛为「有时间 / 没有时间」两态,`entry_trigger` 与 offset/estimated 三列不落地);`phase_item_scopes` / `phase_participant_scopes` 与插入阶段;配置事件日志;调度 fiber;**创建批次即生成花名册与接受边界**(§32.45,取代「首次排期时冻结」与 diff 面板);`permissions.ts`(RBAC 权限声明 + `PARTICIPANT_ACTION_CODES` + `PHASE_GATED` 同文件,§32.46);三层授权 `authorizeEntryAction`(权威 → 阶段闸门 → 资源策略,资源策略在 M1 是空槽);结构化拒因;只读业务时间线(§32.50);批次工作区页(总览/阶段安排/参评名单/人员权限/批次设置)。不做 Entry/附件/复杂审核/计分/公示。

验收:① 模板建批次,阶段编辑器只显示受控权限;② scheduled 到点自动切换且幂等(重扫无重复事件),actual 写 planned 值、`processed_at` 另记;③ 改未来 planned 成功并审计,改 actual 被拒;④ manual/force 切换落审计带 reason;⑤ 创建批次单 SQL 生成花名册;草稿期可增删改名单并从 0 人补到可启动;移出不删数据(§32.47),重新加入恢复同一行并刷新锚点,`batch_participant_events` 留下 included/excluded/readmitted 三态历史;组织变化不使 roster 漂移;⑥ 权限矩阵逐格验证(预填报可 edit 不可 submit;审核整理关提交、review 继续;**归档期所有 PHASE_GATED 写动作全拒**,且归档会清空 current phase 投影、为未来日期重开的批次在新阶段真正进入前无任何阶段生效);⑦ `createTestContext` 覆盖 gate 判定与切换幂等;⑧ **队头武装**:manual 边界之后的 scheduled 到点不自燃,硬计划越过 manual 被拒;⑨ **effectivePhase**:物化延迟不影响 gate 判定(时钟说了算);⑩ scoped 阶段:范围外 entry 动作拒绝且拒因可辨,review 不受限。

**M1 的敌意验收**(全部有回归测试,§32.52):⑪ 被移出名单的人五个参评动作全部在**权威层**拒(`not-participant`),重新加入后恢复;⑫ 直接调 `addStaff` 用「只允许老师」的角色给学生、把「只允许班级」的角色挂在学院、使用 `assignable=false` 的角色,三者全拒;⑬ 空花名册的批次对无 `assessment.batch.manage` 的人不可见、不可读;⑭ 已排期但尚未真正进入首个阶段的批次,参评人看不到;⑮ 被撤销/过期的工作人员分配立即失去批次可见性(接受记录仍在,读取权不在)。

**M2 — Storage + Evidence 最小闭环（第一条可演示业务）**
交付：storage 四接口 + 本地 provider + authorizer；item-type 扩展点 + evidence 驱动（text/date/attachment）；Entry/Revision/关系表附件（含 item_revision_id 引用与 ItemRevision 实体）；题目的 `entrySource`（student | administrative）与行政认定路径（**record = trusted，不建审核实例**）；单 stage 审核 approve/reject；**驳回附修改建议**（建议稿 + 必填文字意见，学生端只读、不可套用/复制）；**最小 scorer 内核**（第三轮审计 §10——M2 的 +3 必须是真实竖切不是 mock，且"calcParticipant 全系统唯一实现"从第一天成立）：calcParticipant 骨架 + `fixed@1` + `sum@1` + 单层 ScoreGroup + 最小 Breakdown + provisional my-result；实例：退役复学（student）+ 一条扣分题（administrative）。
验收：学生传证明→草稿→提交→审核通过→"我的成绩"显示 +3；SUBMITTED 后 edit 被 ResourcePolicy 拒；**他人对 student 题目的写入一律 403**（不是权限不足，是这条路不存在）；行政录入的扣分条目 actor≠subject、学生端可见录入者与时间；驳回带建议 → 学生自己改 → 新 revision → 重提，建议随决定事件留痕；**作废**：激活后的题只能作废（必填理由）、在途实例以 cancelled_item_voided 终结、灰卡与横幅按有无条目区分、draft 批次只删不作废。**到此必须是可演示系统，不是基础设施。**

**M3 — Review 完整体（最难的人工审核问题）**
交付：§14 全部（完整链+normalTerminal、RoleAt/NearestRole、ADR-4 三分、quorum 三型+panel、一票驳回、escalation、拉式收件箱、事件+投影）；**代录**（entry.proxy，走完整链）；source_claims；event_pick/enum_with_other/pattern 字段。实例：献血。
验收：① 献血全链跑通；② 同编码第二条：提交软提示、审核通过被唯一约束拒绝；③ 班长换届收件箱即时增减；④ 专业直属生跳过 class stage 且事件含解释；⑤ class 有节点无班长 → BLOCKED 进管理告警；⑥ 班长提交自己的条目自审剔除生效；⑦ atLeast(2)：panel 快照、成员撤角色触发可达性告警、任一 escalate 短路、**一票驳回生效且已投 approve 票留事件**、escalated 模式仅 terminal 可 reject；⑧ **巡检双向自愈**：撤销唯一班长角色 → 五分钟档转 blocked + 告警，补任命 → 自动回 active，"立即复查"秒级生效；⑨ **到站检查**：流转/上提进入空 stage 当场 blocked；⑩ 作废释放 source_claims：作废重建后同编码可重报，恢复作废遇新占用失败；⑪ 滞留水位进审核异常面板。

**M4 — Scoring（从审核系统升级为综测系统）**
交付：§16 **扩展**（M2 已交付内核）：lookup/range/decrement 计算器、min/max/countTier 聚合器、嵌套组树 + cap/floor、完整精度包与属性测试、BreakdownLine provenance + 确定性 lineId + label 冻结、trial ScoreRun 输入冻结。实例：教官+国旗班。
验收：双题 + cap=3 组产出 2/2/3 三种组合；range 越界拒绝（创建期）；同冻结输入两次计算逐字节一致；正/负分移除语义分别通过；**精度**：行级量化后逐行相加恒等于小计与总分、HALF_AWAY_FROM_ZERO 边界用例（83.245→83.25、-0.125→-0.13）、权威路径无 float；floor 托底行进 breakdown。

**M5 — Publication + Appeal + Archive（完整可用于一个学期）**
交付：§15/§17/§18 全部（preflight、READY→SCHEDULED 冻结与错误码、effectivePublished 惰性物化、rows 自包含物化 + BreakdownLine provenance、publishPreliminary/publishFinal 同事务编排、**retractPreliminary**、+N 工作日辅助计算器（纯前端）、分区排名+tieBreak+ranking_tie_resolutions、可见性、**申诉/复查轮**（resubmit/reopen、锚定 line、原链续爬）、归档与打印源）。
验收：① 有待审条目无法生成可发布快照，每个 blocker 出路可操作（含 admin void）；② SCHEDULED 后冻结集合逐项被 `PUBLICATION_SCHEDULED_FROZEN` 拒、纯草稿编辑放行、取消后恢复且取消仅限 publish_at 前；②′ **发布断言分裂**：外部漂移 → 照发 + CRITICAL 告警，快照内部损坏 → 中止；②″ publishPreliminary 在非公示创建期被 guard 拒；申诉期显示时间取 publication.publish_at 单源；③ **effectivePublished**：调度器停机时 09:03 读 S1/发起申诉轮触发惰性物化，生效时间仍是 09:00；④ 从 S1 的 BreakdownLine 发起申诉轮 → provenance 反解 entry/revision/decision → 原链越过 normalTerminal → 终点更正/维持；staff 复查轮直达终点；⑤ S2 吸收更正、rank 冻结、tieBreak 品德→学业→文体、并列裁决经 ranking_tie_resolutions；⑥ S1 在 S2 后原样可查；**S1 后改计分语义被拒，retract → 修正 → 重发新 preliminary 跑通且 S1 标记"已撤回"仍可查**；⑦ 归档 gate + **PrintModel 业务数据与终版 canonical 数据一致**（不验 PDF 字节——生成时间/metadata/渲染器版本天然不同）；⑧ **轮期间终态不变**：approved 条目在申诉轮 active 时实时预览分数不动；⑨ **多轮串行化**：同一 entry 双开轮被部分唯一约束拒绝；⑩ **成绩异议题**全流程：从无 provenance 的 breakdown 行发起 → scoped create → terminal 裁决；⑪ **行政条目首轮**：record 条目被申诉时按 item_revision.review_policy + 冻结 lineage 现场解析快照，participant 轮入口在 normalTerminal 之后。
**M5 完成 = 纯材料型综测系统整体可投产**（学生填报→多级审核→计分→两次公示→申诉→归档），Grades/Appraisal/Dormitory 均为增量。

**M6 — Grades（成绩事实域 + 派生题型）**：grades 只存事实（term / course / course_nature(必修|必选|公选) / credit / grade_record(attempt 序, 首考标记) / import_batch / 错误行 / 修订历史），保留**课程行级**（规则要问"全部必修是否 ≥85""不及格几门"）；对外唯一窄接口 `getStudentTermGrades(studentId, termId)`。综测侧 `interaction:'derived'` 驱动实现：加权基础分×75%（剔公选、取首考）、全 85/80 加分、必修必选不及格扣分——**"值多少分"永远写在 assessment 侧**。重导入纠错 → 关联批次未发布的 ScoreRun 需重跑。实施前补详细设计到本文档。

**M7 — Appraisal（任务型）**：教师评价（default 模式=规则给 8 分零记录；evaluation 模式=建任务→指定范围与教师→逐生录入→完成；100/100 未点完成可自动 complete）。**未完成任务 = Publication blocker**，出路 = 补录/转派/显式作废（必填理由）；**绝不存在"漏 1 人作废 99 人"的自动行为**。100→8 换算与多师聚合方式配置化（§30，禁猜）。学生互评范围与防恶意策略实施前确认。**班委批量网格代录不做**（裁决 §32.1 取消了它的前提）；如果届时确有"逐生录入"的真实需求，它只可能出现在 administrative 题目上（如整班扣分名单），届时再评估，不预设。

**M8 — Dormitory（独立事实域，最后做）**：room / occupancy(daterange) / inspection_batch / inspection_score / dorm_leader_claim（多人自称→CONFLICT 人工裁决，**不做 first-write-wins**）。综测消费：管理员配置纳入哪些查寝批次（或按日期规则自动纳入），系统按 occupancy 区间自动判定——**学生不得自选批次或时点**（cherry-picking 封死），只能对数据发起异议；未入住/无成绩三态 `FULL | ZERO | NOT_APPLICABLE`（第三态对总分的影响由组规则配置）；口径（检查日在住/全期在住/区间加权）待政策确认（§30）。

**M9 — Formula：custom 计分沙箱 + AI 生成流水线（毕设主特性，两包分交付）**

三层分工（增补 01 §1）：**机制层** `plugins/infra/sandbox` 确定性 JS 执行（不知道什么是综测）→
**驱动层** `plugins/assessment/formula` custom 计分驱动 + AI 授权流水线 → **语义层**
`assessment/core` 的 `assessment.calculator` 注册表、ScoreRun、Breakdown（不变）。类比仓库既有形态：
sandbox 之于 formula，如 database 之于一切领域插件；formula 之于 `assessment.calculator`，
如 auth-local 之于 `Login.driver`。

**排程**：sandbox 零综测依赖，M1 之后任意时点可并行先行；formula 硬前置 = M4（registry 缝）+
sandbox + llm。整体建议排序：**M5 → M9 → M6–M8**——先保住完整学期流程的底盘，紧接着上主特性，
领域数据插件殿后。

（M9a、M9b 的实现已由 §32.118 取代，保留作背景。）

**M9a — `@qualy/plugin-sandbox`**（server-only 最小包：无表、无 api.ts、无 client、无权限点、
无 TS→JS 转译、对 tenant/batch/item 零感知——**租户盲**，跨租户隔离由输入组装侧保证）
交付：`load(js, sha256) / run(handle, input, limits)` 两个方法；intrinsics 白名单、Date 整体移除、
`Math.random` 抛 ForbiddenApiError；中断句柄（默认 25ms，上限 200ms）+ 内存上限（64MB）+
输出尺寸上限（256KB）；sha256 → 编译产物 LRU；scoped Layer 管 wasm 生命周期，每次 run 独立 context。
**quickjs-emscripten 锁精确版本进 pnpm catalog，且 wasm 工件 hash/变体进 sandbox engine version**
（不只 npm 版本号）。三条技术断言按第三轮审计修正：① **64MB 内存上限是我们自己的验收不变量，
以敌意分配测试自证**——不以 `setMemoryLimit` 的库承诺为凭（上游 issue #255：prebuilt + memory
growth 下限制可被穿透直至宿主 OOM）；prebuilt 变体过不了就换固定 `WebAssembly.Memory`、禁
growth 的自建变体。② "Math.sin/pow 跨平台逐位一致"从选型理由降级为**待验证目标**：WASM 没有
超越函数指令，位级一致来自"同一 wasm 工件内嵌同一 libm"这一事实，决定性证据是双平台 golden
replay。③ 该库 <1.0、未经安全审计——**我们验证的是这个具体工件，不是信任库**；逃逸套件与
replay 是自证式验收，即使上游修掉 #255 也保留。**升级 = 计分内核变更**，升级前必须跑历史
ScoreRun 抽样重放逐字节对拍。
验收：① 本机与 CI Linux 两平台对同一 (js, hash, input, 冻结时钟) 输出逐字节一致，用例覆盖 libm 路径；
② 逃逸套件：`globalThis` 自有属性快照 = 白名单，Date（含构造）/ Math.random / import / require /
fetch / process 全部 ForbiddenApiError 或不存在；③ `while(true)` 被 deadline 中断 → TimeoutError，
大分配 → MemoryError，超大返回 → OutputTooLarge，三者携带 codeHash 且可离线复现；
④ 同 hash 二次 load 不重编译（计数断言）；⑤ 后台 fiber 连续执行 12000 次 ~2ms 调用期间，
health 端点延迟不劣化超过阈值（调用之间显式 yield 生效）；⑥ 作用域结束无 wasm 句柄泄漏。

**M9b — `@qualy/plugin-assessment-formula` + `@qualy/plugin-llm`**
交付：formula 向 `assessment.calculator` 贡献 custom 计算器/聚合器（组装 input → 调 Sandbox →
校验输出 shape 并入 Breakdown）；**分层 AI 生成流水线**：细则文本 →（经 `Llm.chat`）① 优先产
**内置计算器的声明式配置**（教务人员可人工复核，覆盖多数条款）→ ② 无法声明式表达时降级产
TS 纯函数 **+ 配套测试用例**（AI 从规则文本产出，含边界情形）→ 沙箱跑测试 → 抽样真实学生试算 diff →
**人工显式发布**；`formula_versions`（ts_source, js_artifact, sha256, tests, last_test_run,
status(draft|published), published_by/at），item config 以 version id 引用已发布版本，天然纳入
§9 配置冻结与 BatchConfigRevision；授权动作复用 `assessment.batch.manage`，**不新增权限点**。
`@qualy/plugin-llm` 刻意收窄：单一 OpenAI 兼容端点配置（baseUrl/apiKey/model/超时/重试）+ 一个
`Llm.chat` 服务，**不做** provider 动物园、不做流式、不做用量计费；模型切换是部署配置而非代码变更。（用量、预算与服务形状已由 §32.102 修订。）
**隐私红线（冻结规则）**：llm 默认只允许接收规则文本、schema 与合成测试数据；**真实学生姓名/学号/
成绩/证书/申诉内容/附件不得进入 LLM 请求**——"真实学生试算 diff"只在本地 scorer/sandbox 执行，
不经过 LLM。未来审核辅助若要读真实材料，那是显式租户开关的另一个界面，不在默认里。（机构启用与参评人本人同意的规则见 §32.104、§32.105；2026-12-23 起改为按来源管理，姓名等信息在规定的条件下可以发送，见 §32.113；成绩与申诉内容仍不发送。）
验收：① 同 hash 同冻结输入逐字节一致（不变量①对 custom 成立）；② 无限循环/超内存被中断，run FAILED
且带 (item, participant, input) 定位、可复现；③ 沙箱内 Date / Math.random / 网络访问全部抛错；
④ 未发布或测试未过的 custom 版本被 preflight 拦截；⑤ 回归基准：用 custom aggregator 复刻
"1项0.5/2项0.8/3项1"，与内置 countTier 逐字节一致；⑥ 已有提交的批次修改 custom 代码被强制走
BatchConfigRevision；⑦ 端到端演示：粘贴一条真实细则 → 产出配置或代码+测试 → 通过 → 发布 → 试算出分；
⑧ **装配治理**：qualy.yml 含 formula 但移除 sandbox → 装配在 dependsOn 解析时硬失败并指名缺失依赖；
两者都移除 → 装配正常，且配置了 custom 计分器的题目在配置校验硬失败（复用"不静默降级"规则）——
"本部署是否允许任意代码执行"因此是 qualy.yml / qualy.lock.json 层面的**可审计决策**，落在 ADR 0001
确立的"装配即信任边界"上；⑨ llm 端点不可达时生成流程给出明确错误，**不影响**已发布 custom 版本的
计分执行（执行路径不依赖 llm）。

---

# 第五部分 · 边界与纪律

## 27. 明确禁止的过度设计（无真实需求不得建设；触发即先更新本文档）

| 禁止项                                                                     | 何时解禁                                                                                                                                                                                                       |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 万能 BPMN / DAG workflow / 通用规则表达式引擎                              | 永不（受限链 + 三 quorum 已覆盖政策全集）                                                                                                                                                                      |
| 完整 Event Sourcing（replay 重建状态）                                     | 永不（事件=审计，投影=真相）                                                                                                                                                                                   |
| BusinessCalendar                                                           | "+N 工作日"前端辅助计算器被证明不够时                                                                                                                                                                          |
| ~~QuickJS/沙箱自定义公式~~ **已解禁**：作为通用产品需求与毕设主特性排入 M9 | 但沙箱内以下事项**永久禁止**：非确定性 API、网络/IO、跨题目数据访问、函数内做组级组合（见 §16 契约）                                                                                                           |
| Score cache / Redis / BullMQ / 分布式调度锁                                | 单实例 fiber 扫描出现真实瓶颈或多副本部署                                                                                                                                                                      |
| S3 provider / 预签名 URL / CDN / 缩略图                                    | 部署形态需要时                                                                                                                                                                                                 |
| 跨学期补差 / 累计限额 / 月度结算                                           | 学院新版细则确认保留该机制（届时优先评估用 custom aggregator + 声明式外部事实表达，避免动内核）                                                                                                                |
| 通知中心（邮件/站内信体系）                                                | v1 = preflight 面板 + 收件箱角标 + BLOCKED 告警列表                                                                                                                                                            |
| 实时全员排名 / 动态正式公示                                                | 永不（ADR-1）                                                                                                                                                                                                  |
| 月度考勤台账 UI / 学生自报扣分                                             | 本校无此流程；行政录入 + 负分已留口（§13）                                                                                                                                                                     |
| worker 线程池执行沙箱                                                      | 实测发布延迟不可接受，或健康探针出现可观测阻塞                                                                                                                                                                 |
| LLM 流式输出                                                               | 授权界面体验确有需要，且 HttpClient 能力经 `repos/` 实查支持                                                                                                                                                   |
| 管理员在线 Excel 式录入 / 多人异构批量网格编辑                             | **永不改学生已填内容**；仍禁止以网格逐人编辑不同内容。允许 administrative 经 source=record 把**同一份认定**一次性物化给多个参评人；文件驱动、逐行内容可不同的批量导入仍走 source=import（裁决 §32.16、§32.78） |
| rejectionQuorum（驳回凑票）                                                | 某学院细则明文要求驳回须多数决（届时连同弃权/死锁规则一起设计）                                                                                                                                                |
| reviewer override（指定人审单一实例）                                      | 出现"不能正式授予角色、但需要此人审这一个实例"的真实场景                                                                                                                                                       |
| AssessmentCampaign（多子批次统一编排）                                     | 学校真要统一管理多个不同细则的子批次时（One Batch = One Rule Set 不变）                                                                                                                                        |
| 重新路由在途条目                                                           | 真实需求出现时，实现 = 取消旧实例 + 开新实例（绝不改已快照链）                                                                                                                                                 |
| 范围外手工纳入（锚点不在任何 scope 子树内的借读/挂读生参评）               | 真实出现该需求时（lineage 审核链本可跑通，代价是污染"scope 内未纳入"的文案语义）                                                                                                                               |
| 漂移主动提醒（巡检摘要加 roster diff 计数）                                | 运营中确需主动提醒时（一行代码；v1 漂移检测 on-read 派生已足够）                                                                                                                                               |
| correctedFinal（final 后归档前的纠错出口）                                 | 真实发生 final 后错误时，按 retract 对称设计：旧 final 保留、corrected final supersedes                                                                                                                        |
| panel 重组（重新快照计票成员）                                             | 真实批次出现 panel 不可达且原成员无法恢复任职（旧票是否计入新分母届时设计）                                                                                                                                    |

## 28. 明确禁止的错误简化

Entry 内容直接 UPDATE；impersonate（"以张三身份操作"）、**替学生修改已填内容**、一键套用审核人的修改建议——原子代录（替学生创建并提交其本可自提的材料）**合法**（§13）；Publication 做成实时查询；审核任务永久绑定具体用户（single/any 必须实时解析）；组织变化自动删 Roster；dormitory 缺失静默转人工；学生自由挑查寝批次/时点；权限交集波及 auth.login 等全局权限（PHASE_GATED 白名单在结构上排除它们）；把 escalation 当 appeal；每条政策一个 plugin；用 user_id/created_at 静默破除排名并列；靠前端查询代替 source_claim 数据库唯一约束；AI 生成的计分代码未经测试与人工显式发布直接生效；custom 函数失败时静默给零分；S1 后经普通编辑修改评分语义（必须 retract 重发，ADR 0009）；真实学生数据进入 LLM 请求；裸 UPDATE rank（并列必须经 ranking_tie_resolutions）；权威计分路径使用 JS 浮点；以 PDF 字节比对作打印验收。

## 29. 施工时先问的五个问题

遇到新能力，按序自问：**① 事实还是规则？** 事实落库，规则进配置/scorer。**② 历史结构还是实时身份？** 结构快照，身份动态解析。**③ 正式结果还是当前预览？** 预览动态，正式 immutable。**④ 业务状态还是权限？** 资格→RBAC，时间开放→PhaseGate，对象能否操作→ResourcePolicy。**⑤ 独立领域还是 core 内部职责？** 独立生命周期→Plugin，强耦合→core module。绝大多数架构疑问会被这五问直接消解。

另有一条针对"要不要往基础插件加东西"的判据（裁决 §32.13）：**字段/查询归谁，看它的词汇属于谁。** holders 反查（"谁在节点 N 持有角色 R"）——role、node、grant 全是 rbac 自己的词汇，加在 rbac 是纯下行的只读 API，合法；`phaseControlled`——phase 是 assessment 的词汇，下层契约要理解自己的字段就得先理解上层概念，这是概念性循环依赖，哪怕 import 图上没有环。

## 30. 未冻结的业务问题（遇到必须问用户，禁止猜）

1. 教师评价 100 分制 → 8 分基础分的换算公式（政策未写明；建议任务级 config，候选线性 score/100×8，须确认）。
2. 多教师评同一学生的聚合方式（平均/加权/取高）。
3. 学生互评的范围界定与防恶意（去极值等）规则。
4. 献血编码的实际唯一域（本文档示例按 tenant 终身，可改配置）。
5. ~~两次公示 view-peers 的默认策略（政策"向年级全体同学公示"倾向可见他人，待租户确认）~~ **已裁决**（§32.117 ⑤：默认只能看自己的结果，他人的结果由管理员在每次公示里配置）。
6. ~~all / atLeast(n) 节点的 reject 投票语义~~ **已裁决**（§32.15：一票驳回，quorum 只管 APPROVE）。
7. 学院新版细则是否仍保留跨学期补差 / 消息报道类累计限额。
8. Dormitory 计分口径：检查日在住 / 全期在住 / 区间加权，取哪种。
9. 未读点的跨事务竞态是否需要严格保证（§32.73 五）：当前实现下「标记已读」读取行级当前 attention，与 bump 真并发时若 bump 先提交，该变化会被吸收为已读；严格语义需要客户端声明所见版本（题级 seenRevision），是否值得引入待产品裁决。
10. ~~平台硬上限的取值（§32.91①，裁决 #19 只定了「要 cap」）：每人每题在用条目 100；每人每批次在用条目按渠道分两份额度——参评人渠道（self / proxy）200、行政渠道（record / import）100，两份之和 300；单次成绩读取 500 次去重求值。四者按「题目数上限 200 + 两份额度之和 ≤ 读取上限」与「每题上限 ≤ 任一份额度」自洽，任何一个要调，其余须随之满足这两条关系。按渠道拆开是施工方的修正（2026-09-25，原为不分渠道的一个 300 条池子，参评人用草稿即可占满、挡住对他的行政扣分）；拆分比例与各项取值待用户确认。~~ **已裁决**（2026-09-28，用户：按现值与现实现认可——参评人渠道 200、行政渠道 100、每题 100、单次读取 500，按渠道拆分保留）。
11. ~~批次任命撤销的两个 `record-closing` 豁免（§32.90⑨）：删除草稿批次、同步中清除「组织已收回」的接纳时，撤销批次自建的任命不问任命权。裁决 #23 只列了本人自撤一个例外，这两个豁免是施工中为避免「记录消失后授予再无人能撤」而定的，实现先行；是否认可、或改为要求任命权（届时无任命权的名册管理员将无法删除有任命的草稿、无法完成同步清除），待用户确认。~~ **已裁决**（2026-09-28，用户：两个 `record-closing` 豁免按现实现认可）。
12. ~~录入持有者（`assessment.entry.record`）是否可读覆盖范围内参评人的成绩账页（总分、每行金额，以及结果页名单上的待处理计数与实时总分）。裁决 #21 只说工作人员看某人的申报逐条遵守 `mayReadEntry`，#33 只把最小只读能力给了重新认定；在用户裁决之前录入持有者**不读**账页（§32.91② 修订）。若批准：账页照旧整本给出，条目只列行政条目，指向其打不开条目的账行既不带 `provenance.entryId` 也不带由条目 id 构成的 `lineId`（改按行在账中的位置命名，机制已在 `scoring/linking.ts`），结果页入口的能力投影与读取门同时放开。~~ **已裁决**（2026-09-28，用户批准，已落地，见 §32.91② 修订 2026-09-28）。2026-09-29 再修订：账页照旧给出，但不再列任何条目（含行政条目），账行一律不链到条目，见 §32.98③。

## 31. 设计总纲

Qualy Assessment 的核心不是"把 Excel 搬上网页"，而是：**把原本依赖班委手工 Excel、口头审核和人工复核的综测流程，转换成一个以 Batch 为边界、以 Phase 表达时间、以 Roster 固定人员语境、以 Revision 保留事实历史、以受限审核链处理责任流转、以纯函数评分解释成绩、以 immutable Publication 固定正式结果、以 Appeal 处理争议的可配置审计系统。**

第一版的目标不是最通用的综测平台，而是：**让一个真实学院完整跑完一次"填报 → 审核 → 第一次公示 → 申诉 → 第二次公示 → 归档"的学期流程，且每一个分数、每一次修改、每一个审核决定都可解释、可追溯。** 所有进一步抽象，由真实出现的第二个需求推动，而不是提前建设。

## 32. 已裁决的偏离（本文与设计稿 v2.1 不同之处，逐条记录来源）

设计稿写于这些裁决之前，落库时按用户裁决改写。**读到 v2.1 或增补 01 里与本节冲突的文字，
以本节为准。**

**32.1 只有自己能改自己的材料**（用户裁决，两轮；适用范围经 §32.16 精确化：禁止的是**修改**——代录作为"替学生提交其本可自提材料"的**创建**路径在 §32.16 回归，走完整审核链）。取消班委代改（proxy amendment）、
取消管理员在线 Excel 录入、取消 M7 的班委批量网格视图。学生材料的唯一写入者是学生本人；
审核人发现问题走"驳回附修改建议"。**行政事实是另一条路径**：扣分（考勤/处分/欠费/漏寝，
凭职能部门送来的名单）与低频特殊加分（三等功额外加分、合理化建议采纳、见义勇为定级）由持
`assessment.entry.record` 的人在 `entrySource: administrative` 的题目上录入，学生无入口、
也不需要同意——救济渠道是申诉。`entries.source` 的 `import` 枚举值保留但 v1 无任何入口
（未来真出现批量来源时不用改约束）。

**32.2 修改建议是参考，不是替换**（用户裁决）。驳回时审核人可在学生已填内容上改出建议稿
（模态框内编辑，可在学生上传的图片上圈画），与必填的文字审核意见一并下发；学生端**只读展示，
不提供一键套用、不提供复制**——一键套用会让"这份材料是谁填的"变得可疑，是合规风险。
因此不存在"待学生确认修改"状态，也不需要为它建定时器或通知。

**32.3 与仓库现实的接口修正**：权限码段内用连字符（`force-advance`/`view-self`/`view-peers`），
与既有 `iam.tenant-role.bind` 一致；dependsOn 写真实插件 id（`@qualy/plugin-database` 等），
设计稿里的 "server" 不是插件；审核链 selector 引用角色与节点类型**用 uuid**（管理 UI 下拉选择，
模板在租户内复制天然成立），跨租户模板成为真需求时再加稳定 key 列；`packages/plugins/assessment/*`
与 `data/*` 两个新分组被现有 workspace glob `packages/plugins/*/*` 天然覆盖，零配置改动。
**PhaseGate 只能活在批次上下文内**（assessment 自己的服务层），不进全局 authorizer 或 manifest
投影——phase 是每批次的，而同一学生可能同时处于多个 active 批次（保研综测 + 学期综测规则不同，
可以并行），页面可见性没有唯一的"当前阶段"可依；页面保持 `AUTHENTICATED`/`permissionOf`，
页内动作可用性走响应里的 capabilities。

**32.4 审核不定分**（用户裁决）。全链任何人只有 approve / reject（+建议）/ escalate，
decision 事件不携带分值。需要人定值的条款一律是 administrative 题目，值写进条目 payload，
创建时按 `[min,max]` 校验。**配置校验规则**：`range` 计算器只允许挂在 administrative 题目上——
防止未来误配出"学生给自己定分"的题。

**32.5 花名册与批次**：批次的用户类型集合是**batch 级配置**（建批次时选择），不建租户级
"学生类型"全局标记。同一学生同时在多个 active 批次是合法场景，学生首页按批次分组展示。

**32.6 政策文件压出来的口径**：大项被扣分后 **floor 到 0**（政策未写，可配置）——不允许负值向
总分传导；"同一事项重复扣分只扣最高"（第四条 3）= 同一事项的多条扣分记录挂同一 item/组用
**`min` 聚合**（负数域取最小才是"扣最高"，第三轮审计修正早先的 max 映射）；**一票否决与弄虚作假不建模为资格标记**——即使被一票否决
的学生也要有一个综测成绩，"取消评奖评优资格"属于奖学金评定系统（与综测并列的另一套，v1 不做）；
弄虚作假扣 5 分就是一条普通的行政扣分条目。第九条的"月度小结 + 学期平均"不做，其等价能力是
"预填报期可以提前一个学期开"（Phase 模型天然支持，把 `planned_entry_at` 设早即可，零新机制）。

**32.7 花名册与锚点**（M1 细节裁决，2026-08-09）。转入与转出对称走 diff 面板，**不自动纳入**——双重参与（同一学期两个批次同时算分公示）必须由人协调；"填报截止前自动纳入"开关默认关且加"他批次无 active 记录"守卫。锚点两列保留，但理由修正：在途条目的稳定靠链快照（钉节点、实时解析人），roster 锚点服务**此后**的路由/排名分区/行政管辖与管理员控制杆；anchor_path 防组织树重构；糖开关"首次提交前锚点变更自动同步"。

**32.8 配置生命周期与题目作废**（M1 细节裁决）。"出现提交后冻结"废除，改为分级：draft 自由、active 自由+配置事件+影响确认对话框、SCHEDULED 冻结、归档只读。理由必填**按操作类型**挂（作废；active 批次计分语义变更），不按阶段挂。激活后只作废不删、draft 只删不作废；作废终结在途审核（cancelled_item_voided）、**事务内释放 source_claims**、breakdown 留"不计分"行；零条目作废题学生端隐藏；"作废并替换"克隆配置不迁条目。BatchConfigRevision 降级为 append-only 事件日志 + 单调计数；可重算由 input_manifest 含 config_revision 免费保证。

**32.9 卡死发现**（M1 细节裁决）。拉模型保留，不转投递（投递不解决空缺，新增迁移/回避/审计成本）；**巡检是唯一正确性机制，不做写路径钩子**（挂不全=隐性卡死，挂全=碎片化；rbac 不该知道 assessment）；告警是派生视图非实体，没有"删除告警"；即时性走面板"立即复查"按钮（scoped 巡检）；滞留水位管"有人不干活"；学生侧中性文案"等待审核中"。

**32.10 时间模型**（M1 细节裁决）。actual_entry_at 保留且定义为**语义生效时刻**（scheduled 边界写 planned 值；机器执行时刻另记 phase_events.processed_at，与 publish_at/published_at 同模式）；PhaseGate 按 effectivePhase(now) 时钟判定，物化只是追认；**时间线是队列，只武装队头**——manual 边界之后的 scheduled 绝不触发；下游时间三形态：硬计划（只许在队头到首个未发生 manual 边界的前缀上）/ 偏移量（事件发生时物化）/ 预计（纯展示）；物化早于上游 actual 拒绝。边界二分：承诺型到点必然生效，里程碑型 guard 优先于时钟。

**32.11 审核期结束与公示创建期**（M1 细节裁决；公示创建期已由 §32.117 ②取代）。一个 manual 边界三个旋钮：手动按钮（默认，待审归零点亮，未归零变强制结束）+ SLA 计划时间（只告警不自动切）+ 归零自动切开关（骑巡检的硬编码领域条件）；提审关闭后待审数单调递减是稳定谓词。默认模板新增**公示创建期**，publishPreliminary 的 guard 检查处于该阶段；申诉期显示时间单源取 publication.publish_at，不复制进 planned。scoped 补充期用 phase_item_scopes / phase_participant_scopes 两张 join 表，只限 entry 动作族，review.process/reopen 不受限。

**32.12 SCHEDULED 冻结集合**（M1 细节裁决；已由 §32.117 ②取代）。精确拒绝集：审核决定、提交送审、非草稿条目追加 revision、题目配置修改（含作废）、roster 变更、申诉裁决；纯草稿编辑放行。发布时刻断言 manifest 一致（断言语义后经 §32.18 分裂：外部漂移照发 + CRITICAL，快照内部损坏才中止）；取消预告需 publication.manage + 理由。

**32.13 rbac 零改动，PHASE_GATED 归 assessment**（2026-08-09，用户分层反对推出的修正——取代"权限目录加 phaseControlled 加法元数据"的早先结论）。理由链：被门控的权限百分之百是 `assessment.*` 自己的码，"哪些码受门控"是门的属性不是权限定义的属性；`PermissionDefinition` 契约注释明文"刻意不放别人的关切"，往里加上层旗标违反契约自己的原则；下层契约要理解自己的字段就得先理解上层概念 = 概念性循环依赖。落点：assessment 的 `src/permissions.ts` 同文件承载权限声明与 `PHASE_GATED` 白名单（成员 = §11 表 ✓ 列），启动断言集合 ⊆ 自声明码；结构性安全升级——全局权限在结构上进不了阶段编辑器，无需校验去拦。**升级路径写档不建**：当 rbac 自身或跨域工具必须统一承载多个域的权限元数据时（如未来的跨域权限治理页），`PermissionDefinition` 加 opaque `meta?: Readonly<Record<string, unknown>>`，键强制命名空间化（`assessment:phase-gated`），rbac 只存不读不解释。附带判据（进 §29）：**字段/查询归谁，看它的词汇属于谁**——holders 反查是 rbac 词汇的只读下行 API，合法；驱动新增受门控权限的槽位是 `ItemTypeDriver.gatedPermissions?`，与题型注册同机制，现在不建。注意：该轮对话的示例代码含裁决前词汇（entry.proxy、view_peers、review.escalate 等目录外码），**以 §11 冻结目录为准**，PHASE_GATED 成员即 ✓ 列。

**32.14 申诉统一为"轮"**（2026-08-09 拍板）。概念仍分、存储统一：申诉/复查 = review_instances 的新一轮（round_no/origin/initiator/publication_id/anchor_line_id/re_entry_stage_index），appeal 四表与 AppealPolicy、appeal.\* 权限点取消；申诉窗 = 三个 phase 开关的组合（开放终态条目 resubmit + 链继续 + 关闭非链尾驳回）；申诉轮在同一条已快照链上越过 normalTerminal 继续；终局映射（更正/维持/撤销原通过并释放 claim）；发起权 entry.resubmit（participant）与 review.reopen（staff 直达终点）；无条目争议走事实域纠错或手工"成绩异议"题。ADR 0005 加修订段，原则四条动机全部保留。

**32.15 一票驳回**（2026-08-09 拍板）。quorum 只管 APPROVE；普通模式任一有效审核人 REJECT 即整体驳回（驳回低成本可恢复、通过是授益动作，不对称门槛正当；政策亦无投票驳回条款）。补全：驳回即刻终结 stage 且已投 approve 票留事件；escalate/reject 竞态先落库者生效；escalated 终点带 panel 时 approve 照 quorum、reject 仍一票。rejectionQuorum 留档，触发条件见 §27。

**32.16 行政条目按性质分流，代录回归**（2026-08-09 拍板，撤回早先"按时间分流"合成案）。该不该审取决于事实性质而非录入时间：`proxy` 代录 = 替学生提交其本可自提的材料（subject=学生，走完整审核链，受窗口门控）；`record/import` 行政认定 = 组织以自身权威断言的事实（处分/名单/正式扣分/立功），trusted 不建审核实例，四条约束（record 权限 org-scope、依据必填并向学生展示、SCHEDULED 照禁、救济=申诉轮或复查轮）。单调谓词由此无条件成立。政策毛边：S1 后新录行政事实进 S2 前经 preflight 显式确认（非 blocker），学生异议走复查轮不受申诉窗限制。source 枚举变为 self|proxy|record|import|system。

**32.17 数值精度**（2026-08-09 拍板）。内部 1e-4 定点整数（DB numeric、程序内整数/bigint，权威路径禁 JS float）；舍入 HALF_AWAY_FROM_ZERO（负数远离零，-0.125→-0.13 必须写明；弃 HALF_EVEN：可解释性优先 + 与旧 Excel ROUND 连续）；**量化点在行级**（每条目/调整行 2dp，之后全程 2dp 精确算术，总分=大项精确和）；属性不变量"逐行相加恒等于各级小计与总分"；sandbox 输出缩放整数或 decimal 字符串统一量化；排名与 tie-break 用展示精度。

**32.18 S1 后评分语义冻结 + RETRACTED**（2026-08-09，ADR 0009；已由 §32.117 ②③取代）。S1 后 calculator/aggregator/组树/题目计分配置/参与者集合不可普通修改，纠错唯一出口 retractPreliminary（S1 保留标记"已撤回"）→ 修正 → 重算 → 重发可申诉的 preliminary；S1 后开补充期强制走 retract。发布断言分裂：外部漂移照发 + CRITICAL（必要时 retract），快照内部损坏中止。retract 时申诉期落边界、在途轮继续。

**32.19 第二轮审计其余采纳汇总**（2026-08-09）。ItemRevision 不可变版本实体（EntryRevision 记 item_revision_id、ScoreRun 精确引用）；anchor_lineage jsonb 冻结逐级 (nodeId, nodeTypeId)；effectivePublished 惰性物化、取消预告仅限 publish_at 前；BreakdownLine 稳定 lineId + provenance 全冻结，申诉锚 (publication, participant, line)；claim 生命周期全表（归档不释放，durable ledger）；reassign v1 删除（override 留档）；core dependsOn storage（M2 起）；附件 staged|bound|retired + 内容安全基线 + markdown sanitize；ranking_tie_resolutions 实体；selector 与实例列统一 uuid（current_node_id 必加）；内置计算器 id@version、ScoreRun 记 engine 版本（驱动只承诺记录到可解释）；LLM 隐私红线；One Batch = One Rule Set（Campaign 留触发条件）；batch_user_types 表；diff 加用户类型变更类；打印验收 = PrintModel 与终版 canonical 数据一致；M7 标题去网格；公示创建期矩阵全 ×；删除"管理员补录学生 revision"。

**32.20 原子代录**（2026-08-09，第三轮）。proxy = 一个原子动作 = 创建代理 Revision 并立即提交，不存在代理草稿中间态；完成后条目与学生自提完全同构，proxy actor 无后续特权；proxy 自身即窗口（矩阵预填报 ×、正式填报 ✓），模板 lint 提示"proxy ✓ 而 submit ×"存疑。~~"受提审窗口门控"的双码合取表述~~与~~预填报 proxy ✓~~作废。四处叠层矛盾（§13 revision 段、§13 末句、§28 禁令、矩阵）逐句清除。

**32.21 复审轮期间终态保持 + 单开轮约束 + 证据挂事件**（2026-08-09，第三轮）。轮进行中 entry 保持上一轮已生效终态（approved 照常计分，轮是 reconsideration 不是撤销）——~~"分数悬置/暂不计入"~~作废；status/decision/claim 只在轮终局事务原子变更；同 entry 同时最多一个未终结轮（部分唯一 `UNIQUE(entry_id) WHERE state IN ('active','blocked')`）；轮证据与驳回圈画图挂 `review_event_attachments`——~~"申诉补充证明走该轮新 EntryRevision"~~作废；修订权三分（rejected student 条目可 resubmit 新 revision；approved 与 administrative 条目审原 revision、current_revision_id 轮中不前移；行政事实纠错走 record 权限人 void+新建）。

**32.22 两段式发布 + 时间形态落列**（2026-08-09，第三轮；公示与阶段的部分已由 §32.117 ②取代）。~~publishPreliminary 单事务"publish + advancePhase"~~作废：schedule 段（READY→SCHEDULED + 武装边界，不 advance）与 effective 段（SCHEDULED→PUBLISHED + 申诉期 actual := publish_at，同事务，可惰性物化）分离。batch_phases 增 entry_trigger='publication'、entry_offset jsonb、estimated_entry_at、opens_publication_id 四个落点（受限领域联合非规则引擎）；武装前缀 = 队头起穿过 scheduled 与已绑 SCHEDULED 公示的 publication 边界，止于首个未武装边界；retract/cancel 清空下游已物化 planned。retract 编排：落边界 → 申诉处理性质阶段清轮 → 可插补充期 → 向后插新公示创建期 → 新 S1；冻结绑定于"存在未被 retract 的 preliminary"。

**32.23 stage 成员资格 = 锚点精确匹配**（2026-08-09，第三轮）。RoleAt 与收件箱一个口径：成员 = 该 (roleId, nodeId) 上锚点恰为该节点的授予；subtree coverage 只服务权限检查（canAt/管辖），不参与成员资格——~~收件箱 subtree `<@` join~~ 作废，改等值匹配；否则学院上 subtree 授予的"班长"从收件箱后门绕过"RoleAt 找不到误授"的承诺。自审冲突集扩为 {subject_id, 受审 revision.actor_id}，quorum 剔除同规则。

**32.24 floor 默认 null + min 聚合器**（2026-08-09，第三轮，两个真 bug）。~~ScoreGroup floor 默认 0~~ 作废：默认 null 不托底，仅品德/学业/文体大项显式 0（否则中间纯扣分子组的负值提前蒸发）；~~"同一事项只扣最高 = max 聚合"~~ 作废：负数域是 `min`（max 恰好选出扣得最少的），v1 聚合器为 sum/max/min/countTier，计算器另有 none（成绩异议题）。

**32.25 第三轮审计其余采纳汇总**（2026-08-09）。行政条目首轮链通则（item_revision.review_policy + 冻结 lineage 现场解析快照；administrative 题必须配救济链，preflight 校验）；二段式 preflight（Input → 冻结 → 算 → Output Validation → tie 裁决锚 score_run_id → 一次性物化 rows）；M2 最小 scorer 内核前移（fixed@1/sum@1/单层组/最小 Breakdown/provisional my-result，M4 只做扩展）；成绩异议题（evidence + none@1 + terminal-only，申诉期 scoped create）；lineId 确定性方案 + label 冻结快照；"重新路由在途条目"开关删除；normalizer id@version 入 claim 行；storage authorizer 补 subject（bound 四方可读、staged 仅上传者）；M9a 三条技术断言修正（敌意分配自证、golden replay 决定性、工件 hash 入 engine version）；correctedFinal 留触发条件；§18/§14/§23 术语清扫（Appeal → 复审轮）。

**32.26 publication 边界的绑定生命周期**（2026-08-09，第四轮）。~~"trigger='publication' 时 opens_publication_id 必填"~~作废（把武装时刻的约束写成了创建时约束）：创建时 NULL = 未武装态合法；schedulePreliminary 绑定并武装；未进入前可重绑（CANCELLED 释放）；actual 产生后永久不可改。M1 落 nullable 列无 FK，M5 补。

**32.27 ScoreRun 新鲜度门禁**（2026-08-09，第四轮；已由 §32.117 ①取代）。冻结输入到 SCHEDULED 之间 record/reopen/裁决/void 都合法发生，run 算完可能已过期：Output Validation 增新鲜度项（同一 manifest 收集器重算当前 hash 比对，不一致=过期 blocker，出路重跑；不建增量计数器）；schedulePreliminary 事务开头 CAS 复验。**SCHEDULED 前漂移=正常业务禁止预告；后漂移才归 §32.18 照发+CRITICAL**。"config_revision 落后→试算过期"泛化为全 manifest 判定。

**32.28 panel 交集与恢复路径**（2026-08-09，第四轮）。quorum stage 可行动集合 = 快照 panel ∩ 当前该 (roleId,nodeId) 精确锚点持有者；新任者不自动入旧 panel；已投票永久有效；可达性 = 有效票数 + panel 内仍具资格的未投票者。收件箱 SQL 分叉（single/any 等值、quorum 加 join panel）。恢复三路：恢复任职→巡检自愈、具资格成员 escalate、管理员 void。panel 重组不做（§27 触发条件）。

**32.29 谓词分裂 + retract 禁令**（2026-08-09，第四轮；撤回与取代的部分已由 §32.117 ③取代）。~~单一 effectivePublished~~作废：`wasReleased`（含 SUPERSEDED/RETRACTED，历史可读）与 `isEffective`（申诉锚定与冻结绑定）分裂；RETRACTED/SUPERSEDED 永远可读、永不再锚新申诉；状态表补 PUBLISHED→SUPERSEDED/RETRACTED 两转移；cancel/retract 分界=publish_at；**存在 isEffective final 后禁 retractPreliminary**（唯一出口 correctedFinal）。

**32.30 排除性锚定行**（2026-08-09，第四轮）。快照冻结时 {rejected, voided} 且曾正式提交的条目生成 `0.00, kind='excluded-evidence'` 行（provenance=受审 revision+终局事件），**完全不进任何聚合器输入**（min 扣分题不被 0 污染），行求和以 +0.00 保持；实时预览同渲染。从未提交的 draft 无行；cancelled_item_voided 条目不生成行（题级"已作废"行是锚）。**扩展（2026-09-25，裁决 #25，§32.91④）**：行政认定（`source ∈ {record, import}`）被撤销（voided，且不是随题作废）同样生成 `0.00` 的 excluded-evidence 锚定行——它从写入起就生效、计分、可申诉，撤回是账上的一个事实；该行带 `revoked: true`，界面标「已撤销，不计入成绩」，与被驳回的「未通过」分开，不显示成普通的得 0 分。

**修订（2026-09-26，「我的成绩」账表的界面措辞）**。同一种 excluded-evidence 行在账表上按它背后的条目分四种说法，金额列照旧写 0.00（灰色），不写成普通的得 0 分；判断依据是读者手里的条目本身，读者拿不到条目时不臆断发生过什么决定：

| 锚定行                                                | 行上的话（中文 / 英文）                        | 行旁标签 | 题下计数   |
| ----------------------------------------------------- | ---------------------------------------------- | -------- | ---------- |
| 被驳回（条目 `rejected`）                             | 未通过，不计入成绩 / Not approved; not counted | 未通过   | N 条未通过 |
| 提交后又被本人放弃（条目 `voided`，行不带 `revoked`） | 已放弃，不计入成绩 / Abandoned; not counted    | 已放弃   | N 条已放弃 |
| 被撤销的行政认定（行带 `revoked: true`）              | 已撤销，不计入成绩 / Revoked; not counted      | 已撤销   | N 条已撤销 |
| 读者拿不到该条申报（不在读者可读的申报里）            | 不计入成绩 / Not scored                        | 不计分   | N 条不计分 |

「退回」在产品里专指退回修改（待修改），所以被驳回写「未通过」而不写「已退回」；英文不用 Excluded，免得与参评人「移出名单」同词。题级的作废行（`item-voided`）不在此列：金额列写「—」，整行写「项目已停用，不计入成绩」，不展开，也不把作废前已终态的条目算作待处理。

**修订（2026-09-26，「我的成绩」账表与 §32.61 的卷面）**。一、账表按「我的申报」同一规则提起唯一的根分组（卷面）：卷面下的子分组是一级分组，编号 01、02……与「我的申报」一致，目录、手机胶囊条与构成条都以它们为单位；卷面直属的题目排在最前、不带分组带；卷面自己的封顶或托底行放在账末、总分之前。满分取卷面的封顶；卷面先不定满分时，由子分组可达上限之和给出（直属题目须都只能扣分），给不出就不印满分，也不印「/ 0」。构成条只在 2 至 8 个一级分组、且卷面直属题目都只能扣分时出现；各组合计超过卷面封顶时，按各组实际合计分配比例。仍存有多个根分组的旧批次照旧逐个作为一级分组显示。二、已关闭的账（批次已归档，或本人已移出名单）不对后续变化作承诺：未走到结论的申报写停在哪里（N 条未审结、N 条草稿未提交、N 条退回后未再提交等），只由管理员认定且没有记录的题写「未认定」，已归档时页首不再标「暂定」。三、无人申报的题若被阶段门挡住（`create` 为 blocked，原因是 no-active-phase、phase-closed、item-out-of-scope 或 participant-out-of-scope），第二行不写「未申报」：一个阶段都还没开始时写「暂未开放申报」，后面已没有阶段时写「申报已截止」，前后都有阶段时只写「目前不开放申报」。阶段时间表不带「哪个阶段开放申报」，第三种因此不说是未开还是已过；设计稿上「11 月 25 日开放申报」这样的开放日期需要服务端给出各阶段是否开放申报，是否做与如何做**待用户确认**，「目前不开放申报」这一中性说法同样**待用户确认**。

**修订（2026-09-26，「我的成绩」就地查看申报与实时标记）**。一、参评人在「我的成绩」点开一题，就在原处展开该题的全部申报：先列等本人处理的（待修改、待补充），再列审核中与草稿，最后是账上的行；每条写明状态、已计入的分数（未进账的写通过后可计入的分数）、最近一次动作与日期、审核意见摘要与附件数，超过 6 条时在原处继续展开，不再跳到「我的申报」。点一条在本页打开与「我的申报」同一个申报抽屉，提交、撤回、放弃、申诉与答复补件都在本页完成，可用与否照旧由服务端给出的能力决定；只有改写申报要用「我的申报」的填报表单，那个按钮写明去处（「去我的申报修改」「去我的申报继续填写」），不另弹确认。工作人员查看参评人成绩时照旧：展开的是账上的行，其余经页签切到申报记录。二、页首不再标「暂定」：账还在变化且实时连接已建立时标「实时更新」，连接断开超过片刻标「正在重连」，连接从未建立时不标；已关闭的账不标。总分变化时逐位过渡。三、已关闭的账上，展开列表里未走到结论的申报写停在哪里（未审结、退回后未再提交、未补充材料、草稿未提交），不写通过后可计入的分数，审核意见也不再用待办的颜色。四、「我的成绩」的文案不用「·」分隔。

**32.31 S1 后新立不利终局的复议权**（2026-08-09，第四轮，含审计未扫到的孪生案；已由 §32.87 ④与 §32.117 ②取代）。S1 后新录行政条目与复查撤销原通过，同属"申诉窗关闭后才出生的不利事实"——final 输入冻结前赋予受影响 participant 一次锚定该事实的复议轮（origin='appeal'，publication/line 可空，锚 revision+触发事件，每事实限一轮）；resubmit 在申诉处理期 ✓ 但 ResourcePolicy 收窄到该谓词；入口=条目卡/成绩页行按钮；S2 preflight 清账。

**32.32 origin 三值**（2026-08-09，第四轮）。`initial | appeal | reopen`；约束 appeal→participant、reopen→staff；驳回重提是 initial 新轮；审核整理期 reopen 不再硬穿 appeal 词汇。

**32.33 ItemRevision 消费不变量**（2026-08-09，第四轮）。payload 永远按自身 item_revision 的 form_config 解码（渲染/导出/打印/审核详情）；ScoreRun 按选定 scoring ItemRevision；保存新配置实测 {in_review, approved} 条目 current revision，消费不了拒绝并引导作废+替换；draft/rejected 经新表单重入。不建 schema 兼容引擎。

**32.35 batch scope 升级为节点集合，导入模式否决**（2026-08-09，用户提问后裁决）。~~"scope 为单一子树，v1 不做不连续多 scope"~~作废：scope = `batch_scope_nodes` 节点集合（"只许 1/2/3 班"= 三个节点），只存 node_id、路径实时解析，~~batch 上的 scope_node_id + scope_path 快照列~~取消——**scope 是人群的定义（intent），roster 是人群的事实**，要冻结的是后者。"改成导入模式"否决：导入后系统不再存人群定义，**新迁入检测失明**（转入生无行可 diff、无定义可判），而定义落库才使"新迁入 = 任一 scope 子树内 ∧ 类型匹配 ∧ 不在 roster"可计算，并承载管辖判定（manage reach 覆盖每个节点）与"你尚未被纳入"定向文案。node_id 刻意无外键：节点删除 → scope 完整性警告（diff 面板新类），生成与检测跳过，roster 靠 lineage 不受影响。校验：同租户、拒绝嵌套选择、集合非空；draft 可改 active 锁。范围外手工纳入与巡检 diff 计数留 §27。漂移检测 on-read 派生，不做每分钟扫描（漂移有请求驱动的天然发现路径且不阻塞在途）。三层冻结梯度成文：实时层（树结构、角色持有人）/批次层（roster：位置+谱系冻结）/轮层（链快照，管理员应用锚点变更也不动）——位置冻结、人员实时、类型冻结。

**32.36 模板分立为时间线与阶段预设两 kind**（2026-08-09，用户对 batch-admin 首版评审后裁决）。§14 的单一 PhaseTemplate 拆成同表两 kind：**timeline** = 完整阶段序列（原语义不变，应用 = 草稿期整体替换 + 复制 + source_template_id/version 溯源）；**phase** = 单阶段预设，只描述"一个阶段的名称与权限选项"（§14 早有伏笔："权限 profile 可直接套用模板段"），**不携带任何时间与 trigger 语义**（存储惯例：单条目、manual、时间全空，服务端 `phase-template-shape` 拒因把关），应用 = 编辑器内把名称与 profile 复制进目标行（客户端起点填充，无溯源——它不是计划的来源，只是打字的捷径）。两个选择器各查各的 kind（listTemplates ?kind=）；`fromTemplateId` 只接受 timeline（`template-not-a-timeline` 拒因）。**模板在任何一层都不是必经之路**：批次可从零逐个添加阶段、可套时间线、加完阶段后可再对单行套预设，三者独立。

**32.37 进行中批次允许向末尾追加阶段**（2026-08-10，用户实测踩陷阱后裁决）。~~引擎的 `insert-after-terminal` 拒因（"末位阶段之后不能再插"）~~删除：它是实现自造的位置规则，本文只裁决过"插入只能在当前阶段之后"（§14），且"末位 = 收尾"是纯位置推定——phaseKey 无语义标记，用户从未选择过收尾阶段。陷阱形态：单阶段计划激活并进入后，"当前"与"末位"重合，两条位置规则把可插位置挤成空集，计划永久冻结，本文钦点的工作流（插补充填报期 §9、插审核整理阶段 §十、retract 向后插公示创建期 §32.22）全部不可达。裁决：末尾追加合法；"收尾必须是人的决定"的落点是**归档 status 变更及其 gate**（必须已走到末位阶段、归档后只读），不是末位序号；"末阶段必须 manual"（`terminal-must-be-manual`）保持现作用域——模板与整计划评审（草稿保存/激活），增量插入不复检，搭建期计划暂以 scheduled 收尾无害（时钟触发后批次停在末阶段等人归档）。

**32.38 编辑模型与存储模型分离：段视图 + 共享边界**（2026-08-10，用户对时间线编辑器填写体验批评后裁决，两轮外部审计意见收敛）。存储模型（阶段只存入口、区间派生、下一阶段的 entry 即上一阶段的 end——空隙与重叠结构性不可表达）**保持不动**；错的是 s6 编辑器把它原样端给了管理员——想表达"填报期 9 月 5 日截止"必须去"审核期"里填"9 月 5 日开始"，想表达"审核期截止待定"必须心算出"创建一个手动开始的下一阶段"。裁决三条：① **编辑层以"段 + 共享边界"为规范**：段=阶段自身（名称、开放操作、范围），边界=同一个切换点，同时是上一段的结束与下一段的开始。**共享是编辑约束，不是显示约束**（首版把边界只渲染在两卡之间，导致读一个阶段的起止要上下找、且信息与控件交织）：每张段卡**并排显示自己的开始与结束**（外加持续时长与开放项数），两个单元格指向同一个切换点、同时高亮；编辑一律在右栏检查器里发生，左栏只读——检查器另有独立滚动，二十余条权限不再顶掉整个计划视图。词汇表用管理员语言四选一——定时 / 顺延 / 人工确认 / 随成绩公示（原 trigger 三态 × 时间两模式收敛为四种切换方式），"待定"由此消灭了跳脱思维。② **投影是纯函数、且是两层之间唯一通道**（src/client/plan-model.ts，往返恒等有测试钉死）：boundaryViewOf / withBoundary 双向翻译，编辑器永不直接触碰 entryTrigger/plannedEntryAt/entryOffset/estimatedEntryAt；不加 end_at 列，不产生双源真相。③ **草稿改为整线本地编辑、一次保存**：putPhases 本就是整案替换/外科 diff，前端此前"单段侧板逐个提交"是保存粒度与编辑粒度错位；现在增删段、改边界、改权限全部本地，粘性保存条一次提交，服务端 refusals 按 phaseId/index 下沉到对应段卡旁；进行中批次的锁定（已入口边界锁死、已有阶段切换方式不可变、只能在当前之后插入）画成不可改而非提交后才被拒。时间线模板仍是服务端整案应用（本地填充会丢 source_template_id 溯源，见 §14"应用=复制并记录"）；拖拽与按比例时间轴明确不做（时间形态混合 absolute/offset/manual/publication，不存在稳定的像素→时间映射），触发条件记 §27。

**32.39 编辑层规范收敛为"行三元组 + 结束规则"**（2026-08-10，用户提出单栏行式设计并附两份外部审计，逐条裁决后落地）。§32.38 的段视图保留但形态改单栏：**每行 = 阶段名 + [开始][时长][结束]**，三格中**只有"结束规则"是被编写的**，另两格是投影——首行的"开始"是全线唯一独立字段，其余行的"开始"= 上一行的"结束"（同一切换点，点任一格打开同一面板，面板开在两行之间）；"时长"仅当结束规则为"持续时长"时可编（此时它才是权威），否则是两端相减的算术。**结束规则四选一显式声明**（固定时间 / 持续时长 / 手动结束 / 随成绩公示），~~改时长即静默把 fixed 改写为 offset~~否决：**存的是承诺语义而非当前可算出的结果**——"9月6日截止"上游怎么动都不动（fixed），"申诉期 3 天"随发布时刻漂移（offset），二者业务含义不同，切换必须是显式动作。四规则 ↔ 存储映射（`plan-model.ts` 独家持有）：固定时间→下一阶段 scheduled+planned；持续时长→下一阶段 scheduled+entryOffset；手动结束→下一阶段 manual；随成绩公示→下一阶段 publication。**~~"缩短结束时间制造暂态空隙、要求插入新阶段"~~否决**（用户原设想）：空隙可表达则重叠亦可表达，草稿的非法状态空间翻倍且需两套消解动作，与存储层"空隙结构性不可表达"的哲学相悖；改为**常驻插入缝**（每两行之间，hover 显现"+ 在此插入阶段"），新阶段带 `[未设置]` 是**未完成的表单**而非非法结构。**~~保存按钮抖动/变 X/Sonner 报错~~否决**：抖动只能表达"有问题"不能表达"哪里有问题"，且与 prefers-reduced-motion 冲突；改为**错误锚定字段**——客户端便宜校验（名称空、定时结束未设时间）不发请求、展开出问题的那一行、该格红边、行内出句子、保存条改说"暂时无法保存：还有 N 项需要处理"。存储/engine/api/scheduler 依旧零改动。

**32.41 Phase 退回三职责：删除 offset / trigger / 公示绑定，排期形成连续前缀**（2026-08-11，用户提出后与审计定案，docs/archive/designs/phase-redesign.md 全文；其中「已排期阶段的结构冻结」已由 §32.123 ①修订）。Phase 只负责「批次当前处于什么业务状态、这个状态允许做什么、何时进入下一个状态」，不再充当所有领域事件的中央编排器。四条删除：① **`entry_offset` 整体移除**——没有「学校工作日历」这个一等领域对象，"+3 个工作日"只是看起来自动化，遇到国庆/寒暑假/调休必然错；法规上的"公示后 3 个工作日内申诉"记在业务配置里，本批次的实际截止由管理员排成明确 datetime。② **`entry_trigger` 移除**——`planned_entry_at != null` 即已排期、`null` 即待排期，没有第三种答案；"实际为什么进入"是事实记录（phase_events）不是配置。③ **`opens_publication_id` 与 publication trigger 移除**——语义方向反了：真实世界是"公示生效 → 系统因此进入申诉阶段"，不是"申诉阶段等一个 publication 打开自己"；将来由 Publication 侧可选地指向目标 Phase（`PhaseScheduling` capability，ownership metadata 存在排期记录里，Batch Core 不认识 Publication），Publication 的可读性归 Publication 自己，Phase 只管当前允许什么动作。④ **`estimated_entry_at` 移除**，改为 **`description`**（阶段说明，纯文本，面向管理员与参与者，驱动任何逻辑均否）。**核心不变量（连续排期前缀）**：任意时刻计划都是「已进入前缀 + 已排期前缀 + 未排期后缀」；只能给第一个未排期阶段排期（`schedule-out-of-order`），只能从最后一个已排期阶段收回（`unschedule-not-from-tail`），已排期阶段的结构冻结（`scheduled-phase-immutable`），未排期后缀可自由增删改序。**"结束时间"彻底离开模型**：`endOf(phase[i]) = startOf(phase[i+1])` 只是展示投影，不可编辑，前端的 duration/end 互推编辑器整体删除。**模板**：阶段模板只存名称/说明/开放操作，时间线模板只存有序的阶段序列；应用 = **追加到计划末尾**（不再整体替换、不碰已有阶段），文案从"应用时间线模板"改为"从模板添加"。**激活不再校验时间**：结构齐备即可激活，排期在激活之后逐个进行；`current_phase_id` 为空的批次对参与者不可见（归档后的可见性另由 history policy 决定，不用 `currentPhase == null` 永久裁决）。API 新增 `PUT /assessment/batches/{batchId}/phases/{phaseId}/schedule`（幂等子资源，`plannedEntryAt: iso | null`），`putPhases` 收敛为纯结构写。~~`phase_schedules` 独立表与 owner metadata~~ 留待 Publication 插件落地时一并建（数据层冻结规则：复杂度必须由已发生的问题证明其存在，当前没有任何外部 owner）。

**32.34 第四轮其余采纳汇总**（2026-08-09）。排名两口径（ties 仅在要求物化 rank 时 blocker、S1 默认 rank NULL；partition 祖先查冻结 lineage 禁查 live）；retire 历史引用语义（禁新增引用+入口隐藏，已引用读取永久有效，物理删除非 v1）；时间语义统一（锚的语义时刻一旦确定即可物化——SCHEDULED 的 publish_at 在 schedule 时确定；公示边界 SCHEDULED 前是 guard 里程碑、后转承诺型）；**source/actor 全部服务端推导**（安全不变量，客户端永不提交 source）；残留清扫（§6/§9 提示语/§20 依赖与模块表/§22 revisions 仅本人/§24 scoped 措辞/M5 两段式措辞/(roleId,nodeId) 去重）；作废条目终态 voided(reason=item_voided)；巡检 quorum 按可达性公式。

**32.42 导航收敛为四个二级入口,批次分区改子路由**(2026-08-11,用户提出后与审计定案,§23 全文)。左侧一级只有「综合测评」,二级四个:**测评管理**(批次管理 / 阶段模板 / 时间线模板)、**填报管理**、**审核工作台**、**我的测评**(我的填报 / 结果公示 / 我的申诉),二级带图标、三级是纯链接。三条命名裁决:①「审核工作台」而非「审核工作」;②**普通审核与申诉审核合并为一个入口**,顶部筛选区分,页面结构统一、业务类型只决定可用动作;③「填报管理」(我负责范围内大家填得怎么样)与批次内「参评人员」(哪些人属于这个批次)是两件事,不得混。**公示管理不进左侧**——它天然属于某个批次,从批次内进入。**批次分区改 path 子路由**:~~`?batch=<id>` + Tabs 本地 state~~作废,改为 `/assessment/batches/:batchId/{overview,phases,participants,publications,settings}`,裸 id 重定向到第一个分区(overview 未建前为 phases);分区是批次的子资源页面,不是「Tab 状态写进 URL」。**URL 分工**:path = 我在哪个资源/功能里,query = 我怎么看这个资源(搜索、筛选、排序、分页,以及跨入口跳转带的 `?batch=`);**编辑模式、排期对话框、开放操作抽屉不进 URL**——未提交的本地事务,刷新后草稿已不在,恢复一个 `editing=true` 毫无意义。**不预留占位入口**:未建的页面不声明导航项,一条通向空页的链接比没有链接更糟;新页面落地时再各自向对应导航位与批次子路由贡献。

**32.43 批次生命周期简化:删除"激活"动作,首次排期即承诺,归档可凭事由重新开启**(2026-08-11,用户提问后与审计定案)。新 Phase 模型落地后,独立的「激活批次」已然多余——**它承担的校验与冻结语义整体并入「首次排期」**:给第一个阶段排期(或直接「立即开始」)时,同一事务里校验人员类型非空、计划非空,冻结 roster,批次转 `active`。管理员的心智因此从「先激活、再排期」两步收敛为一句「我把这个批次安排在 9 月 1 日开始」。**产品语言里删除"激活/未激活"**:`active` 作为存储值保留(不做无谓迁移),但中文一律说 **草稿 / 待开始 / 进行中 / 已归档**——"激活"是账号与许可证的词,不是综测批次的词;**「待开始」是派生态**(`active` 且 `current_phase_id is null`),不占数据库状态位。**可逆性边界三条**:① **取消首阶段排期 = 回草稿**(前提:任何 phase 都未曾 `actual_entry_at`),并丢弃尚未兑现的 roster 快照——不提供通用的"禁用"动作,真正的业务操作是"取消排期";② **任一 phase 曾实际进入,批次永不回草稿**(已产生历史事实);③ **删除只针对从未开始的草稿**——阶段、名称、说明、权限、套过的模板都只是配置,删掉不留垃圾历史;已跑过的一律归档而非删除。~~"有没有用户访问过"作为删除判据~~否决:访问不是可靠的领域事实(管理员预览/API GET/bot/加载失败/缓存都算吗),判据是**有没有产生业务事实**;何况没有当前阶段的批次对普通用户本就不可见。**归档 = 为末阶段划下终点**:`Phase[i] = [actual(i), actual(i+1))`,末阶段没有后继,所以 `[actual(last), archivedAt)` —— 因此**只有末阶段"已实际进入"才允许归档**(不是"已排期"),`archived_at` 由此成为区间的右端点而非一个可置空的旗标。**归档后可"重新开启"而非"取消归档"**:后者会诱导实现成 `archived_at = null`,从而抹掉"批次曾关闭两周"这段真实历史,并让末阶段被解释成一直运行至今;所以它是**一次新的生命周期事件**——新建 `batch_lifecycle_events(kind archived|reopened, occurred_at, actor_id, reason)`,append-only、无 actor 外键(记录活得比账号久),`reopened` 的 reason 由数据库 check 强制非空。**重新开启不复活旧阶段**:一律在时间线末尾**追加新阶段**(如"补充填报期"),与"阶段只向前追加"的模型一致,审计上也说得清"第一次填报与补充填报不是同一个业务时期";**重新开启不使旧结果失效**——旧公示与旧 ScoreRun 是当时真实发布过的历史版本,新流程可能产出修正版,但绝不回滚。**缓建**(触发条件记 §27):`BatchArchiveGuard` / `BatchReopenGuard` 贡献点(Publication「仍有待处理公示」、Appeal「仍有未结束申诉」各自贡献拒因,Core 聚合)——现在没有任何插件能贡献,按数据层冻结规则不做预防性建设;归档/重开的**当前**判据只有 Core 自己的那几条。API:`PUT /assessment/batches/{batchId}/status` 收敛为「归档」与「重新开启」两种载荷(后者必带 reason 与新阶段),新增 `DELETE /assessment/batches/{batchId}`;~~`PUT .../status {status:'active'}` 作为"激活"~~不再存在。

**32.44 壳按停留时长分成两个:应用壳与工作区壳**(2026-08-12,用户与审计长谈后定案,docs/archive/designs/assessment-ui-redesign.md 全文;§23.1 为结论)。~~单一 `admin-shell/v1` + 一根常驻左侧栏~~作废。它把两个不同的问题塞进同一根栏:「产品有哪些应用」与「我正在做的这件事能做什么」;后果是学生一路背着一根自己打不开任何页面的空侧栏,而管理员的批次功能与全局功能挤在同一层级里互相抢位置。改为按**停留时长**分:①**`app-shell/v1`**——顶部一排应用(测评 / 工作台 / 资源库 / 组织与权限),下面一行是当前应用的分区(小字横排,只在多于一个时出现),**没有常驻侧边栏**:三四个页面的应用不值得为它常年占一列;②**`workspace-shell/v1`**——同一排应用不动,下面是上下文栏(正在操作哪个批次)与导航栏(对它能做什么),进入批次才出现、离开就消失。三层职责因此不重叠:顶栏 = 我在哪个应用,上下文栏 = 我在操作哪个对象,导航栏 = 这个对象能做什么。**契约改名**:`admin-shell/v1` → `app-shell/v1`(连同它的 collection 与 slot 键)——学生读自己的成绩与管理员改配置在同一个壳里,叫 admin 是在悄悄替产品决定它是给谁用的。**两条新机制**(ui-composition.md 同步扩展):① workspace 导航条目的 path 带参数,由壳用当前路由的 params 填充,**填不出来的条目不渲染**(宁可缺,不可指向字面量 `:batchId`);② 上下文栏是 slot `workspace-shell/context`(cardinality one),壳不认识批次,由知道的插件贡献组件、组件自己从路由读参数。导航解析随之从「只认 primaryNavigation」推广为认 `navigationCollections` 列出的每一个导航面。**IA 定案**:四个应用;「资源库」取代「配置中心」(政策、题型、模板是可下放权限的业务资产,不是系统配置),「组织与权限」独立(平台身份与授权基础设施);真正的系统设置进头像菜单,不占一级 Tab。**URL 随之搬家**:`/admin/org|users|user-types|roles` → `/organization/tree|users|user-types|roles`。**页面宽度分三档**(`PageContainer`:default / wide / full),壳不替页面决定宽度。**未建的一律不建入口**:工作台、资源库、批次概览 / 公示管理 / 批次设置、个人与工作两组导航都只写在本文档里,等页面落地再各自贡献——一条通向空页的链接比没有链接更糟(§32.42 同则)。

**32.45 批次授权 = 接受边界:RBAC 通用资源范围 + 批次 Access Baseline**(2026-08-12,组织变更的处理方式见 §32.124;用户与审计定案,docs/archive/designs/batch-redesign.md 全文;取代同日早些时候的 direct-grant 草案)。**不做「批次角色」**:角色与角色分配始终是租户/组织层的通用 RBAC 概念,批次只维护自己「接受过什么」。三条链路:①**RBAC 增加通用资源范围**——`role_grants` 加 `resource_namespace/type/id` + `valid_from/valid_until/revoked_at`,插件可把一次分配限定在某个不透明对象(`assessment / batch / <uuid>`)上;RBAC **不认识批次**,没有 batchId 外键、没有 assessment 代码;**带资源范围的分配不参与任何通用判定**(`held` CTE 里 `resource_id is null`),否则「某批次的临时审核员」会变成全租户审核员;分配的 scope 不可原地修改(改 = 撤销 + 新建),否则把「2024级」改成「软件学院」会让旧批次静默扩权。②**Assessment 建 Access Baseline 三表**:`batch_access_sources`(接受了哪条分配,origin inherited|explicit)、`batch_access_source_permissions`(接受时的权限上限,一行一码)、`batch_access_denies`(**subject 级**,不是 source 级——一个人同时是辅导员与年级负责人时,管理员点「禁用审核」的预期就是两条来源都禁用)。③**有效权限**:`(分配当前仍携带的 ∩ 批次接受过的) − 批次 deny`,再 `∪ 花名册赋予参评人的`,再对 `PHASE_GATED` 的码 `∩ 当前阶段开放集`,最后过资源守卫。由此得到本轮最重要的安全性质:**租户收权实时生效,扩权必须显式同步**——撤角色、撤分配、撤权限立刻在所有批次生效;给角色新增权限、给人新分配角色,都**不会**进入已存在的批次,必须在批次里点「同步组织权限」并确认(preview 分三段:新增人员 / 新增权限 / 已失效——已失效只是告知,它早已生效)。**~~batch_direct_grants~~ 不做**:临时工作人员就是一条**限定在本批次的普通 RBAC 分配**,创建时同事务写入 baseline(origin=explicit)并快照当时的权限上限——即使是临时分配也要过接受边界,否则日后有人给共享的「审核员」角色加了公示管理,这个临时人员会突然获得。**委派防提权**:只能授出自己在该节点上持有的权限(`canAt`)、只能在自己管得到的节点上授权,且角色携带的权限必须**全部**属于批次可委派集合(`STAFF_CODES`),否则整条角色不可用——不静默丢弃越权的那几条。**物化时机整体提前到创建批次**(取代 §32.43 的「首次排期时冻结名单」):创建的同一个事务里生成花名册与 baseline,失败则整个批次不存在;草稿期两者都可检查,改动 scope 或人员类型则**重新绘制**;首次排期只做校验与状态推进,「立即开始」因此不再顺手初始化任何东西。**参评人不进 RBAC**:五百人乘五个权限就是两千五百行在重复同一件事,参评能力来自「在花名册里 + 人员类型」,同样受 PhaseGate 约束。词汇上批次内**不出现「角色」**:批次说的是「人员权限」与「接受」。

**32.46 参评人的操作不是 RBAC 权限**(2026-08-12,用户提出「角色设置里还能勾 entry.create,但勾了也没用」,长谈后定案)。~~给用户类型加权限表 `user_type_permissions`~~否决,~~把租户管理员从角色搬到用户类型~~否决:用户类型说的是「这个人是什么人」(学生/老师/临时用户),角色说的是「组织额外委托他承担什么职责」(租户管理员/辅导员/审核员/年级负责人/专业负责人/班长/学委),两者都不该再长出第三套权限聚合器;「管理员」显然是职责不是人的类型,一旦搬进类型,「某老师临时当管理员」「管理员还是不是老师」立刻无解。真正的病因是**把参评人自己的业务能力建模成了 RBAC 权限来源**:`assessment.entry.create` 挂在目录里,于是角色编辑器把它列出来、`setRolePermissions` 允许勾上、租户管理员按 `permission_mode='all-active'` 定义还自动持有——而 `authorizeEntryAction` 对这些码**根本不查角色**,只查「你在不在这个批次的花名册里」。同一个码被 RBAC 宣称「可以授予」,业务层却不承认这种授予来源,这是模型里的两种语义在打架。**裁决:这五个码离开 RBAC 目录**(`entry.create/edit/submit/withdraw`、`result.view-self`),改名 `PARTICIPANT_ACTION_CODES`,`Access.permissions` 不再收它们;角色编辑器因此自然不再列出(它本来就只渲染 `listPermissions()` 的目录),服务端 `setRolePermissions` 也自然拒绝——**不是前端藏起来而 API 仍可偷偷授予**。~~给 `PermissionDefinition` 加 `roleAssignable: false`~~否决:为五个码去污染整个 RBAC 契约,还要顺带处理 all-active、`hasPermission`、`getProfile`、角色完整性检查,不划算。**`PHASE_GATED_CODES` 原样保留**(横跨两类):阶段开关表达的是「此刻开放哪些操作」,与资格来源正交;阶段永远只能**关闭或开放一个主体本来就有资格做的动作,不能凭空赋权**——审核阶段写 `review.process` 不等于全租户都能审核。因此最终关系是 `有效动作 = (参评资格 ∪ 工作人员职责) ∩ 阶段开放集 ∩ 资源守卫`,与「并集后再与阶段求交」的直觉一致,只是参评那一半不再来自一个人为造出来的「学生角色」——五千名学生可以一个 RoleAssignment 都没有,系统照常运转。**拒因分层同步改名**:`ActionDecision.layer` 的 `'rbac'` → `'authority'`,参评人不在名单返回 `not-participant`,工作人员无权返回 `permission-not-held`——把花名册失败伪装成 RBAC 拒绝,会让读它的人去找一条永远不会存在的授权。**数据残留必须清**:迁移 `20260811225407_drop-participant-action-permissions.sql` 删掉 `role_permissions` 里引用这五个码的行与 `permissions` 里的码本身——留着不只是脏数据,`permission_mode='all-active'` 的租户管理员**按定义持有目录里的每一条**,不删就等于它仍在授权;附升级测试(建旧库形态、角色勾上该码、跑迁移、断言只剩该留的)。**产品语言**:`permissionProfile` 字段名与 DTO 暂不改(改名要动 migration/API/前端/测试而没有收益),但界面上说「开放操作」而非「权限」。

**32.47 移出不删数据;重新加入是同一段成员关系的恢复**(2026-08-12,用户提出「重新移入是否要清空数据」并附方案,采纳)。移出只是「这个人当前不再参与本批次」,不等于「这个人从未参与过」;把「移出」和「清数据」绑在一起,会让临时排除、误操作修正、等材料确认这些完全正常的动作变成不可逆。所以移出只做一件事:`batch_participants.status` 转 `excluded` 并记 `excluded_at / excluded_by / exclusion_reason`,条目、修订、审核、计分、公示一律原样保留(**修订 2026-09-25,§32.88**:移出事务内同时终结其条目上的在途审核轮、关闭开放补件,首轮条目回到草稿、申诉与复查轮的条目回到原结论;业务事实仍不删除);参评资格随之失效,他不能再新增或提交,但历史可查可审计。**重新加入恢复的是同一行**,不是新建一行——原实现只跳过 `status='active'` 的人,于是重新加入会撞上 `(tenant, batch, user)` 唯一索引直接失败;现在走 `on conflict ... do update ... where status <> 'active'`,同时把锚点快照刷新为此刻所在(重新接纳也是接纳,本轮从此刻起为他所站的位置负责)。**「重新开始填报」暂不实现**:它的正确语义是把旧条目作废/封存(voided/superseded,注明「参评人重新加入后重新填报」)而**不是 DELETE**,且要按数据成熟度分级——仅草稿可直接重来;已提交未终局须管理员操作并填写理由;已审核/已计分/已进入公示不提供普通重来,只能走撤销决定、补充填报、重开阶段等正式流程;已归档更不能清。条目表尚未落地(M3),现在建这套作废机制是为一张不存在的表建仓库。落地时的不变量先写在这里:**成员关系可以失效与恢复,业务事实不可物理抹除;所谓「重置」只能产生新的当前状态,不能删除旧状态**。UI 侧现在的承诺与此一致:移出前确认框明说「已填报的内容全部保留,日后可以重新加入」(**修订 2026-09-25,§32.88**:确认框同时说明进行中的审核会被终止)。
**32.48 失效是一次可以放下的消息,不是一条永久告示**(2026-08-12,其中「接受任一变更时一并清除全部失效记录」已由 §32.124 ③修订;用户报「组织侧撤销后,页面提示永远关不掉,模态框里也选不中」,当场定案)。批次接受边界记的是「本批次同意从这条分配里拿多少」(`batch_access_source_permissions` 的天花板);组织侧撤销后,有效权限按 `分配当前仍携带 ∩ 已接受` 立刻归零——**撤销确实早已生效**,但那张记着已经不存在的码的天花板还在,于是每次比对都重新算出一条 `lapsed`,提示条永远亮着,而它按设计又不可勾选(批准一件已经发生且不由自己决定的事是假的)。**裁决:同步操作顺手收回失效的天花板**——`applyAccessSync` 在同一个事务里删掉 lapsed 那几行 `batch_access_source_permissions`,天花板空掉的 source 行随之删除,返回 `{merged, cleared}`。这既让提示可以被放下,也让数据说真话:天花板留着意味着**日后组织侧把同一条权限再发回来时会不经确认自动流入**,而批次当初同意的是一条此后被收回的授权,再发一次是新的消息,应当重新确认——正是接受边界存在的理由。UI 上,当比对里只剩失效项时,模态框的主按钮从「接受变更」变成「清除失效记录」(空 accept 提交),toast 说「已清除失效记录」;既有待确认项时,收回是接受动作的附带效果,不额外问。回归测试断言同步后 `previewAccessSync` 的 `lapsedTotal` 归零。

**32.49 批次工作区侧栏的目标结构**(2026-08-12,用户给定,直接采纳)。批次内的侧栏按**读者的身份问的问题**分三段,而不是按功能模块分:

```
概览                    (不属于任何分段,batch 打开即落在这里)
个人   我的填报 / 结果公示 / 我的申诉
工作   填报进度 / 审核工作
管理   阶段安排 / 参评名单 / 人员权限 / 公示管理 / 批次设置
```

分段标题是**小字一级标题**(不可点击、不可折叠),条目是**带 icon 的二级标题**;暂不设三级标题,层级需求出现时再议。「概览」不进分段:它是批次打开时的落点,参评人、审核员与管理员都从这里进入,归入任何一段都会对另外两类人说错话。

**已实现的只有「概览」与「管理」段的四项**(阶段安排 `calendar-clock`、参评名单 `users`、人员权限 `shield-check`、批次设置 `settings`,概览 `layout-dashboard`);「个人」「工作」两段与「公示管理」尚无页面,**不预留空分段、不放占位条目** —— 空分段在 WorkspaceShell 里本来就会被过滤掉,占位条目则是对读者承诺一个不存在的地方。上表是这些页面落地时的归属表,不是当前界面。

icon 走**名字而不是组件**:导航条目声明 `icon: '<name>'`(契约里早有此字段,此前无人渲染),名字由 `@qualy/ui/named-icon` 解析成 lucide 组件,未知名字画不出东西但条目照常可用。理由与 manifest 是数据这件事一致:条目要能在浏览器加载任何插件代码之前被画出来,而且整条侧栏应当是同一套图形,而不是各插件各自依赖的图标库的拼盘。

**32.50 流程的三种露出:概览一份完整只读时间线,业务页一条上下文,管理页一份可编辑计划**(2026-08-12,用户给定方案,采纳;概览和业务页的呈现已由 §32.128 取代)。同一份阶段计划在三个地方以三种密度出现,职责不重叠:①**概览**——完整、只读、面向所有身份的业务时间线,位置在批次基本信息之后、统计卡片之前;②**阶段安排**——完整且可管理的计划(既有页面);③**其余业务页**(我的填报/审核工作/结果公示…)——顶部一条很薄的**阶段上下文条**,只回答「我此刻为什么能/不能做这件事」:当前阶段 + 本阶段何时让位 + 剩余时间 + 一个「查看完整流程」。业务页**不重复整条时间线**,完整流程按需从侧板打开。

**只读处不出现管理词汇**:没有排期的阶段就只显示名字,不写「未排期」;不出现 external owner、锁定、模板来源之类的字眼——那些是说给安排阶段的人听的,写在参评人面前只会让他去找一个不属于他的操作。「本阶段何时结束」取**下一阶段的开始时刻**(领域里阶段没有独立的结束时间,见 §7),因此最后一个阶段只说「进行中」。

**响应式是两种呈现而不是一种呈现转向**:≥1024px 主内容 + 右侧约 19rem 的**纵向时间线**(`sticky`,自身可滚动,阶段再多也不撑高页面);<1024px 改为顶部**横向 compact 时间线**(`overflow-x-auto` + `snap`,首屏自动把当前阶段滚到视口中央,当前节点更宽并带关键时间,其余只有名字与状态点)。断点按**布局能力**切(两栏还放不放得下),不按设备类型,iPad 竖屏因此走横向那一套。桌面的纵向条与手机的横向条是两个组件(`BatchFlow` / `BatchFlowStrip`),不是同一个组件旋转方向——前者信息完整、后者以当前阶段为中心。

**「查看完整流程」用 Sheet 不引入 Drawer**:交互形态与用户设想一致(桌面右侧拉出、手机底部弹出,均为临时查看而非常驻第三栏),但仓库已有基于 radix Dialog 的 Sheet 且支持 `side`,vaul 的 Drawer 只多买到拖拽关闭与顶部握把,代价是为一个面板引入第二套遮罩与焦点栈。要那个手感时再单独裁决。

**页面命名用「概览」而非「总览」**:这一页回答「此刻怎么样、我能做什么」,是一眼可读的当下切片;「总览」听起来像把全部内容汇总在一处,与它旁边就有「阶段安排」「参评名单」等分页的事实相矛盾。

**32.51 `entry_note`:阶段在等什么,只在它还没有时间的时候说**(2026-08-12,用户提出,采纳)。`batch_phases` 新增 `entry_note varchar(200) not null default ''`(迁移 `20260812123827_phase-entry-note.sql`),与既有的 `description` 分工不同:`description` 是「这个阶段是干什么的」,任何时候都成立;`entry_note` 是「为什么它现在还没有时间」(如「待学院审批名单后确定」),**一旦这个阶段被排上时间,后端就不再下发它**(`deriveTimeline` 里 `entry.kind === 'pending'` 才带上)——时间本身已经回答了那个问题,继续显示会让计划在解释一个它已经做完的决定。编辑入口在阶段详情面板(名称、用途之下),提示语明说「在本阶段确定时间之前,所有人都会看到这句话」。引擎侧新增 `note-entry` 编辑动作,与 `describe` 一样永远可编辑。

**只读时间线的呈现**(承 §32.50):纵向条目铺满右栏(名称一行、时间或等待说明一行,当前阶段有底色),节点悬停用 HoverCard 展示详情(状态、时刻、用途说明);移动端不再是一排卡片,而是**同一条时间线转 90°**——横线穿过节点标记,名字在标记下方居中,只有当前阶段多一行时间,横向滚动并 snap,首屏自动把当前阶段滚到中央。两端是同一套画法(线 + 标记 + 文字),不是两种控件。

**32.52 M1 收口的安全加固**(2026-08-13,外部源码审计逐条提出,全部采纳)。六处授权/生命周期缺口在 M1 收口时修掉,均补敌意回归测试:

① **参评资格只由 active 成员关系构成**。`participantByUser` 改名 `activeParticipantByUser` 并只返回 `status='active'` 的行:被移出的人在阶段开放 `entry.*` 时仍被权威层放行,与 §32.47「移出即失去参评资格、历史数据保留」直接冲突。历史查询是花名册的事,不是授权的事。

② **`createScopedAssignment` 执行与普通授权一致的结构性不变量**。资源范围只说明「授权在哪儿生效」,不改变「谁可以持有这个角色」:此前它只检查角色存在且 active,于是绕过 UI 直接调 `addStaff` 可以把「只允许老师」的角色给学生、把「只允许班级」的角色挂到年级、使用 owner 已下架(`assignable=false`)的角色。判定复用 grants 模块的 `eligible`(经 `assertEligible` 暴露),Assessment 继续负责「这个批次是否允许委派该角色」与「调用人是否有权委派到该范围」。

③ **归档关闭闸门,并且不会被重开复活**。`gateView` 从「draft 无闸门、archived 仍用末阶段 profile」改为**只有 active 批次有生效阶段**;归档同时把 `current_phase_id` 置空;为未来日期重开的批次,在新阶段真正进入前处于「阶段之间」——由 `lastArchivedAt` 与阶段的生效时刻比较判定,因为重开会保留归档前所有阶段的 actual 时刻,单看计划仍会算出旧阶段。重开新建的阶段现在走 `reviewInsertion` 与「计划时间必须在未来」的校验,不再直接 INSERT。

④ **批次可见性拆成三条独立路径**。原先一条谓词里「不存在超出我管辖范围的 active 参评人」对空花名册恒真,于是任何登录用户都能看到并被投影为 `manageable` 的空草稿批次;现在管理路径先要求调用人在该权限上确有权威(`tenantWide || anchors.length > 0`)。工作人员路径改为 join `role_grants` 复核授权仍然有效(未撤销、未过期)——接受记录按设计比分配活得久(§32.48),但读取权不该。参评人路径要求批次 active **且已真正进入某个阶段**:日程上写了日期不等于这一轮开始了。

⑤ **草稿期的花名册可以管理**。§32.45 把名单前移到创建批次的同一个事务,正是为了让人在首次排期前核对;而 guard 仍停留在旧模型「draft 无花名册」,导致创建出来的草稿只能看不能改,导入 0 人的批次除了删除没有出路。现在 draft 与 active 都允许,archived 只读(SCHEDULED 冻结留给 M5)。

⑥ **成员关系历史落表**。`batch_participant_events`(append-only,`included|excluded|readmitted` + actor + reason + occurredAt)记录进出;参评行本身仍是当前状态的唯一真相,不搞事件溯源。同时把「恢复」收敛到唯一的接纳路径:`setParticipantStatus(active)` 现在走 `insertParticipants` 的 upsert,与「添加人员」一样刷新锚点与用户类型快照(重新接纳也是接纳),不能被接纳的人(停用、无站位)不予恢复。

另有两处按 §32.14 与 §32.50 归位:`assessment.entry.resubmit` 从 RBAC 目录与 `STAFF_CODES` 移入 `PARTICIPANT_ACTION_CODES`(申请复议是参评人的动作,工作人员主动复查走 `review.reopen`);`deriveTimeline` 接受「是否在服务中」,归档的批次不再把末阶段标成 current。

**未纳入本轮**:`authorizeEntryAction` 的资源策略仍是空槽,这在 M1 是允许的(还没有 Entry);进入 M2 的第一件事是接上归属、Entry 状态与工作人员的组织范围——`entry.record/proxy` 必须校验目标参评人的冻结锚点落在提供该权限的分配范围内,否则「有 A 班权限的人可以操作 B 班学生」。

**32.53 M1 收口第二轮:管理边界与语义状态**(2026-08-13,第二次源码审计提出,全部采纳)。

① **批次拥有自己的管理边界**(`batch_management_anchors`,创建时从初始组织选择冻结)。上一轮只堵住了「完全没有 `assessment.batch.manage` 的人能看到空批次」,漏了**跨组织接管**:`withinReach` 与 `requireRosterReach` 在花名册为空时都退化成「在任意地方持有该权限」(`hasPermission` 的语义就是 tenantWide 或至少一个 anchor),于是 B 学院管理员可以拿走 A 学院的空草稿并往里加自己的人;全员被移出后同样复现。**不恢复 participant scope**(那会重造双重真相):锚点只回答「这一轮归谁管」,花名册仍是参与者的唯一真相;授权要求调用人**同时**覆盖管理锚点与当前花名册。迁移带数据步骤,从 `roster_imports` 里最早那条导入的 `org_node_ids` 回填(已删除的节点跳过——边界要对活节点判定,引用一个不存在的单位会把整轮锁死给所有人)。两者皆空的旧批次(理论上不存在)退回原来的「持有权限即可」,并在代码里写明这是历史形态的兜底。

② **一个语义状态,三处共用**。`effectivePhaseIndex(tenant, batch, plan, now)` 返回「当前阶段序号或 null」,gate、时间线与可见性都读它:draft 未开始、archived 已结束、为未来日期重开的批次在新阶段到达前**处于阶段之间**。相应地 `deriveTimeline` 的第三个参数从 boolean 改为 `number | null`——上一轮传 `running=false` 会把「下周才开始的新阶段」也标成 `ended`,而它显然还没发生;现在 null 表示「无当前」,已进入的算 ended、其余算 future。**参评人可见性改按时钟判定**(`coalesce(actual_entry_at, planned_entry_at) <= now()`~~,且晚于最近一次归档~~;修订 2026-09-25,§32.91⑤(裁决 #27):任一阶段已按时钟开始即可见,重新开启后等待新阶段时参评人照旧可读),不再读 `current_phase_id` 投影:投影由扫描器物化,09:00 到点而扫描器未跑的窗口里,阶段动作在语义上已经开放而批次却不可见,这正违反 M1 自己「物化延迟不改变 effectivePhase 语义」的不变量。**归档不再等于不可见**:归档是停止工作,不是收回「你参加过」——参评人对已归档批次保留读权(§18 要求多年后仍可还原历史)。

③ **`assessment.entry.resubmit` 的升级迁移补齐**(`20260812183000_drop-resubmit-permission.sql`)。它比其他参评动作晚一版离开 RBAC 目录,而 `20260811225407` 不含它;已提交的迁移不改,新增一条前向迁移,连同 `role_permissions`、`permissions`、以及批次已接受的 `batch_access_source_permissions` / `batch_access_denies` 一并清理。补「从上一形态升级」的测试(建旧库形态 → 跑迁移 → 断言四张表都干净)。

④ **工作人员的可见性即工作人员的权威**。`isStaff` 改为复用与 `BatchAuthority` 相同的算术:分配仍然有效(未撤销、未过期)、角色仍 active、**接受的天花板与角色当前携带的权限仍有交集**、且未被批次 deny。此前只检查「分配看起来还活着」,于是角色被摘光权限的人仍能读取批次元数据与时间线。

⑤ **scoped assignment 进入与普通授权相同的临界区**。上一轮补的 `assertEligible` 堵住了绕过,但检查与 INSERT 分处两次调用,理论上可与「停用角色 / 改 eligibility / 改用户类型」并发交错。现在整段收进 grants 模块的 `scoped()`,由同一个 `write()`(先锁租户再检查再写)串行化,与 `grant()` 同一条路。

回归测试:A/B 两个年级管理员争抢空批次(看不到、开不了、加不了人,本人可以);到点未物化时参评人可见且与 gate 一致;归档后参评人仍可读历史;未来日期重开的时间线是「旧 ended + 新 future + 无 current」;角色被摘光权限或被停用后工作人员失去可见性、恢复后回来。

**32.54 M1.1:接纳的唯一路径与两处一致性**(2026-08-13,第三份审计;其中三条已由 §32.53 覆盖,此处记未覆盖的部分)。

① **重新加入必须重新校验接纳者此刻的范围**(P0)。`addParticipants` 一直是对的(读当前站位 → `canAt(MANAGE, 站位)`),但 `setParticipantStatus(active)` 直接调 `insertParticipants`,而后者会从 `users.primary_org_node_id` 重新取位置并刷新冻结锚点——于是「A 班管理员移出某学生 → 学生转到 B 班 → A 班管理员点恢复」会把该学生按 B 班锚点重新接纳,而 A 班管理员对 B 班没有任何权限。**裁决:接纳只有一条路径** `admit(tenantId, batchId, userIds, as, reason?)`:逐人读当前站位、校验 enabled 与 `canAt`、写入、记事件,添加与恢复共用。并且**把授权过的位置写进 SQL**:`insertParticipants` 现在按 `(user_id, node_id)` 对 join `unnest(...)`,人若在检查与写入之间被移走,那一行根本不会落库——这也顺带关掉了审计指出的 check-then-use 窗口(锁批次锁不住 users 表)。

② **列表与详情必须给出同一个时间线状态**。`Assessment.timeline` 已按 §32.53 用 `effectivePhaseIndex`,而 `listBatches` 当时仍按 `row.status === 'active'` 传参,于是「归档后重开、新阶段排在下周」的批次在详情里是「旧 ended + 新 future」,在列表里旧阶段却仍是 current;草稿有计划时列表还会把它们标成 ended。现在列表额外取一次 `lastArchivedFor`(整页一条查询)并调用同一份判定 `effectiveIndexOf`;`deriveTimeline` 的第三参数从哨兵值改成 `number | null | undefined`(undefined = 问时钟,null = 无当前)。

③ **参评人分页游标的指纹漏了 `orgScope`**。`subtree` 查询发出的游标可以拿去继续 `self` 查询,导致漏行或重复。指纹补齐,STATUS 的旧描述随之作数。

④ **非法时刻在边界上被拒**。`setBatchStatus` 与 `addStaff` 原先直接 `Date.parse`,非法串变成 `NaN` 往下走;现在与 `schedulePhase` 一样走 `parseInstant`,两个端点的错误联合补上 `BadRequest`。(`isoDate` 只验形状、`2026-02-31` 这类不存在的日期仍能通过 schema——它落到 `daterange` 的构造上由数据库拒绝,视为已有防线,不额外加。)

⑤ **删除失效引用**:`db.ts` 里指向已删表 `batch_scope_nodes` 的 `inScope()` 与那段描述 diff 面板的注释、`errors.ts` 里 `batch_user_types` / `assessment_batches.scope_node_id` 的约束翻译。

**未采纳**:审计建议为 `current_phase_id`、`phase_participant_scopes`、`batch_participant_events` 补「两端属于同一批次」的复合外键。按 AGENTS.md 的数据层冻结规则,新增机制必须由已发生的事故或需求触发,而跨批次引用从未发生过,写入路径也只有一条。此条记入触发表:M2 的 Entry/Revision 关系表若出现第二条写入路径,或一旦真的出现跨批次引用,即按此加固。

**32.55 M1.1 收尾:边界只认创建时那次,没有边界就 fail closed**(2026-08-13,第四份审计;其中「roster 写入的 TOCTOU」已由 §32.54 的「授权过的位置写进 SQL」关闭,此处记其余四条)。

① **管理锚点的回填只取最早一次导入**(新增 `20260813090000_management-anchors-from-first-import.sql`)。上一条回填读了批次的**全部** `roster_imports`,而那张表不只在创建时写——之后每次「从组织导入」都会再写一行。于是「为 A 学院创建、一个月后从 B 学院补导过人」的旧批次,升级后边界变成 A+B,而且因为边界是冻结的,B 的人全部移出后仍要求管理员同时握有 B 的权限。已提交的迁移不改,新增一条按 `distinct on (tenant_id, batch_id) order by occurred_at, id` 重建;创建后才存在的批次本来就在同一事务里写了自己的锚点,而它们最早的导入正是那次创建,所以重建对它们是恒等的。补升级测试(旧批次两条导入 A→B,升级后只剩 A)。

② **既无锚点又无花名册时 fail closed**。上一版退回 `hasPermission(MANAGE)`,而 org-node 权限的这个语义正是「在租户任意位置持有」,于是跨组织接管又回来了。裁决:这种「谁的都不是」的历史批次**只对租户级(tenantWide)权威开放**,scoped 管理员一律拒绝;可见性 SQL 同步加上「必须有锚点或有在册的人」的存在性条件。这不是理论状态——回填会跳过已被删除的节点,真实历史数据可以产生没有锚点的批次,所以它需要一条修复入口,而那条入口只能是租户管理员。

③ **删除组织节点对任何插件的外键都答 409**。`batch_management_anchors` 对 `org_nodes` 是 restrict,而 org 的 `nodeConstraints` 只认得 base 层那几个约束名,未知约束会变成 defect → 500。让 org 去硬编码 assessment 的约束名会把依赖方向倒过来,所以改成:**只在 `deleteNode` 这一处**,把「仍被引用」的 sqlstate 泛化为 `ORG_NODE_IN_USE`——`23001`(RESTRICT)与 `23503`(NO ACTION)两个都认(实测 RESTRICT 报的是 23001)。判定读的是整棵 cause 树(`failedWith`),因为未命名约束到这里时已经是 defect。测试在 org 套件里现建一张「上层插件的表」引用节点,断言删除答 409 而不是 500。**产品政策明确**:只要历史批次还在,它的管理锚点所指的组织节点就不能删除;这是有意的(边界必须指向活节点,§32.53),要让节点可退役需要改成存 path 快照,不在 M1 范围。

④ **「待开始 / 进行中」不再读物化投影**。服务端已按语义状态判定可见性与闸门,但 DTO 仍下发 `current_phase_id` 这一列,前端 `standingOf` 据此着色——于是 09:00 已到、扫描器未跑的窗口里,学生能看到批次、能执行开放的动作,列表却把它标成「待开始」。裁决:`readDetail` 与 `listBatches` 都改为**下发派生出来的当前阶段**(`effectivePhaseIndex` / `effectiveIndexOf`),`current_phase_id` 列继续只做投影、永不出服务端。前端不动,因为它读的字段现在说的是真话。

**32.56 资格与历史读取是两件事;日期在边界上就要是真日期**(2026-08-13,第四份审计的两条低优先项,均采纳)。

① **`excluded` 收回的是资格,不是「你参加过」这件事**。此前 `isParticipant` 要求 `status = 'active'`,于是被移出的人连自己参加过、已归档的那一轮都读不到。§32.47 只说过移出不删数据,没有明说本人还能不能读,这里补齐裁决:**成员关系行的存在 = 曾经参加,`active` = 此刻的资格**。可见性按前者,`authorizeEntryAction` 的权威层按后者(`activeParticipantByUser`)。因此被移出的人仍能打开那一轮、看到自己当时的材料与结论,但任何写动作在权威层被拒(`not-participant`)。这条现在就定,不留给 M2 写 Entry ACL 时隐式决定:M2 的资源策略只需在此基础上加「这条 Entry 是不是他的」,而不必重新回答「他还算不算这一轮的人」。

② **`isoDate` 校验真实日期**。原来只验形状(`^\d{4}-\d{2}-\d{2}$`),`2026-02-31` 一路走到 postgres,由数据库以 `QueryFailed` 拒绝——那是 500,而它显然是 400。现在加一条往返校验(`new Date(...).toISOString().slice(0,10)` 必须等于原串),闰年也一并管住(`2024-02-29` 通过,`2025-02-29` 拒绝)。契约测试直接解码 schema,不写 HTTP 用例——请求会先被鉴权挡下,响应说明不了 schema 的事。

**32.61 一个批次一张卷:最外层分组就是卷面,它的封顶就是满分**(2026-08-15,按设计稿裁决)。

原先分组树允许多个顶层分组,「本轮满分」无处安放——只能由「各顶层封顶之和」隐式推出,而这个和
既非约束也无人校验。现在:

- **批次与卷面一一对应**:`parentGroupId = null` 的分组有且只有一个,即卷面本身;
  `replaceScoreGroups` 拒绝第二个(`one-paper-only`)。所有分段与题目都在它内部,层数不限。
- **满分 = 卷面的 cap**,保底 = 卷面的 floor,名称 = 卷面的 name。计分语义完全不变(§32.59 的
  `raw / final / total` 照旧),只是 `total` 现在等于卷面这一个根的 `final`,内部各分段的封顶
  之和是否等于满分成为**可核对的事实**而非隐含约定。
- **卷面不自动创建**:新批次的题目配置页先给出「起一张卷」的空态(命名 + 满分,或先不定满分),
  建好之后才有结构可编排。已有批次若存在多个顶层分组,读取照常,但下一次保存会被拒绝,需先把
  它们收进同一张卷。
- 配套的界面裁决:左侧树删除,结构改为**单张表**(编号 1 / 1.1 / 2.2.1 + 缩进 + 层级引导线,
  任意层数同构);题目详情从侧栏改为**整页**(基本信息 / 填报字段 / 计分 / 审核链条竖排,
  右栏为参评人员界面预览)。

**32.60 题目有发布态:生于 draft,发布才被问出口,发布后只作废不删除**(2026-08-15,用户裁决)。

原先题目一经创建即 `active`,于是管理员在配置页按下「新增题目」的那一刻,一道尚未配置任何字段、
分值与审核链的题就已经出现在参评人员的填报页上。用户判定这不可接受。

- `assessment_items.status` 由两态扩为三态:**`draft` → `active` → `voided`**,列默认改为 `draft`
  (迁移 `20260814224400_item-draft-status.sql`);`chk_assessment_items_void_state_shape` 的
  非作废分支相应改写为 `status <> 'voided'`(既覆盖草稿,又避开 IN 列表在内省往返里被渲染成
  畸形 `ARRAY[...][]` 的上游缺陷)。
- **发布 = `draft → active`**,与「作废后恢复」共用同一个幂等子资源 `PUT /assessment/items/{id}/status`
  (§API 纪律:状态用幂等子资源替换,禁止动作段);`setItemLifecycle` 的 CAS 由单一 from 值改为
  from 集合(`voided` 只能来自 `active`;`active` 可来自 `draft` 或 `voided`),两种来源在审计里
  分别记为 `publishedItem` 与 `restoredItem`。
- **草稿对参评人员不存在**:`listItems` 对无管理权的读者过滤掉草稿;填报、编辑、提交与附件上传
  本就要求 `status = 'active'`,自动继承;**计分器整条跳过草稿**——从未问出口的题不是「记 0 分」,
  而是根本不在账目里(与作废题不同,后者对有历史的人显示为 0 分行)。
- **删除规则从批次移到题目**:未发布的题在任何批次里都可删除(它没有产生过任何事实);已发布的题
  永远只能作废,拒绝码由 `batch-not-draft` 改为 `item-published`。原「draft 批次只删不作废」的
  affordance 保留(草稿批次里的已发布题仍可删,前提是零条目),因此这条是**增量放开而非收紧**。

**32.59 ScoreGroup 是树,结构真相只有 `parentGroupId`;封顶自内向外结算**(2026-08-13,用户裁决)。

真实校规是分层封顶(体育 ≤4 在文体 ≤10 之内),平级分组表达不了,这是模型缺口而非界面问题。定案:

- **结构真相唯一**:`score_groups.parent_group_id`(adjacency list),**不引入 ltree**。org 树的访问
  模式是大量祖先/子树查询,ltree 合适;分数树是**节点极少、整体读进内存、频繁编辑与移动**的小树,
  一次拖拽在 parentId 下是改一行、在 materialized path 下是重写整棵子树。不并存两套权威结构。
- **数据库保证**:批次内复合外键 `(tenant_id, batch_id, parent_group_id) → (tenant_id, batch_id, id)`
  - `unique (tenant_id, batch_id, id)`(对话 2 已建),`on delete restrict`——删除有子组的分组必须
    由业务层先要求移走,不做隐式级联。
- **环由服务层拒绝**(FK 不管环):替换写入时整棵提交树内校验(父在本批次、父非自身、无环),
  scorer 另有一道防线,遇环按 defect 抛出而不是算出一个数。
- **item 只能直属一个分组**;分组可以**同时**有直属 item 与子分组。
- **递归语义冻结**:`raw(group) = Σ 直属 item 分 + Σ child.final`,`final = clamp(raw, floor, cap)`,
  `total = Σ root.final`。封顶自内向外结算——顺序反了会静默丢掉一层限制。Breakdown 逐组给出
  `itemsTotal / childrenTotal / raw / final` 与 `parentGroupId / depth`,不做递归 wire 类型
  (客户端一行重建树,而递归 schema 不是一行)。
- 层数不设硬上限(已被"一层不够"打过脸),但 UI 建议不超过三四层。

**32.64 那条路线叫升级（escalation），不叫疑点**（2026-08-16，用户裁决）。

命名裁决，语义不变。「疑点」把这件事说成「发现了当事人的问题」，带调查取证意味；「上报」又像行政层级汇报。
实际语义是：**当前审核人无法作出判断，于是把事项交给另一个决策机制**——工作流领域里这就是 escalation。

- **中文 UI**：提请复核 / 复核流程（与「常规审核」并列的短标签用「复核」）。
- **英文 UI**：Escalate for review / Escalation route。
- **代码与存储**：`escalation`。`ReviewRoute = 'normal' | 'escalation'`，
  `ReviewDecision` 的 `raise-doubt` → `escalate`，事件 kind `doubt-raised` → `escalated`
  （**与拆分之前的历史事件同名，两者本来就是同一件事**），
  阶段动作码 `assessment.review.raise-doubt` → `assessment.review.escalate`。
- **迁移只改被查询读的值**：`review_instances.current_route`、`review_events.route`、
  `review_events.kind`、`batch_phases.permission_profile` 与 `phase_templates.phases` 里的动作码。
  `review_instances` 冻结的路线与 item revision 的 `reviewPolicy` 按规矩不可变，当时没有改写，由读取侧同时认新旧两种写法；
  2026-12-23 迁移历史归一后已没有旧数据，读取侧只认现在的写法。
- 顺带取消 `doubt` 与 `escalated` 两个事件 kind 并存的局面:此后只有 `escalated`。

三个概念此后不要混为一谈（现在只实现第一个，其余出现真实需求再说）：
材料看不明白、无法判断 → **复核**；材料可能不真实或前后不一致 → 核查；
多人对规则解释有分歧 → 裁定。

**32.63 申诉是一轮走疑点链、只有链尾能驳回的审核；阶段开关是四个独立动作**（2026-08-16，用户裁决）。

不做两套审核状态机。同一个 Review 引擎、三类独立动作、两种 ReviewInstance 行为模式。

一、**阶段控制四个动作，任意组合，不引入「阶段类型」枚举**。
`assessment.entry.submit`（普通提交）、`assessment.entry.resubmit`（界面叫「申诉」）、
`assessment.review.process`（处理审核）、`assessment.review.raise-doubt`（**新增**，审核人把拿不准的
转入疑点审核）。补报期可以同时开普通提交与申诉；申诉期通常只开申诉与处理审核。
`raise-doubt` **不是 RBAC 权限**：谁有资格处理当前节点已经由 `review.process` + 节点/角色决定了，
再加一条可授予的权限等于让管理员给每个审核角色维护两份几乎相同的勾选，且「可授予」会暗示它能
让不是审核人的人变成审核人。它与参评动作同类——只有当事人才有资格做，但阶段可以临时关闭。

二、**中途驳回归阶段动作管，`rejectPolicy` 从领域模型移除**（2026-08-20 重裁，替代本条原文；
**同日再裁并作废**：`assessment.review.reject-intermediate` 阶段动作整体撤销，中途驳回改由复核链
自身的裁决语义承载——中间节点的「退回」是随轮上提的意见而非终局，终局否定只属链尾，见 §32.66）。
本条保留仅作沿革：`review_instances.reject_policy` 列已随迁移删除
（20260820095421_drop-reject-policy.sql）。

三、**普通提交与申诉是两个接口、两个 domain command，底层共用一套开轮逻辑**。

```
submitEntry  ──┐
               ├─→ 同一套开轮：解析策略、冻结路线、arrival check、写事件
appealReview ──┘
```

普通提交固定 `origin='initial' / route='normal'`；申诉固定 `origin='appeal' / route='doubt'`。
**这两组不给管理员配**：能配出「叫申诉但第一级就能打回」或「普通提交却只有链尾能驳回」的组合，
是在制造本业务没有定义的流程。

四、**申诉锚定被申诉的那次审核结果，不是锚定 Entry**。
`POST /assessment/review/instances/:instanceId/appeals`，要求目标轮次 `completed` 且
`outcome ∈ {approved, rejected}`。一个 Entry 可能有好几轮已结束的审核，「我不服」必须说清不服哪一次。
新轮 `revisionId` 与被申诉轮相同（**申诉的是结论，不是材料**），并记 `appealedInstanceId`。
（此列本可以延后，但端点存在的理由就是把「不服哪次」写下来，不存等于白要这个参数。）

五、**同一 Entry 同时只能有一轮开着**。阶段同时开放普通提交与申诉 ≠ 同一条申报能两路并行。
数据库的 partial unique index 本来就这么约束（`active`/`blocked` 都算 open），保留。
被驳回后用户二选一：**改材料重新提交**（走 normal），或**不改材料申诉这次结论**（走 doubt）。
界面给两个按钮，不给一个「重新提交」让系统猜。

六、**疑点链是一条真正的审核链，取消 recommend/forward 词汇**。
中间节点「通过」就等于「本级无异议，转下一节点」，不必再发明第二套词。
决策集合收敛为：

```
normal：approve / reject / comment（+ raise-doubt，若阶段开着且疑点链有可进入的步骤）
doubt + any-stage：   approve / reject / comment
doubt + terminal-only：中间 approve / comment；链尾 approve / reject / comment
```

`ReviewDecision` 因此只剩 `approve | reject | raise-doubt | comment`。

七、**提出疑点仍在同一轮里**，不新开 round：那还是「同一次审核中换处理路线」，
不是对已成结论的复查。`Round #2` 留给申诉、重新提交、管理员复查这类正式新一轮。

八、**不设疑点次数硬上限**。「每天最多 10 条」是很差的审核规则：它逼审核员在第 11 条上
要么替自己不确定的事做决定、要么等明天，并制造「今天名额不多，这条算了」的博弈——
在一个决定奖学金的系统里这是错误的激励。治理靠三条：
①**提出疑点必须写理由**（现有「除 approve 外都必填 comment」已覆盖）；
②**一轮最多转一次疑点**（状态机天然保证：进入 doubt 后就没有 raise-doubt 这个动作）；
③**统计与异常提示**——「王某 审核 112 条、疑点 8 条、7.1%；李某 审核 93 条、疑点 41 条、44.1% ⚠」。
真正要问的不是「他提了多少条」，而是「相对他处理的量，他是不是异常地把责任往上推」。
软阈值（如处理满 20 条后疑点率 >30% 告警）与真出问题后的
`per-reviewer-per-phase` 上限（**不是每日**，窗口要与业务周期一致，且超限走「管理员确认」
而不是 403）都留到有实际事故再说，触发表见 notes/data-layer-retrospective.md 的元规则。

**32.62 配置改了，已有条目怎么办由管理员当场决定；疑点链与普通链彻底分家**（2026-08-15，用户裁决）。

推翻两处原有语义。**第一处**：此前「配置版本不可变、旧提交引用旧版本」是全部答案——管理员改完题目，
在途与已通过的条目一律沿用旧配置，管理员没有任何手段作用于它们。方向不变（历史永远按旧版本解释），
缺的是**配置变更如何作用于既有业务对象**这一层显式迁移机制。**第二处**：§14 把疑点链定义为普通链在
`normalTerminal` 之后的后缀，现在改为两条互不重叠的链。

一、**三个版本引用分开**。`AssessmentItemRevision` 一张表不拆，继续同时保存 form/scoring/review 三份配置；
分开的是谁引用它：`EntryRevision.itemRevisionId` =「这个人当时按什么表单填的」；
`ReviewInstance.policyRevisionId` =「这一轮按哪版审核政策走」；`AssessmentItem.currentRevisionId` =
「现在新填、新开的审核轮该用哪版」。**新开一轮审核取当前策略版本，不取被审 EntryRevision 当年那版**——
内容没变就没有理由强迫内容换版本，而管理员改审核链正是为了让新的轮次走新链。

二、**字段与审核步骤都有永久身份**。字段 = `id`（不变、不复用）+ `key`（payload 槽位，同样不可改）；
改类型视为删旧字段 + 建新字段（新 id 新 key）。审核步骤 `PolicyStage.id` 同理。身份不变 = 修改，
身份不同 = 替换——这是在途审核能否自动迁到新链的唯一判据，**禁止按数组下标迁移**。
写在旧版本里、没有身份的字段与步骤，以它们当时的标识（字段的 key、步骤的下标）确定性派生身份，
**不回写历史**：item revision 不可变，一段后来长出字段的历史不是历史。

三、**保存不再硬拒绝，改为影响分析 + 显式传播**。`issuesOf()` 拿新表单直接 decode 旧 payload、
一条不兼容就禁止保存的做法取消。读旧 payload 前先按字段身份**投影**到新表单（驱动的 `projectPayload`），
于是删字段、换顺序、改 label、加可选字段一律无影响；只有真正读不通的才进影响报告。
保存分两次同一个 PATCH：第一次不带 `effects`，安全就直接存，需要决定就 409 带影响报告返回；
第二次带上管理员的选择与 `impactToken`（第一次分析结果的哈希，期间有条目状态变化就重新报告）。
`expectedRevisionId` 一并引入（Item 此前没有乐观并发，score group 有）。
**表单与审核链是两个独立选择，不得合并成一个「应用新配置」。**
表单：在途/已通过各自「继续」或「打回」；审核链：「仅新轮次」/「仅迁移 BLOCKED」/「迁移全部在途」。
同一条条目两者都命中时，**打回优先于迁移**（既然要重填，新提交自然走新链）。
`scoringConfig` 不进这套选项——它仍是当前规则的全局计分语义（要 reason，不打回、不迁移），
正式 ScoreRun 时再单独定义计分快照，否则这次改动会从审核治理扩成计分版本治理。

四、**打回不是驳回**。新增条目状态 `needs_revision`（界面「待补充材料」）与 `EntryEvent`
（`revision-required` 等，记 old/new item revision 与配置变更 id）。理由：`approved → needs_revision`
时已经没有 open ReviewInstance，只 UPDATE 状态会在历史里留一段无法解释的变化；而把它记成 `rejected`
会让「驳回率」统计吃进管理员的配置调整。

五、**在途审核的迁移是新开一轮，不是覆盖快照**。旧实例 `outcome='superseded'` 收尾，新实例
`origin='reroute'`、`supersedesInstanceId` 指回去、`revisionId` 不变、`policyRevisionId` 指新版本。
当前 stage 的 id 在新策略里仍在就从同一步继续（正是「这一级没人所以回来改这一级」的场景）；
id 不在了**不许猜**，影响报告点名，管理员在「保持旧链」与「从新链起点重来」之间选。
`UPDATE review_instances SET effective_policy = ...` 是被禁止的写法——它毁掉「当时为什么走到这里」。

六、**疑点链独立**。`reviewPolicy` 升为 `{version: 2, normal: {stages}, doubt: {stages}}`，
`normalTerminal` 删除。普通审核任一级可「提交疑点」（`escalate` 更名 `raise-doubt`），
路线切到 `doubt[0]`；疑点链中间级只建议、链尾作最终决定（这条约束不变）。
**申诉直接新开一轮、只走疑点链**（`origin='appeal'`、`route='doubt'`、`policyRevisionId` 取当前版本），
不再「越过 normalTerminal 沿同一条链继续」。ADR-2「审核中的不确定」与「学生申诉」概念分立由此回到实现：
**存储仍统一为 review round（§15 不变），路线分离**。
`ReviewInstance` 随之改为 `effectivePolicy`（同一份冻结 lineage 一次解析出 normal + doubt 两条）
\+ `currentRoute` + `currentStageId`，去掉 `mode` / `currentStageIndex` / `effectiveChain`；
`ReviewEvent` 补 `route` / `stageId`，否则 reroute 之后「哪一级审过」无从回答。

七、**BLOCKED 是运行态，不是终态**（已实现）。`cancelReviewInstance` 只认 `active`，导致
「本级暂无审核人，等待中」的条目学生撤不回、也没有审核人能推进——死锁。开放集合与
`uq_review_instances_open`（`active`/`blocked` 都算 open）对齐。
管理员另有独立的干预口（`return-for-revision` / `reroute`，权限用 `assessment.batch.manage`），
**不得让管理员冒充审核人点驳回**——`decideReview()` 要求调用者真是当前 stage 的审核人，这条保留。
（退回已通过条目的前提见 §32.89。）

八、**`nearestRole` 找不到持有人必须 BLOCKED，不能跳过**。`resolveChain` 现在把它记成
`skipped: 'no-holder'`，而 `stageAt()` 跳过一切 `nodeId === null` 的步骤，与 ADR 0007「职位空缺应
BLOCKED」冲突。解析结果改为三态：`resolved` / `skip('no-such-level')` / `blocked('no-holder')`，
只有前者之外的 `no-such-level` 可跳过。（依赖 `current_node_id` 可空，随 Review v2 一起改。）

九、**巡检与配置迁移分工不混**：换届、离职、改任命 → patrol 自动 `active ↔ blocked`，不动 policy；
「应该由什么节点审」变了 → 显式 policy reroute。

施工顺序（每步可独立测试）：BLOCKED 撤回 → 字段/步骤永久身份 → ReviewPolicy v2 →
`ReviewInstance.policyRevisionId`/`currentStageId` → 提交取当前策略 → 影响分析器 →
`needs_revision`/`EntryEvent` → reroute 传播 → 编辑器影响弹窗。施工过程可由该裁决附近的 Git 历史追溯。

**32.58 成员资格看锚点,不看 coverage;`nearestRole` 才是"上级管下级"的表达**(2026-08-13,用户裁决)。

§14 与 §32.23 的"锚点精确匹配"曾被实现成 `org_node_id = 该节点 AND coverage = 'self'`。澄清:
**成员资格的判据只有锚点**——授权锚在解析出的那个节点上即为成员,coverage 取何值都不影响。§14
那句"subtree coverage 不参与成员资格"约束的是**向下延伸**(学院上的授予不因 subtree 而成为班级
stage 的成员),而"锚点相等"这一条本身已经挡住了它;多余的 `self` 条件只排除了"恰好锚在本节点、
但按默认值写成 subtree"的授予——那正是授权表单的默认值,等于让 stage 几乎无法配齐人。

需要"上级管下级"的场景由 **`nearestRole` selector** 表达(§14 明列,辅导员类角色):沿冻结 lineage
自下而上找第一个持有该角色的人,锚点在谁身上就落在哪一级,与 ltree 的子树语义一致。配置界面据此
提供两种步骤类型,不要求管理员理解 coverage。

**32.57 计分读的是"生效事实",不是"学生说了什么";M2 里两者暂时同一**(2026-08-13,第五份审计随对话 5 收口冻结;只记裁决,不建表、不加接口)。

概念链定案为四段:**学生声明(EntryRevision.payload)→ 审核认定 → 生效事实(effective facts)→ scorer**。"修改永远只有本人"(§7 / 上文 §13 交互)管的是**声明**——审核人永远不改学生写了什么,驳回附建议稿仍是唯一路径;它不应也不曾承诺"计分只能读声明原文"。将来落地 ReviewAdjudication(审核认定层:同一份声明,审核在通过时可附带"按认定口径计入"的结构化认定,例如日期口径、次数认定)时,改动**只发生在输入收集这一段**:`collectParticipantScoreInput()` 从"approved 声明原文"换成"approved 声明 ∘ 认定覆盖"后仍产出同形状的 effective facts;`calcParticipant(input) → Breakdown` 这个全系统唯一 scorer(§18)一行不动。

M2 当前的简化随之显式化:**effective facts = approved EntryRevision.payload,逐字**——没有认定层,通过即按原文计入,审核人对内容的一切意见走驳回。这条现在写下,是因为对话 6 就要开 scorer:输入收集与计分之间的这条边界(`collectParticipantScoreInput → calcParticipant → Breakdown`)在 M2 冻结,后续任何"审核认定/口径覆盖"都不得越过它去改 scorer 本体或往 calculator 里塞审核知识(审核决定不携带分值的禁令照旧,§7)。

**32.65 被驳回不是死路:原样重交、修改重交、放弃三条路;能力三态下发**(2026-08-16,用户与审计共同裁决)。

- **rejected 可原样重新提交**(同一 revision,新普通轮):驳回说的是「就这份材料,不行」,参评人有权答「请再看一次」。**needs_revision 不可原样重交**——那一轮要的就是不同的材料,只有新版本算回答(界面 blocked + 原因,不静默)。
- **放弃申报(abandon)**:draft / rejected / needs_revision 可由本人置 voided(EntryEvent `abandoned-by-submitter`),名额立即释放,历史(版本、轮次、意见)全部保留。~~in_review 须先撤回;approved 是已认定的计分事实,本人不得单方面撤销。放弃不受阶段门控~~(**已被 §32.69 取代**:in_review 与 approved 均可直接放弃,放弃改受阶段门控)。
- **能力三态**:entry 的 edit/submit/withdraw/appeal/abandon 一律下发 `{state: available|blocked|hidden, reason}`;hidden=此人此态无此动作,blocked=有此动作但此刻不开(界面 disabled+tooltip,reason 用刷新拒绝同一词表)。发现与判定同门:能力读取问的就是 act 要过的那道 phase gate,按钮亮=调用通。
- **驳回后修改 = draft(数据库真相),界面呈现「待重新提交」**(draft 且 currentReviewInstanceId 非空即是,不加新状态)。
- **maxEntries 语义不变**:它限制"同时持有多少件申报事实"(非 voided 计数),与"计几条分"无关。
- **历史按版本讲**:一轮审核属于它所判的那个版本;round 视图携带 `origin/supersedesInstanceId/appealedInstanceId`,rerouted/superseded/appealed/abandoned 各有人话,空说明不占行。

**已裁决**(①—⑥ 已实现,⑦ 待触发):①聚合器可解释化(`AggregationResult` 逐条 included/reason)+ `max@1`(学生干部"最高职务计分",terms.md 明文)+ `top-n-sum@1`;②"基础分"不做 ScoreGroup.base,建模为 `derived` Item(constant driver,scorer 增加非 Entry 的 ScoreContribution,带 provenance);③ reviewPolicy 增加显式 `mode:'none'`(无需审核,提交即 approved,严禁用空 stages 暗示);④ declaration 轻题型(零字段一键申报);⑤补件机制 `ReviewSupplementRequest/Response`(受限 requirement builder:仅文字+文件;ReviewInstance 增 `awaiting_supplement`;申诉与普通审核共用;原 revision 永不因补件改动;开放的补件请求本身即回答能力,不受后续阶段变化锁死);⑥ `assessment.entry.resubmit` 更名为申诉语义的代码(migration + 码表同步);⑦申诉收紧到首次公示后 + 申诉可配置补证策略(`reason-only|allow-supplement`)。边界一句话:**改"申报了什么"走退回修改;只补"凭什么信"走补件;申诉冻结原材料,只挑战结论**。

⑤ 落地口径(2026-08-16):`awaiting_supplement` 是**开放态**——占 entry 的唯一开放轮次槽位,进 hasOpenRound / 影响分析 / cancelReviewInstance 的开放集,但不进审核队列(inbox 只取 active),补件期间 decideReview 一律拒绝(`awaiting-supplement`)。一轮同时只有一个 open 请求(部分唯一索引),暂停轮次的状态翻转即并发闸门。**可回答性 = 请求 open ∧ 轮次仍在 awaiting_supplement**:轮次被撤回/重路由/作废时请求按定义随之失效,不需要任何清扫;回答只验"本人 + 请求开放 + 批次未归档",刻意不过阶段门。requirement key 由服务端按位次派发(`f1..fn`,≤8 项),文字 ≤2000 字、文件 ≤10 个;回答的附件绑定沿用申报的信任规则(自己的 staged 文件,或本 entry 故事——含历次 revision 与历次补件——已引用过的文件),附件读取授权把补件引用并入 citing 集。请求/取消归当前 stage 的任意审核人(与 decide 同一 mayReview 谓词、同一阶段门),事件 `supplement-requested / supplement-submitted / supplement-cancelled` 记在轮次上,请求说明以 comment 随事件入 trail。路径:`POST …/instances/{id}/supplement-requests`、`PUT …/supplement-requests/{id}/status`、`POST …/supplement-requests/{id}/responses`。

**32.66 复核链是逐级裁决链：任一环节可径直通过，终局否定只在链尾；同轮跨环节回避；合议席位冻结；环节命名**（2026-08-20，用户裁决；**修订 2026-09-25，§32.87**：复核链改为意见流水线，「任一环节可径直通过」与四的中间合议全票通过不再成立，见一、四处的行内注）。

一、**两条路线是两台不同的机器**。普通链保持逐级确认语义不变。复核链重定义为**逐级裁决链**（用户原话：「复核链条里的任何节点都是有资格直接通过条目审核的，如果某个节点不通过，才沿链条往下走」，类比阅卷的问题卷→三审→专家组）。单人（`any`）环节的裁决表：

```
普通链  中间：approve→下一环节｜reject→终局驳回｜escalate→进入复核链（阶段门控）
普通链  末端：approve→终局通过｜reject→终局驳回｜escalate 同上
复核链  中间：approve→整轮终局通过｜reject→意见随轮上提（事件 opinion-rejected，非终局）｜escalate→上提
        （修订 2026-09-25，§32.87②：中间 approve 改为 opinion-approved 携带认定建议上提，只有最后有效环节终局）
复核链  末端：approve/reject→终局；escalate 不可用（reason: route-end）
```

审核员的四个词（通过/退回/补材料/提复核）表达的是**个人判断**（reviewer disposition），系统把它映射为流转（workflow transition），审核员无须理解身处哪种机器。`assessment.review.reject-intermediate` 阶段动作撤销（§32.63 二作废）：「复核中间能否终局驳回」不再存在——中间的否定一律上提；若某校确需「中间一致否定即终局驳回」，将来作为**节点级政策**显式开放，触发再建。复核链内部的上提不受 `assessment.review.escalate` 阶段门控（该门只管普通链进入复核链）；申诉期即使关闭 escalate，申诉轮的中间环节仍可上提。ReviewActionView 的 reason 词表收敛为 `no-route | route-closed | phase-closed | route-end`。

二、**同轮跨环节回避（仅约束复核环节）**。同一 ReviewInstance 一旦进入复核，其每个复核环节不得由本轮先前已作出正式判断者担任（判定来源：本轮 events 中 kind ∈ approved/rejected/escalated/opinion-rejected 的 actor，加上本轮非 superseded panel 的 vote 投票人；一条 SQL 谓词并入 mayReview 组合，收件箱/详情/决定/巡检同源）。普通链**不回避**（保留现状：同一人可先后出现在普通链多个环节）。申诉与重路由是**新轮**，不继承上一轮的回避集——被申诉决定的作出者可以再任申诉裁决人（用户明确撤回了「不能终裁」的旧默认；「他此时是在什么审核职责下作出什么决定」才是问题，`route+stageId+actorId` 已足以区分两次判断）。自审回避（subject/revision actor）不变。

三、**到达裁决（enterStage/resolveArrival）**：进入复核环节时先问成员资格（members，组织占位+批次接纳），再问回避后余量（eligible）。members=0 是真实缺员——**永不跳过**，落位 blocked（`no-assignee`）；members>0 且 eligible=0 是回避规则生效——中间环节**跳过**（事件 `stage-skipped`，链视图标 `reviewer-conflict`），末端落位 blocked（`no-independent-reviewer`）。`review_instances.blocked_reason` 新列（`no-assignee | no-independent-reviewer | panel-seat-unfilled`，CHECK 与 state 同形），管理员告警按原因分行；审核员与学生永远看不到 BLOCKED 概念。appealReview 的入链走同一 resolver（补上了 ADR 0007 一直缺的自审跳过）。巡检升级为 panel-aware，继续双向自愈并维护 blocked_reason。

四、**合议（quorum `all`，仅限复核链非末端环节；校验 reason `policy-quorum-all-normal` / `policy-quorum-all-terminal`；`atLeast` 继续拒绝）**。到达即以当时的 eligible 集为席位快照（`review_panels/review_panel_assignments/review_votes` 三表，部分唯一索引守并发）：3 人被回避 1 即 2 人合议——**成立前资格冲突改变人数，成立后席位数永久冻结**。裁决规则 v1 由位置推导不落配置：全员同意 ⇒ 整轮通过（事件 `approved`，actor 为空，轮次自己的声音）（修订 2026-09-25，§32.87②：中间合议全票同意改写无主语的 `opinion-approved` 并上提，只有落在最后有效环节的合议终局）；否则（含全员否定）⇒ 上提（事件 `escalated`，actor 空）。成员 escalate ⇒ 立即短路上提（未投的票作废）；成员 supplement ⇒ 整轮暂停，**取消**恢复原 panel 原票，**答复**（证据变更）则 supersede 旧 panel、按当下 eligible 重组、旧票留档不计。席位规则：未投票成员失权 ⇒ 席位空缺（`eligibility-lost`），新合格者**投票时原子补位**（不做系统指派）；已投的票**不因事后撤权失效**（权限回答「现在能否新作为」，不回答「过去合法作为还算不算」）；无空缺时新增角色持有者不入本案。投票在同席结论前对所有人保密（votes 不写事件，open panel 不入 DTO）；resolved panel 的逐人意见经 chain.stage.opinions 交给后续裁决人（辅导员读到两造意见）。decisionsToday = 正式事件 + 本人 votes（合议票无逐票事件，不能让上午审了三十件的人被问候「已处理 0」）。

五、**环节命名**。PolicyStage 增可选 `label`（非空 ≤50，校验 reason `policy-label-invalid`），编辑器必填（如「班委初审」「辅导员终审」），链视图以 label 为主、单位/角色组合为兜底与小字；旧策略无名仍可读。

六、**审核员 UX 原则（验收标准）**：任何新审核功能若要求普通审核员学习第五个流程概念，先认定设计有问题。合议/补位/席位/BLOCKED 只存在于引擎、审计与负责人诊断；审核员只见四个词与「出现在待审=需要你审」。复核模式用环境而非说明表达：工作台顶部细警示带（amber 斜纹）+「复核」徽标全宽度可见；申诉轮 banner 直接展示申诉理由（appealed 事件 comment——该给的是「为什么需要重判」这一业务事实，不是 origin 字段）。「本轮经过」用业务语言（含 stage-skipped、panel 结论的无主语句式）；panel 生命周期细节（谁补位、何时失权）只在数据表/审计层。

七、**明知并接受的边界**：①普通链自审冲突仍落 blocked 不跳过（ADR 0007 的中间跳过只在复核链落地；普通链等触发再议）；②合议限复核中间环节，末端与普通链不开（末端须一个终局声音；编辑器呈现 2026-09-26 定：复核链每个步骤——新建的也算——都平铺两种处理方式，末步选了合议即标「其后还需要一个复核步骤」并挡住保存，删除、移动让合议步骤变成末步时同样如此，不再静默改写为「任一」；服务端 `policy-quorum-all-terminal` 仍是兜底）；③ `atLeast(n)` 与「最低有效复核人数」未建；④独立复核覆盖率预检（配置期提示「N 个专业复核人员与普通审核完全重合」）未建；⑤ blocked→active 依赖巡检分钟级收敛（实时校验保写路径正确，巡检保状态收敛）。以上各项按数据层冻结规则，事故或需求触发再建。

**32.67 填报的两道早拒:文件大小在选中那一刻拒,题目版本在写入之前比**(2026-08-21,用户裁决)。

原则一句话:**前端应尽早阻止一个已知不可能成功或语义已经过期的操作;服务端仍负责最终权威判断**。这一条同时管住两件此前都拖到「保存」才报错的事。

一、**附件大小/格式/数量在选中即拒**。管理员配置的 `maxFileBytes` 一直存在于 formConfig 并随 item 下发,只是浏览器侧 `EvidenceFieldSpec` 漏声明,于是「类型与数量前端拦、大小完全不拦」——超限文件会被完整上传,直到保存时由 bind 阶段以 `attachment-too-large` 拒绝,白白耗掉上行流量并让填报人多填一屏才知道。现在三层各司其职:①Dropzone primitive 拿到 `maxSize` 并新增结构化拒绝通道(`onRejected`,reason ∈ `too-large | type | too-many`,**只给 File 与理由码,不给句子**,primitive 保持零文案);②`take()` 在发 prepare 之前按 `maxFileBytes` 与剩余名额再核一次——UI 组件怎么实现不该成为「绝不会错误上传」的唯一保证,并顺带消灭 `files.slice(0, room)` 的静默截断(未添加的文件逐个点名);③上传区在选文件之前就写明支持格式(mime 归一为扩展名)、单文件上限与剩余数量。**服务端 bind 阶段的大小/类型校验原样保留**——浏览器给的 `file.size`/`declaredMime` 与 prepare 请求里的 size 都是客户端声明,权威判断只能在读 storage 真实 metadata 的那一层。`prepareAttachmentUpload` **暂不接收 fieldKey**:它不新增安全边界(bind 仍权威),诚实客户端的浪费已被第一层消灭,storage 自己还有部署级单文件上限与配额;真出现「靠反复上传大文件打存储」再加,那时可与 `expectedItemRevisionId` 一并传入,不存在「按哪个版本判断」的模糊。

二、**填报写入携带 `expectedItemRevisionId`,冲突即拒且不动用户已填内容**。此前 create/revise/setEntryStatus 都不告诉服务端「我填这份 payload 时看到的是哪一版题目」,服务端一律用**此刻最新** revision 解释 payload:管理员在填写期间加了必填字段,填报人会收到「获奖级别为必填项」而屏幕上根本没有这个字段;改了字段语义而结构不变时,更是不报任何错——**旧答案被当成新问题的回答**。锚点用已有的 ItemRevision,不新造 formVersion/schemaVersion 概念。三个写入端点各加可选 `expectedItemRevisionId`,服务端在 **decode payload 之前**比较,不一致即 `ASSESSMENT_ITEM_REVISION_CONFLICT`(409,带 `itemId` 与 `currentRevisionId`);**顺序是重点**——否则报出来的仍是「新字段未填写」而不是「你填写期间要求变了」。提交(setEntryStatus)也带,且带的是**页面当时展示的题目版本**而非草稿写入时的版本:去年 A 版存的草稿今天在 B 版页面上提交,expected 就是 B;若两个请求之间管理员又发了 C,才是真竞态。已有的「旧草稿提交时 projectPayload 到 live 再 decode」保护不变,它回答的是另一个问题(昨天的草稿今天还能不能提交)。**粒度先严格按 ItemRevision ID 比较**,即使只改了 reviewPolicy 也冲突——申报页展示的不只是表单字段,还有每条计多少分与审核流程,整个 ItemRevision 才是「用户作出这次填报决定时看到的规则快照」;真出现「只改后台审核链导致大量填写者冲突」再把令牌收窄成 participant-facing 指纹。

三、**冲突的界面是就地提示,不是刷新、不是自动迁移**。禁止 `location.reload()`,禁止后台把 payload 悄悄搬到新表单再继续保存。对话框**不关闭、不清空 state**,表单字段来自打开时的**题目快照**(页面在底下继续 refetch 也不会让表单在人答题时自己变形);冲突时就地出现一块提示(标题「填报要求已更新」/正文说明已填内容会保留/一个「查看最新要求」按钮),**位置在已填内容之上、不遮挡**,并滚动到视野内;两个保存键在读过之前禁用。按下「查看最新要求」才推进快照,按 field identity(`id ?? key`)迁移答案:同 identity 同 type 的照搬(键改名也跟着走),类型变了的不搬(同样的字符在日期与句子里不是一回事),新字段留空,旧字段不再问。代录页与我的申报抽屉的提交路径同样携带令牌;撤回与放弃不带——它们不是关于今天规则的决定。

**32.68 实时是失效通知,不是数据同步:SSE + PG LISTEN/NOTIFY + 进程内 PubSub,不引入 Redis**(2026-08-21,用户裁决)。

审核员正在认真写意见时条目被他人抢先裁决/被撤回/被改道,学生只能靠刷新得知审核进展——已到「该加实时」的程度。但不上 WebSocket:通信模型是纯单向(操作走既有 HTTP,服务端只需说「某处变了」),SSE 足够且与 TanStack Query 的 invalidate 模型天然契合。

一、**四层分工,权威不动**。①写入方在**同一事务内** `pg_notify`(PostgreSQL 在 COMMIT 后才投递、ROLLBACK 即丢弃——「先推送后提交读到旧数据」这类竞态从机制上不存在);②每进程**一条**专用 LISTEN 会话连接(LISTEN 是 session-scoped,严禁经池连接注册),经进程内 sliding PubSub 扇出给所有 SSE 连接——宁丢一个唤醒,不让慢消费者反压业务事务;③SSE 用 Effect v4 `HttpApiSchema.StreamSse` 的 typed 端点(`GET /assessment/batches/{batchId}/events`,Authenticated,浏览器经同一 typed client 得到 `Effect<Stream>`);④浏览器收到唤醒只做定向 invalidate,经既有授权端点重读权威状态。**事件不携带任何业务数据与资源 id**——纯 kind(sync/heartbeat/review-inbox-changed/review-instance-changed/entries-changed/item-changed/result-changed),不可能成为第二套 read model,也不可能泄露持有者本无权问到的东西;工作台收到 instance-changed 一律重读自己正开着的那条,他人条目的动静最多引起一次无害重读。

二、**依赖方向**:`plugin-database` 只出传输(`pgNotify` 骑事务连接的自由函数 + `DatabaseNotifications.listen` 专用会话流),不知道事件是什么;assessment 自有事件 schema、在自己的写入点 announce、自己过滤自己推;`web-runtime` 出通用 `useApiStream`(Effect 仍只在 runtime 运行,页面只构造)。**Redis 不引入**:它解决的是本方案没有的问题(持久回放、presence、跨 region),而事务耦合恰是 PG NOTIFY 比它强的地方;触发条件(PgBouncer 事务池化挡住 LISTEN、真实高扇出)记录于此,发生再议。

三、**best-effort 即正确**:连接建立先发 `sync`(LISTEN 注册与状态读取存在竞窗,重连期间丢失的一律用「重读」补偿,不做 Last-Event-ID/outbox/回放);25s 心跳防中间层掐线;断线降级为原轮询节奏(收件箱 30s、详情 15s,连上时放宽到 60s/关闭),窗口聚焦重读是全局兜底。反向代理需对 `text/event-stream` 关闭缓冲(typed 端点不发 no-transform 头,部署层职责)。

四、**实时绝不覆盖正在输入的东西**(产品红线)。审核工作台:详情从「成功」转为 `REVIEW_NOT_FOUND/REVIEW_CONFLICT` 且非本人刚裁决时,判定为「任务已易手」——**工作台原样保留**(绝不渲染成 404 空态),顶端琥珀横幅说明三种可能并给「前往下一条/返回待审核」,决定栏关闭,已写内容原地不动;5 秒撤回窗内的 pending 决定当场 `undo()` 并说明,不让它 5 秒后撞一个注定的 conflict。申报侧沿用 §32.67:表单持题目快照,实时刷新只作用于父页面查询,冲突提示仍由用户主动推进。「我的申报」工具栏加常驻手动刷新键——escape hatch,不是机制。

五、**连接期粗粒度授权**:开流时 `assertVisible` + `capabilitiesFor`(粗站位,刻意不随阶段抖动),按 review/personal/subjectUserId 过滤 kind;中途失权者在重连前只会继续听到裸唤醒,而每次唤醒触发的读取各自完整鉴权。巡检(patrol)v1 不发事件,由收件箱轮询兜底。

**传输改为 WebSocket**(2026-10-28,用户要求)。只替换 ③ 的传输:同一路径改为同源原生 WebSocket,事件 kind、过滤、`sync` 重读与轮询降级不变,数据读写仍走 HTTP。拒绝改用关闭码表达(未登录、无权、不兼容、席位已满各自不同),会话与批次可见性在连接期间定期复核,五中「重连前只会继续听到裸唤醒」的窗口由此缩短为一次复核间隔。`useApiStream` 由运行时的通道注册表取代,同一标签页内同一批次共享一条连接。设计与验收见 [批次实时通道](notes/live-websocket.md)。

**32.69 撤回止于审核开始,放弃贯穿申报一生:两个动作、两条关闭时刻线**(2026-08-21,用户裁决)。

一、**「撤回审核」重定义**。withdraw = 把正在审核的申报拿回来继续修改(in_review → draft,取消当前轮)。它的窗口在**审核真正开始**的那一刻关闭——正式审核行为 = 本轮及其 `supersedes_instance_id` 承接谱系上的任一 `approved / rejected / escalated / opinion-rejected / supplement-requested` 事件,或任何 panel 投票(合议未出结论时票还没有事件,必须查票表);reroute 承接轮**不清零**该标志。以下不算开始:submitted、暂无审核人、系统跳过环节、单纯打开审核页。「提交即生成 ReviewInstance」不构成禁止条件——那等于提交后永不可撤。判定单源:`withdrawStandingsOf`(递归 CTE 沿承接谱系),capability 与写入路径同一条 SQL。**申诉轮一律不可 withdraw**:generic withdraw 会把已 approved/rejected 的条目经申诉轮洗成 draft(P0 域漏洞,已堵);「撤回申诉」应恢复被诉结论,是另一个未建的动作,建前申诉轮不提供撤回(capability hidden,写入 `appeal-not-withdrawable`)。

二、**「放弃申报」重裁(废 §32.65 三条旧句)**。approved 是审核结论,不是不可撤销的所有权锁:「学校认定它成立」与「本人本学期仍使用它」是两个事实。abandon 对 draft / rejected / needs_revision / **in_review / approved** 全开放:in_review 先把当前轮关成 cancelled(事件 `cancelled-by-submitter`)再置 voided;**approved 放弃绝不回改审核轮**——round 保持 completed/approved,entry 置 voided,计分层因「生效事实 = approved ∧ entry 未 voided」自然停止计入(封顶 4 分留材料到下学期是正当业务)。历史忠实并存:「审核通过了」与「后来放弃了」不矛盾。

三、**abandon 成为第七个 participant action code 并纳入阶段门控**:`assessment.entry.abandon` 进 `PARTICIPANT_ACTION_CODES` 与 `PHASE_GATED_CODES`(**不进** RBAC permission 目录——能否操作自己的申报来自参评身份,不是角色授予),creation family 同步(item/participant scope 约束它)。旧「放弃不受阶段门控」原则废弃:首次公示通常仍开放放弃(公示正是发现重复/超封顶/放错学期的整理窗口),最终公示关闭——用阶段配置表达,不写死阶段名。capability 三态照旧:资源态允许 ∧ 阶段开放 = available;阶段关闭 = blocked(`phase-closed`),按钮禁用而非消失。

四、**工作台失效语义从 gone(读不到)改为 lostTurn(不再是我的任务)**。旧判定漏掉管理员:轮次结束后管理员仍读得到,refetch 成功、页面静默刷成「已结束」。新判定 = 「本会话里它曾 `canDecide`」∧ 非本人刚裁决 ∧(refetch 转 NOT_FOUND/CONFLICT,或数据转终态且 canDecide 失去)。触发时:sonner 各按可知原因说话(outcome cancelled → 申报人已撤回;superseded → 流程已调整;其余 completed → 已由他人处理;读不到 → 泛化句),页内横幅常驻(对话框可能盖住 toast 也盖不住横幅),pending 决定当场 `undo()`;`may()` 与 stage 函数统一被 lostTurn 拦截(不靠服务器撞墙)。出路唯一且由人按:run 内有下一条 → 「继续审核下一条」,没有 → 「结束审核」;**不自动跳转**(审核员可能还有没提交的字),不跨项目乱跳。

五、**配套收口**:`expectedItemRevisionId` 校验收窄到 submit(管理员改配置不得让人连撤回/放弃都做不了);一键声明补传 revision token;`live` 只证明浏览器到进程这一跳,详情在 live 时仍保留 60s 轮询兜底(LISTEN 掉线期间丢失的唤醒靠轮询收敛);申报页四个查询按 live 降级轮询;EntryDialog 在父页面拿到新 revision 时立即标 stale(仍绝不热替换);历史里补充材料只由结构化问答卡讲一遍(`supplement-requested/submitted/cancelled` 三事件在展示层过滤);「第 X 轮审核完成」改「第 X 轮审核结束」(outcome 含 cancelled,"完成"读作有了结论)。

**32.70 审核环节是共享任务池;补件请求在等待期间只归发起人**(2026-08-21,用户裁决)。

普通审核阶段维持 pull/shared queue,不引入任务分配(`assignedReviewerId` 之类一概不建)。真正存在归属的不是 ReviewInstance,而是**这一次 SupplementRequest**——`requested_by` 列本就存在,零迁移。规则冻结为一句话:**审核环节采用共享任务池,不固定分配给个人;审核员发起补件后,该补件请求在等待期间仅由发起人负责——其他同级审核员不再持有该任务、不得撤销该请求、也不以 reviewer 身份读取该轮;申报人完成补件后,审核任务重新回到当前环节的共享任务池,由所有当时符合条件的审核员继续处理。批次管理员可按管理权限只读查看,但管理查看不产生任何审核操作能力。**

三个概念自此分立,不再共用一个 `mayActOn`:①stage membership(谁有资格从共享池拿);②supplement request ownership(等待期间谁负责这一问,`requestedBy` 单源,capability 与写入路径同查);③batch administrative visibility(`rosterReach` 管理查看,预期设计保留——排障/审计/reroute 需要它,但绝不携带审核能力)。落点:`awaitingPage` 的 open 分支只给发起人(answered 分支照旧给全池);`mayRead` 在 `awaiting_supplement` 态只承认发起人(同级同事的 refetch 转 `REVIEW_NOT_FOUND`,前端既有 lostTurn 机制自然接住并提示);`cancelSupplement` 先验 `requestedBy === userId`(拒绝码 `not-requester`)再验 `requireJudge`(两道都要:历史请求人失去审核资格后也不得再撤);管理员若需强制取消错误补件,那是未来带理由的管理干预,不复用审核员的撤销。工作台对无任何可执行动作的读者(管理查看、阶段关闭)显示一行只读说明,不再是无按钮之谜。SSE 事件流结束在访问日志降为 Debug(时长是连接寿命不是延迟)。

**32.71 移动端审核工作台是横向三面 pager,不是纵向堆叠也不是 Tabs**(2026-08-21,用户裁决,依据完整设计讨论)。

一、**同一信息架构,两种空间展开**。三个面(审核过程 flow / 申报内容 filing / 评审依据 about)在 PC 三栏并排;lg 以下改为 scroll-snap 横向分页(一次一整面、snap-mandatory、禁自由停靠),物理顺序与 PC 一致,**默认停在中间的申报内容**——被评的材料是视觉中心。每面自持纵向滚动(Pane 一律 ScrollArea),离开再回来停在原处。原 PartStrip 从纵向滚动 spy 改为 pager 驱动:横向 spy 定位当前面、点击 chip 平滑翻页、初始定位收在 strip 自己的 effect 里(否则首拍 spy 会把 flow 记成已读——实测踩过)。顶部导航是**带名字的轻量 document navigator**(审核过程/申报内容/评审依据 + 滑动标),不是裸 `···`,也不是 shadcn 灰底胶囊 Tabs——Tabs 的语义会把侧面降格为"可看可不看"。part 文案定名:`审核过程`(原「审核流程」)与`评审依据`(原「条目信息」),"评审依据"本身就在告诉审核员这里与判断有关。

二、**足以改变判断的事实不允许藏进侧页**。复核/申诉琥珀卡在 lg 以下提升到 pager 之外(faces 之上,任何一页都盖不住它;`useBeside` 条件渲染保证同一 testid 永远只有一个实例);申报面顶部有两三行**情境摘要条**(第 X 轮/复核·第 N 轮、上轮退回:原因、已补充 N 次),整条可点、直达审核过程面。侧页负责详情,不负责埋雷。

三、**三层防误审,拒绝强制阅读**。①主审面直接暴露关键事实(上条);②attention 点:侧面存在"判断相关信息"(flow=复核/多轮/有补件;about=有同题其他申报/有封顶/有条数上限)且**本次会话未看过**时,chip 上出现事实点(会话级 visited 集,不落库,换条目重置);③soft guard:点「通过/退回」时仍有带点的面未看,决策弹窗(桌面 FormDialog 与手机 DecisionSheet 两张脸)顶部出一段琥珀提示,逐面一句话 + 「查看」直达(关闭弹窗、翻页、消点),看过即不再问。明确否决「必须滑完三页才能提交」——那只训练出滑动仪式,不产生审核质量。

四、**决策栏在手机上是 2×2 矩阵**:上行(提请复核/要求补充材料)h-9 常规字号,下行(退回/通过)h-11 更大字号,四键等宽铺满、无残留空白;判定色(rose/emerald)不变;sm 以上保持原单行。原「上行按内容宽、下行铺满」的布局作废——大片右侧空白正是两行两套布局容器造成的。

五、**明知的边界**:审核过程/评审依据两面的内容瘦身(判断历史化、依据只留判断相关)未在本轮实施,现有面内容已相对克制,触发再做;pager 相邻页边缘预告与首次进入的暗示动画未做(顶部具名导航已承担可发现性)。

**32.72 状态、待处理、未读三分:Entry 上的注意力对,概览页的两个 read model**(2026-08-21,用户裁决;概览的内容和未读的范围以 §32.120 ④⑤为准)。

一、**左栏状态点按新语义重配色**(2026-08-21 末次修订:点保留,旧三义配色废除)。每题一枚常驻圆点,颜色只译行状态词:amber=等读者(待补充/待修改),中性灰=自己的状态与等他人(草稿/审核中/代录),判定色=结局(emerald 已通过、rose 已退回、浅 rose 部分未通过),空心=尚无主张(可申报/已作废);**未读红点凌驾一切**,看过即让位于状态色。旧 dot 同时承担「当前状态/是否待办/是否值得注意」三义(草稿红点、待补件黑点、驳回无表示),三义拆开后各有唯一来源:①**状态**是行旁的文字(优先级 待补充 > 待修改 > 草稿 > 审核中 > 已退回/部分未通过 > 已通过 > 可申报;一题多条时既有通过又有退回读作「部分未通过」,绝不用最坏一条冒充整题);待补充/待修改用 amber 强调,不再长期挂红。②**待处理**(todo)重定义为「确实存在属于我的未完成事」= 开着的补件 ∪ 待修改 ∪ 自己的草稿——「这题还能报」不进待办(能报≠该报)。③**未读**是唯一的红点:像手机消息,一次性,看过即灭;驳回卡着不想处理不再永远红。

二、**未读不建通知表,用 Entry 上的一对单调数**:`participant_attention_revision / participant_seen_revision`(CHECK attention≥seen≥0),`attention>seen` 即是点。选 revision 不选时间戳:标已读与并发变更竞争时,`seen=读取时的 attention` 与随后的 `+1` 天然有序,毫秒钟表给不出这个答案(节点测试实证:标读与撤销补件竞争后点必须回来)。bump 是**白名单**且与业务写同事务:要求/撤销补件、终局通过/驳回(合议一致同批)、管理员要求修改(含 propagate 批量);自己的建档/修改/提交/撤回/放弃/答复补件**不响铃**;普通环节的 approve 交接不是新闻——**只有 Entry 状态真正落定的那一步才响**。存量数据一律初始化已读(旧状态是否看过无从得知;「仍待补件/待修改」照进待处理,只是没有假红点)。已读走 `PUT /my-entry-reads/:itemId`(幂等、免阶段门、归档可用、只动本人 participant、不改 updatedAt、不发 SSE——看一眼不是业务变化,cache 本地修正)。红点按**题**聚合(`unreadItemIds` 挂在 listMyEntries 的 attention 块;刻意不进 EntryView——审核员/管理员无权知道申报人读没读),已读也按题一次清。前端「看过」= 打开该题(立即)或滚动驻留 600ms(快速滚过不消点);无样式断点下两套栏同显、内嵌 aria-label 参与按钮命名、PG `+00` 时区裸偏移——三个实现坑都由测试抓出并记档。

三、**概览页承载「需要你处理 + 最近动态」,不建独立消息页**。现在建 Inbox 会与「我的申报」信息架构重复;等公示通知/管理员公告/跨插件通知真出现再议顶层通知中心。`GET /my-entry-summary`(actions 只有 supplement/revision 两种——草稿不进首页待办,防止存几个草稿首页长期挂牌)与 `GET /my-entry-activity`(keyset=`(at,source,id)` 三元组,时间戳单键在同刻多源时丢行)。动态是**用户动态流不是审计 dump**:公共词表 13 种业务语义(entry-created/…/revision-required),raw event kind 永不出 API;终局通过/驳回取自 review_instances 完成态(lateral 取末事件要 actor/reason)而非逐环节 approved 事件;补件三态只取结构化 SupplementRequest,杜绝双讲。行动卡深链 `?open=<itemId>&detail/entry=<entryId>` 落到申报上下文,不从概览直接弹操作框。SSE `entries-changed/result-changed/sync` 失效 summary+activity;标读不广播。管理员打开概览拿 ParticipantNotFound,桌面块整体隐去,流程列照旧。

**修订(2026-09-26,依据用户给出的 2026-09-25 设计稿「我的申报 v3」)**。「我的申报」按设计稿重做后,上面一、二两段有四处按新稿执行,旧表述作废。其中标「待用户确认」的几处不出自设计稿（2026-09-28 用户：均按现状确认）,是实现时为补齐设计稿未覆盖之处所定,用户确认前不作定案:

①**状态点与状态词**。点色按五种语义:amber=等读者(待补充/待修改);绿=计入(已通过);中性灰实心=在途或留存(审核中、草稿、等待认定、自动计入);空心描边圈=结局未计入(未通过、部分未通过);细描边空心=尚无主张(可申报、已停用)。判定色不再用 rose,**红色只留给未读**;扣分金额的红是金额的语义,不是状态。审核结论的状态词由「已退回」改为「未通过」(「已退回」与退回修改即「待修改」同字,读者分不清是结局还是要自己动手),题级抽屉标题为「审核未通过」;申报状态片(EntryStanding)的未通过同为描边样式,不再着色。状态优先级不变。

②**「看过」= 题目出现在窗格里**(立即),读者停在该题期间有新消息到达也随即消点,不必离开再回来;原「滚动驻留 600ms」随滚动纸面一起删除,不再存在。其余(按题聚合、版本对、标读不广播)不变。

③**退回修改的申报从修改表单重新提交**。详情抽屉里 needs_revision 的申报以「修改」为主键,改完在表单里「重新提交」,不从抽屉原样交回。但编辑与提交是两个独立的阶段门(`assessment.entry.edit` / `assessment.entry.submit`,裁决 #13 下管理员退回不看阶段,这种组合确实会出现):阶段关了编辑、开着提交时,抽屉照旧给出「重新提交」:按钮亮即调用通,服务端能走通的动作界面上必须有入口。

④**结构栏头部**。头部每一格与列表里同名的筛选数的是同一批申报。参评人头部的「审核中」与「审核中」筛选都含申诉中、复查中的申报,以及审核中被要求补充材料(待补充)的申报;待补充的申报同时留在「待我处理」筛选里,参评人的筛选之间允许重叠。(头部把待补充算作审核中出自设计稿;设计稿的「审核中」筛选不含待补充,为与头部同口径而把筛选放宽,2026-09-28 按现状确认。)工作人员头部另有「复核中」一格(申诉与复查),两处的「审核中」都不含它;列表随之多一个同口径的「复核中」筛选(设计稿只画了参评人的筛选,工作人员的这一筛选 2026-09-28 按现状确认)。「已计入 / 满分」的满分 = 设有上限的一级分组的上限之和(单一根分组自设上限时取根分组的上限);**不设上限的一级分组(如纪律扣分)不计入满分**,满分也不因它消失。

**修订(2026-09-26,用户试用后的反馈)**。①中「红色只留给未读」与一段「未读红点凌驾一切」作废:**状态点只表示状态**,颜色含义照①不变;未读不再改变圆点,改为题名后的独立标记(淡红底「新」字,读屏读作「有未读变化」),看过即消失、状态点保持原色。此前一枚点同时表示状态与未读,打开页面满屏红点、看过又变回状态色,读者分不清哪种颜色说的是什么。概览动态里未读题目的最新一行同用此标记。其余(按题聚合、版本对、看过 = 题目出现在窗格里、标读不广播)不变。同批两处呈现:一级分组的进度不再画在分组行底边(满额时读作分割线),改为分数旁的小饼图(扇形表示已得占上限的比例),满额用计入色;新增申报被阶段关闭时,在新增申报的位置直接给出原因并点名当前阶段(无阶段、批次已归档、本阶段不含该项目等分别说明),不再先说「暂不可用」再把原因藏进悬停提示。

**修订(2026-09-26 下午,审查后收尾)**。一、分组进度在「我的申报」各处同一呈现:结构栏、填报要求的「所在分组」与分组页标题旁都是分数旁的饼图,满额用计入色;通栏的条只留给题目自己的条数配额。二、新增申报被阶段关闭时,桌面标题旁也不再放灰掉的新增键,与手机一致,原因只在列表末尾或空题里说一次。三、工作区头部不再称总分「暂定」:参评人本人的页面在实时连接建立后于标题旁标「实时更新」,断开超过片刻标「正在重连」,连接从未建立时不标;批次已归档或本人已移出名单时不标。工作人员视角总分旁写「当前总分」;其实时标记由参评人详情页把连接状态与「已关闭」一并传入工作区后显示(待接)。四、窄面板(手机、平板、桌面三栏)的排序与搜索键同为无边框的键,直接写出当前排序(「最新」「最早」),读屏读出完整的排序名;展开的列表不超出窗口。宽面板的一行工具条放不下全部筛选时(如英文界面的平板),先收窄搜索框,仍放不下就改用筛选可换行的窄工具条,不截断任何筛选。五、数字的逐位过渡只在数值变化时发生,页面载入时的第一个数值直接显示;系统要求减少动效时不做过渡。

**修订(2026-09-26 晚,用户裁决:未读按条)**。上文「红点按题聚合、已读也按题一次清」与修订②「看过 = 题目出现在窗格里」作废,未读的单位改为**一条申报**:

①**只有打开某条申报才算读过该条**:我的申报里它的详情抽屉、它的修改表单(表单顶部带退回理由),以及我的成绩页里它的抽屉;从概览动态或行动卡深链打开同样算。只点左侧题目、题目出现在窗格里都不算,同题下其他申报的未读原样保留。抽屉或表单开着时该条又有新变化,随即记为已读。

②**接口**:`listMyEntries.attention` 与 `getMyOverview.participant` 由 `unreadItemIds` 改为 `unreadEntryIds`;标读由 `PUT me/items/{itemId}/read` 改为 `PUT me/entries/{entryId}/read`,旧路由删除(属破坏性改动,只有站内前端调用)。**旧标签页的后果**(2026-09-27 更正,原写「标读得到 404,无提示、无害」只说了一半):纯代码发布时同装配的旧标签页照常放行,它按旧字段解码 `listMyEntries` 与 `getMyOverview` 的响应,缺了必填的 `unreadItemIds` 即解码失败,「我的申报」与批次概览整页显示读取失败,刷新后恢复;标读得到 404。上线前一次性接受,不保留旧字段过渡。新路由幂等、免阶段门、归档可用,只动本人的申报:不是本人的申报 id 同样回 ok、不改任何行,不泄露申报是否存在;不改 updatedAt、不广播。存储、版本对与 bump 白名单不变,无迁移;记录归类仍是三格都不需要。§30 第 9 条(标读与并发 bump 的竞态)维持现状,只是单位由题变为条。

③**呈现**:题名后的淡红底「新」作废,它读起来像「新题目」。左侧结构与分组页在题名后显示红色计数泡,数字是该题下有未读变化的申报条数(读屏「N 条申报有未读变化」),折叠的一级分组在分组行上汇总显示;申报列表里有未读的那条在行首留白处画红点、首行加粗(读屏「未读」),打开后红点消失、计数随之减一;概览「最近动态」里每条未读申报的最新一行在题名前画同样的红点,标题旁写「N 条申报有新变化」。状态点仍只表示状态。

④**结束而不计分的申报也能打开**。本人放弃、随题作废、行政认定被撤销的申报不在「全部」里,本人列表与工作人员视图一样提供对应筛选(已放弃 / 已作废 / 已撤销),各自只在确有此类申报时出现;当前列表没有显示的未读申报,由它所在的筛选键上的红点指出。打开即读掉,此前随题作废产生的未读在「我的申报」里打不开、概览上一直消不掉,随之消除。随题作废的申报状态词为「已作废」,不再称「已放弃」;判定依据是「申报已作废、非行政来源、所在题目已停用」,题目恢复后同一条读作「已放弃」,精确区分需要服务端带出作废原因(2026-09-28 按现状确认:不做)。

**修订(2026-09-26 晚,用户试用后的反馈:结构栏右侧)**。一、结构栏题目行的状态词只在读者需要动手时画出(待补充、待修改为琥珀色,草稿为灰色,与「待我处理」同一口径);审核中、已通过、未通过、部分未通过、等待认定、自动计入、已停用不再画词,由行首圆点表达,状态词仍读给读屏,鼠标悬停给出「题名,状态,已计入 x 分」。上文①「状态是行旁的文字」据此收窄为「状态是行首的点,需要动手时加一个词」。二、题目行的分数统一两位小数、不带「分」,固定一列右对齐;分组(结构栏、分组页的子分组、填报要求的「所在分组」)统一为「饼图 + 两位小数 + 淡色 /上限」,不带「分」,负数用扣分色;「分」只留在头部总分与分组页标题两处。三、头部的状态统计格可由读者收起,默认展开,按浏览器分别记住参评人与工作人员视图的选择;收起后待处理数仍在「待我处理」键上。

**修订(2026-09-27,审查后续)**。一、**题下只剩结束的申报时,列表直接落在它们上面**。上文④的筛选只在确有此类申报时出现,但题下没有在用的申报时,列表仍停在「全部 0」、中间一句「暂无申报记录」,有未读的那条藏在「已作废」键后面(随题作废时每个名下有申报的参评人都会碰到)。现在「全部」只数在用的申报,没有在用的申报时不出现;列表落在结束的那一类上,有未读的那一类优先,否则按已放弃、已作废、已撤销的顺序取第一个有申报的,落定后即作为读者当前的筛选,读掉那条未读不会让列表在抽屉下面跳到别的筛选;「暂无申报记录」只在题下一条申报都没有时出现。题目仍可申报时,新增入口照旧在列表末尾。二、**结构栏题目行的分数只在有分数时画出**,各行分数的右缘对齐;不再为没有分数的行空留一列(平板英文界面下,状态词、计数泡加这一空列把题名挤到只剩两个字)。题名在变窄时让位,但至少保留前五个字;状态词不随题名收缩(短词始终完整),较长的状态词(主要是英文)至多占该行的三成;上文「固定一列右对齐」据此改为「右缘对齐」。三、**申报行的未读红点与名称首行居中对齐**:桌面宽行照旧挂在行首留白里;窄行(手机、平板、桌面三栏)的留白只有 16px,点离屏幕边或栏分隔线仅 5px,改为立在名称之前。四、**结束于作废的申报不写时间**:本人放弃、随题作废、行政认定被撤销,申报上都没有记下结束的时间,此前行与抽屉头部取最后一个版本的时间写成「4月1日 08:12 作废」,题目几周后才停用时这个日期是错的。现在这三种申报在行与抽屉头部只由状态片说明如何结束,不写时间。若要写出时间,需要服务端带出作废时间与原因(与④一并,2026-09-28 按现状确认:不做)。五、**只开放部分项目的阶段在申报入口处点名开放的项目**:当前阶段只开放部分项目、本题不在其中时,新增申报的位置写「本阶段仅开放：A、B」(超过三个时写前三个并注明另外几个),读者知道该去哪一题申报,而不只是知道本题关着;名称取阶段时间线的范围(未发布的项目不下发名称,全部都未发布时写「本阶段仅开放部分项目」);读不到时间线时仍用原来的「当前阶段不接受本项目的新增申报」。只开放部分参评人员的阶段沿用原说法。六、**地址点名的申报不在本人名下时明说**:`?detail=` 或 `?entry=` 指向本人列表里没有的申报(已删除、链接有误或不是本人的)时,在它本该打开的抽屉位置说明「找不到该申报」并给出返回列表的出口,关闭即从地址中去掉该参数;此前什么也不打开,参数一直留在地址里。只在本页重新读过列表后才下此结论,别处刚提交的申报不会被误说成不存在。

**修订(2026-09-27 上午,审查后续二)**。一、上一段一中「落定后即作为读者当前的筛选」收窄:**落定只在题下没有在用的申报时成立**。题下一出现在用的申报(本人从列表末尾新建的草稿、学校新录入的认定),列表回到「全部」,新申报就在眼前;此前列表停在「已放弃 / 已撤销」上,结构栏与题头写着「草稿」,列表里却找不到这条草稿。读掉落定的那条未读仍不让列表跳走。二、**读者亲手选的筛选**照旧保持,但只对选它时已有的申报成立:此后新出现的申报若被该筛选挡住,列表同样回到「全部」——刚提交的申报不会藏在它出现之前选的筛选后面;该筛选下没有申报了也回到默认位置。三、上一段二中「较长的状态词至多占该行的三成」作废:状态词完整显示,题名先让位到前五个字;只有题名已退到五个字、仍放不下时才截断状态词(此前平板英文界面里,题名只有四个字、右侧还空着,「Needs revision」也被截成「Needs revi…」)。四、**结束的申报在金额位置写「不计入」**:放弃、随题作废、行政撤销的申报,如何结束由状态片说,金额位置不再重复同一个词(紧凑行里此前出现两次「已作废」),与 §32.30 撤销记录在成绩单上标「不计分」同一思路。五、**由管理员认定的题只剩被撤销的记录时**,列表末尾照旧写一句「由管理员统一认定,认定后显示在本页」(工作人员视图写「管理员尚未认定」),参评人知道之后还会有认定;此前这句只在题下一条记录都没有时出现。六、上一段六补:`?entry=` 按本人全部申报查找,地址没有 `open` 或 `open` 指向别的题时,照样打开该申报的修改表单,并把 `open` 就地改为它所在的题;只有本人名下确实没有这条申报时才说「找不到该申报」。「我的成绩」页的 `?detail=` 指向本人名下没有的申报时同样在抽屉位置说明,出口写「返回我的成绩」,关闭即去掉参数。

**32.73 概览是「批次里的这个用户」的桌面,不是参评人首页**(2026-08-21,用户裁决,依据两轮完整咨询意见)。

一、**API 收进 `/me` 命名空间**。`my-entries`/`my-result`/`my-entry-summary`/`my-entry-activity`/`my-entry-reads` 五条路径改为 `me/entries`、`me/result`、`me/overview`、`me/activity`、`me/items/{itemId}/read`——`me` 的含义是「当前用户在本批次内的一切相关视角」,不再是 participant 的别名。`me/entries`、`me/result`、`me/items/{itemId}/read` 仍严格要求参评人身份(非参评人 404 正确);`me/overview` 与 `me/activity` 是 user API,凡可见本批次者一律 200。前端不再无条件挂载参评人请求——审核老师访问概览反复打出 404 的根因是读模型主体定义过窄,不只是前端条件缺失。

二、**overview 双分支**。`/me/overview` 返回 `participant`(unreadItemCount + 待处理 actions)与 `reviewer`(队列待审数 pendingCount + 本人发起且已回复的补件数 answeredAskCount)两个分支,无该身份的分支为 null——「不是参评人」与「参评人无事可做」是两个不同的领域事实,禁止用 200 空对象混同。分支有无以 capabilities(personal/review)判定,不看当前阶段是否开放填报。

三、**活动流是跨身份的用户动态,不是审计日志**。`/me/activity` 主体为 tenant+batch+user,双视角 UNION:参评人视角 = 自己申报的故事(原 §32.72 词表);审核员视角 = **本人亲自做出的审核行为**(通过/退回/提请复核/复核意见/发起与撤回补件)加「我发起的补件被回答」(supplement-answered)。共享队列里他人处理掉任务**不入流**;系统机播(stage-skipped、assignee-not-found 等)不入流;完整历史仍在申报详情与审核过程页。词表新增三种:`review-stage-approved`(环节通过,与终局 `review-approved` 文案分开——「你在本环节通过了…」不得写成「你通过了…」)、`review-opinion-rejected`(复核中的退回意见)、`supplement-answered`。行上带 `perspective`,支持 perspective 过滤(游标带过滤指纹);去重规则:对象是自己的申报时审核行不生成(参评人行独占),一件事永不说两遍。

四、**放弃/撤回单条化**。withdraw 现在写 entry_events `withdrawn-by-submitter`;活动流不再把审核轮的 `cancelled-by-submitter`(机制性关轮记账)解读为用户动作——此前「审核中放弃」会同时打出「你撤回了申报」+「你放弃了申报」两条(已红验)。

五、**时间与并发的两条明确化**。desk 面端点(actions 与 activity)时间一律服务端 to_char 输出 UTC ISO(`YYYY-MM-DDTHH:MM:SS.mmmZ`),前端删除对 PostgreSQL `timestamptz::text` 形态的修补;attention 的并发保证按实措辞——同事务串行化下 bump 后必亮,跨事务真并发的严格保证(客户端声明所见版本)列入 §30 待裁决,文档与注释不得声称超出实现的强度。

六、**概览页结构**(2026-08-22 依设计稿 2a/2b 定稿,取代此前「原三件套」暂行结论;现行结构见 §32.128)。页内不再有阶段上下文条——当前阶段与倒计时归工作区顶栏,正文直接从事项开始;阶段进度用原组件:桌面右列 BatchFlow(276px,粘性),移动端「阶段进度」标签 + BatchFlowStrip 横条置于事项之上。页头说明保持默认提示(站位句上移方案试行后由用户撤销)。审核行带第二行明细:待审核行列队列的计分分组计数(学业加分 3 份这类),已回复行列人名与题名——overview 的 reviewer 分支为此扩展 queueGroups 与 answeredAsks;participant 分支从未读计数改为未读题目 id 集,动态里未读题目的最新一行戴红点(判定沿用 §32.72 的版本对,概览只消费);计数句由 id 集长度派生。事项行整行可点,按申报/审核分组(仅双身份显示组标签),行内动词(去补充/去修改/开始审核/去查看)是同一入口的键盘可达把手;空状态收成小卡一句话。动态一条三行:题名行(桌面右缘身份词,移动右缘时刻)、句子行、原话引行(细线引栏,reason 与 comment 依次),按日分组,桌面左列时刻,不再有点轨;移动端动态标题行粘顶携带筛选;两区之间以边距分隔不画线;字号收敛到项目字阶(text-sm 主行、13px 副句、text-xs 元信息),筛选用原生 shadcn Tabs 不改内样式;PhaseContextBar 组件保留在库中备用,本页不再挂载;左列为跨身份桌面:「需要你处理」并列参评人琥珀卡(去补充/去修改)与审核员行(N 份待审核→开始审核、N 条补件已回复→去查看,直达审核页对应视图),空时收成一行轻提示;「最近动态」为按日分组(今天/昨天/日期)的纵向时间线,时刻列+节点轨,自己的动作空心点、外部变化实心点、终局判定留极轻语义色,行首题名+身份词(申报/审核,仅双身份用户显示,亦是流内筛选项),句子后跟 reason/comment 副行(补件说明不再丢失);无限分页(useInfiniteQuery,SSE 失效整组重读,修复手写游标在末页后复现「查看更多」的缺陷);页面不使用「·」分隔符。纯管理员两分支皆 null,桌面整体隐去,只读进程。

**修订(2026-09-26 晚,用户裁决:批次说明)**。六中「正文直接从事项开始」补一处:批次设置里的说明(`description_md`)显示在概览正文最上方、「需要你处理」之前,所有能看到该批次的人(含纯管理员)都看得到。按纯文本显示、保留换行,不渲染 Markdown(§19 的 sanitize 要求因此不触发);超过 4 行时折叠,可展开全文;为空或只有空白时整段不显示,也不提示管理员去填。设置页的字段名由「备注」改为「批次说明」。批次列表不显示说明。

**修订（2026-11-10，用户裁决：动态分页与更新）**。六中的无限分页改为带总数和末页跳转的页码，筛选及页码保留在地址中。读者停留期间，检测到其有权看到的动态内容发生变化时显示“动态有更新，点击刷新”，不自动替换当前页；点击后刷新当前页并保留筛选和页码。更新可能包含修改、移除或多个并发操作，无法准确计算新增条数时不显示数量。实时断线期间定期检查，重连时重新检查。页码仍表示当前数据中的位置，不承诺跨更新保存历史快照。

**修订(2026-09-26 晚,用户裁决:批次管理待办)**。六中「纯管理员两分支皆 null,桌面整体隐去,只读进程」作废:批次管理者在「需要你处理」里另有「批次管理」一组(暂无审核人、审核流程走不通、名单与授权的组织侧变化),纯管理员因此也有桌面,只是没有「最近动态」;侧栏三个管理入口带警示圆点。见 §32.97。

**32.74 申报摘要是统一领域概念;动态深链由服务端裁定;合议投票入流;「全部测评」不是返回**(2026-08-23,用户裁决,依据完整咨询意见)。

一、**一条申报如何被简短识别,只有一个答案**。新概念「申报摘要」(entrySummary):管理员在条目 displayConfig 配置 `entrySummary.fieldIds`——**最多 3 个、有序、只许非附件字段**,第一个为主;不做模板字符串、不做正则(字段增删改名、空值、转义、坏模板、旧版本解释,全是为伪灵活性引入的真问题)。统一投影 `projectEntrySummary`(src/entry/summary.ts,纯模块,服务端与浏览器同源 import):配置态按配置序返回、**空值保位**(表格列稳定);未配置回退「表单序前 3 个非附件且非空的字段」——不是旧的机械前三(附件与空值占位挤掉真正的识别字段);全空返回空集,界面回退条目标题。消费面:我的申报纸面 lead/sub(副识别不再 max-md 隐藏,line-clamp 保留)、审核队列/同题条 values(附件不再占位,attachmentCount 另有其列)、概览动态逐行 identity 行(服务端按 entryId 批量投影随页返回)。配置校验:fieldIds 必须指向存在的表单字段身份(id,旧表单为 key)、去重、≤3、拒附件。

二、**动态的门由服务端裁定**。/me/activity 行上的 instanceId 只在「该轮仍活着且按队列同一谓词(mayActOn)此刻仍可开」时下发,否则为 null——历史审核行为点进 404 的根因是前端把 instanceId 当成通行证,而 getReviewInstance 的读边界(只许当前可审者读)是有隐私含义的、不放宽。参评人行不再携带 instanceId(入口是申报本身)。前端只给有门的行 hover 与指针。

三、**合议投票入流**。合议中的通过/退回只写 review_votes(终局事件 actor 为 null),此前从「我的动态」整体消失。词表增 `review-vote-approved` / `review-vote-rejected`,文案严格说投票不说终局(你投票通过了/你投票退回了{who}的申报)。

四、**「全部测评」是目的地,不是返回**。顶栏左上 ArrowLeft 实际是去批次列表:桌面改文案「全部测评」(箭头与词同现,不再被读成浏览器 Back);移动端整个快捷入口撤除——批次切换器菜单底部本就有同一扇门,语义在所有设备一致,只是窄屏少一个会造成强烈误触的冗余入口。禁止把它在移动端静默改成 history.back(深链场景会把人甩出应用)。

原则(两案同一条):**不许让 UI 依据「恰好排在第一的东西」推断语义**——表单第一字段不默认是申报身份,左上第一枚箭头不许看着像返回、实际是列表。

五、**摘要里的数字与本条计分只说一次**(2026-09-25 设计稿,「我的申报」重做)。申报列表的行由摘要投影给出主副识别,右侧一列是本条金额与一个词(已计入 / 通过后计入 / 已扣除 / 不计入,已撤销的行政认定写「已撤销」)。摘要中的数值字段(integer / decimal)若等于本条已计入的金额,不再出现在行标题里,只在右侧出现一次;不相等时带上字段名作为标题的一部分(「课程加权平均分　95.02」,右侧「9.50 已计入」);整行只剩这样的数字时,用该字段名当标题。只作用于列表的呈现,投影本身(`projectEntrySummary`)与其他消费面不变。同一套行与抽屉由参评人自己的「我的申报」和工作人员在参评名单里查看某人的「申报」共用(同一组组件,按读者区分可用操作),版本号只在申报详情里出现,列表行不再写「第 N 条 / 第 N 版」。字段名与数值之间、主识别之后各副识别之间的连接由前端 catalog 按语言给出(中文用全角空格),不写死在投影或行模型里。从「成绩」页签点一条计分跳到申报时,右侧窗格与结构栏总是跟到该申报所在的题,不停留在之前看的题上。以下三项是实现工作人员视角时所定,设计稿没有画出、用户原话也没有明说,2026-09-28 用户按现状确认:工作人员从参评名单点进某人,默认落在「申报」页签(用户原话「点进一个学生后直接用我的申报页的布局给管理员查看」可以这样理解;「成绩」页签由地址 `view=score` 打开);用「上一位 / 下一位」换人时保留当前页签与所看的题,只清掉打开着的那条申报,便于逐人看同一题;页头与名单行的单位路径同一规则:冻结 lineage 自下而上存储,显示时从上往下读、去掉全批共有的根,读不到名字的一级以「…」占位而不是省去(`client/roster/unit-path.ts`),页头的单位名按结果页名单的读取(`reading=accounts`、`status=all`)取得,已移出的人所在单位也能读到名字。

六、**审核台的同题其他申报可整条读取**(2026-10-15,用户裁决)。同题条仍只用摘要识别各条;审核人点开其中一条时,按需读取该条最后一次提交的版本,显示全部字段和附件(`GET /assessment/review/instances/:instanceId/siblings/:entryId`,不再随审核详情一并下发)。读边界跟随当前这一轮:能读该轮的人(参评人本人、该轮当前可审者、批次管理范围内的人员)可读同一参评人在同一题目下已提交的其他申报,草稿与已作废的不开;附件授权同步增加一扇门:被引用文件的申报最后提交版本所在的同题申报上存在仍在进行的轮次,且读者能读该轮。该轮结束,这扇门随之关闭。只读,不扩展任何写入。

**32.75 申诉的对象是当前生效的结论,不是历史上任何一次裁决**(2026-08-22,用户裁决,依据对抗审查发现)。

对抗审查发现 `appealReview(instanceId)` 只校验目标轮次「已完成且结论为通过/驳回」与「该 Entry
当前没有 open round」,不校验它是不是**当前**结论。裁决:这是状态机边界上的真实缺陷,不接受
「允许申诉历史任一结论」的解释。

理由是现有聚合模型本身已经这么说了:Entry 对外暴露 appeal capability 的条件是
`status ∈ {approved, rejected} && currentReviewInstanceId !== null`,即「申诉当前这条 Entry
的当前结论」,而不是「从历史审核记录里任选一个结论申诉」。**历史负责解释「怎么走到现在」,
只有 current 指针决定「现在还能对什么做动作」。**

事故形态:Round 1 驳回 → 参评人改材料 → Round 2 通过。此时 `appealReview(Round 1)` 仍被接受,
新 appeal 轮次复用 `row.revisionId`(把旧版材料重新推上台),并
`setEntryState(from: ['approved','rejected'], to: 'in_review', currentReviewInstanceId: opened)`
把已由 Round 2 确立的 Entry 拖回复核——**旧结论越过后来已生效的事实夺回当前 Entry 的控制权**。

不变量:

```
appealable(instance) iff
  instance.id === entry.currentReviewInstanceId
  && instance.state === 'completed'
  && instance.outcome ∈ ('approved','rejected')
  && 无更新的/进行中的轮次
```

核心是 `entry.currentReviewInstanceId === instanceId`;写路径**同时**校验
`entry.currentRevisionId === row.revisionId`——正常数据不变量下前者蕴含后者,但申诉的语义就是
「对当前这份材料当前生效的结论提出异议」,写路径做这一层显式校验值得。

错误码独立为 **`decision-superseded`**,不并进 `nothing-to-appeal`:这是一个有用的并发/stale UI
错误,界面可以明确说「该结论已不是当前结果,刷新后可查看最新进展」。

**校验位置在事务里、批次锁之后的重读上**,不是函数开头的普通前置查询:申诉是 Entry 上的状态
转移,与其他转移共用批次锁串行化。顺序为 locate → transaction → lock batch → 重读 instance +
entry → 确认是当前结论 → phase/appeal gate → 建 appeal round → Entry → in_review。

若将来真需要救济历史裁决,那是**另一个概念**(DecisionAppeal / CorrectionCase,targetReviewInstanceId,
先改变那次历史裁决的业务评价,再由一套 reconciliation 规则决定是否影响当前 Entry),
不是现有 `appealReview()` 能表达的「重新跑一轮审核」;当前没有这个需求,不建。

**32.76 申报入口在渲染前就穿上阶段闸门;撤回在提交关闭时是单向门;阶段切换进实时事件**(2026-08-23,用户裁决)。

用户验收发现三处「按钮先请求后被拒」的体验缺陷,裁决全部按「能力与选项走服务端」补齐:

一、**`listMyEntries` 增 `filing` 块:按题下发 create/submit 的阶段可用性**(`{itemId, create, submit}`,
三态 actionAvailability,available/blocked+reason)。这是**申报动作在任何条目存在之前**的门禁答案,
供「去申报/一键声明」按钮与 EntryDialog 的「保存并提交」在渲染时就穿上拒绝(禁用 + tooltip 说明),
而不是等模态框填完才吃 toast。结构性原因(配额满、行政题、题目作废)仍归前端本地判断——filing 只
回答阶段与授权维度(**修订 2026-09-26,§32.93③**:另回答「普通路线对本人无处可立」这一前端算不出的结构性原因)。服务端实现为 `participantGates`:roster 与 gate view 各查一次,逐 (动作, 题目)
纯函数 `decide` 细化——**顺带修复既有缺陷**:此前 gates 整请求只问一次且不带 itemId,item-scoped
补充期会把全部条目动作一刀切 blocked(`item-out-of-scope`),连范围内的题也关上;现在按题作答,
补充期恰好放行它所指定的题(filing-gates.test 钉住两个方向)。

二、**撤回确认在「本阶段提交已关闭」时换 destructive 语气**:EntrySheet 的撤回 ConfirmDialog 依
filing.submit 判定——submit 非 available 时,撤回是单向门(草稿在本阶段无法再提交),确认框转
destructive 并明说后果(`assessment/entry/withdraw-final-hint`);submit 开放时保持普通确认。
服务器没给出 filing 行(旧 harness、题目已不在活跃集)不当作关闭,不误吓。

三、**EntryDialog 的「保存并提交」按 filing.submit 禁用**(保存草稿不受影响)——「阶段收草稿但不收
提交」是合法 profile,界面照实呈现两个半边。

四、**`phase-changed` 进 batch live 事件**(部分取代 §32.68「巡检 v1 不发事件」中对阶段边界的沉默):
手动 `advancePhase` 在事务内广播;调度器 `sweepDueBoundaries` 物化了任何边界也广播(≤1 分钟)。
连接过滤上 phase 变化对任何可看批次的人都可见。四个订阅页把它当 `sync` 级处理(整组失效重读)。
服务端闸门本就按时钟即时翻转,此事件只负责把「已翻转」告诉还画着旧界面的浏览器;轮询兜底不变。
「我的申报」工具栏的手动刷新键顺带补上 getBatch 失效(此前漏掉阶段标头)。

**32.77 审核认定(Recognition)落地为独立事实;§32.4 与 §32.57 随之重新界定**(2026-08-29,用户裁决)。

`docs/assessment-formula-recognition.md` 定案为「材料 → 审核认定 → 严格类型参数绑定 → 确定性
计分函数 → 精确计分」的实施蓝图。本条把它对既有裁决的改写正式登记:

一、**§32.4「审核不定分」修订**:approve 决定可以携带受冻结 Schema 约束的 Recognition,包括
reviewer-only decimal 等政策授权的人工核定参数;但 ReviewDecision 不直接写最终 amount,审核人
永远不能直接修改 Breakdown/总分——amount 必须由冻结的 Calculator/Formula 产生,再进入
Aggregator/ScoreGroup。administrative record 继续表示「工作人员直接登记事实」,不再承担
「所有人工定值」的唯一通道。§32.4 尾句预留的 `range` 计算器由 Formula 取代,不再实现。

二、**§32.57 重新界定**:该条预留的 ReviewAdjudication 即 Recognition,且升格为**独立于
`EntryRevision.payload` 的正式 append-only 事实**(`entry_recognitions`),不是对学生 payload
的修改或覆盖;「计分读生效事实」的边界不变——改动仍只发生在输入收集段,`calcParticipant`
不动。`suggestedPayload` 仍然只是驳回时的只读建议(§32.2 照旧),与 Recognition 语义相反,
两者并存、互不替代。

三、**实施裁决**(已由 §32.118 取代):`@qualy/formula` SDK 手写零第三方依赖(蓝图 §8 原 TypeBox 建议不采用),
`@qualy/value-schema` 的受限 JSON Schema 是唯一运行时合同;蓝图第四阶段拆为 4a(发布闭环 +
服务端完整诊断)与 4b(Monaco + native TS7 LSP,非发布安全门禁);公式 typecheck 的临时
tsconfig 不启用 @effect/language-service。施工按蓝图 §38 分阶段推进,第一批为 value-schema →
formula SDK → sandbox → formula 插件 4a,不触及审核链与 assessment 表(那是后续批次)。

**32.78 网页批量行政认定是 record 的目标集合物化，不是 import，也不是动态组织规则**（2026-09-18，用户裁决）。

§13 原写「批量预留 'import'」、§27 原写「批量行政导入的入口留 source=import」，合起来会让实现者
合理得出「单人=record、多人=import」。该分界不成立：网页上一次给两个人认定，不该仅仅因为人数
从 1 变成 2 就获得文件 provenance。本条重裁分界，并冻结这条能力的不变量。

一、**source 的分界是入口，不是人数**。工作人员在产品内直接作出的行政事实是 `record`，外部文件
导入的是 `import`；后者的文件与行关系本身是来源凭据，所以只有它允许逐行人员、材料、认定值各不
相同。§13、§27 已同笔改写。

二、**两种选人方式都只看本批次人口**。「选择参评人员」与「按组织选择」解析的都是当前批次的
`BatchParticipant` population，新增目标只允许 `status='active'`。行政认定不从全局用户库选人再由
服务端过滤——它从一开始看到的就只有本批次的人，服务端提交时仍然重新证明权限，picker 永远不是
授权。

三、**组织语义按冻结锚点解释**。「按组织选择」依据 roster 冻结的 `anchor_path` / `anchor_lineage`
判断归属，不是用户此刻在 IAM 里的实时组织位置：批次建立时锚在软件 2301 的学生，此后转入 2302，
在这个批次里仍属于 2301。节点显示名可以解析当前 `OrgNode`，好让改名不留下一堆旧称呼；**membership
判定不得因此改用实时组织**。这是 §9「scope 是人群的定义、roster 是人群的事实」的直接推论。

四、**选人只负责本次找人，确认即物化**。目标集合在管理员确认那一刻解析完毕并冻结。操作记下的
target 说明（组织节点、用户类型）**只作领域历史与解释，永不参与后续求值**——它与 `roster_imports`
「a record of an act, not a definition」同构。因此它不是一条动态规则：此后转班、组织调整、
roster `active→excluded` 都不改变已经产生的认定，后来加入该组织的人也不会自动获得。

五、**preview 允许显式减法，operation-level 阻塞不能绕过**。预览逐人检查 participant-level
blocker（已达 `maxEntries`、已非 active、超出 recorder reach 等）并列出，管理员可以明确排除这些
对象后继续；而 item revision 已变、批次归档、行政录入阶段关闭、recognition contract 不可用这类
operation-level blocker 使整个操作失败，**不得靠排除人员绕过**。

六、**并发保护校验集合身份，不是数量**。管理员最终确认的是一组具体的 participant，不是「随便 N
个人」：`A B C D` 变成 `B C D E` 时数量不变而集合已变。因此以 `expectedTargetFingerprint`（对排序
后的 participant id 集合取 canonical hash）作无状态乐观并发 token，显式排除项随请求一并提交，令
服务端能复算出管理员确认过的那一个集合；**count 只用于展示，不得作为并发 token**。fingerprint 不
引入任何持久化机制。

七、**写入原子**。最终确认的 N 条 record 要么全部写入、要么一条不写，禁止客户端逐条请求造成部分
成功。这与行政导入的 all-or-nothing 同一哲学。

八、**一次批量操作必须留下可恢复其实际目标集合的领域历史**，并能从该操作追溯到它实际生成的每一条
Entry。批量撤销沿这些已物化的记录进行，**绝不按 target 说明或当前组织重新求值**——否则会撤到从未
获得该认定的人，同时漏掉已经转走的人。其中已被单独撤销的条目不再重复撤销，其余当前仍有效的条目
原子撤销，与导入撤销的现有语义一致。具体表名属实现层，本文不钉死。

九、**与禁止网格编辑的关系**。这条能力只有「一份内容 × 一组对象」，没有网格、没有逐人差异。它不
得演化成逐人不同内容的在线 Excel，也不得触碰 `source='student'|'proxy'` 的既有学生材料——§28
「绝不替学生修改已填内容」不受本条影响。

**32.79 项目编辑页重做：处理方式显式三选一、录入方式多选、认定字段是关联申报字段的唯一配置源**（2026-09-20，用户裁决，依据 docs/archive/designs/item-editing.md 的完整讨论与设计稿 3a 至 3g、4a 至 4g）。

一、**处理方式不落库，由既有事实推导**。`review | direct | automatic` 三选一：automatic ⇔ `itemType='constant'`；direct ⇔ `reviewPolicy.mode='none'`；否则 review。切换到或离开 automatic 只在题目 draft 且无条目时允许（服务端 `item-type-frozen`，`updateItem` 因此接受 `itemType`）。`declaration` 题型不再新建：evidence 允许零字段，参评端零字段即"确认申报"；存量 declaration 继续可读可编辑，打开不改型。

二、**`entryChannels: ('participant'|'administrative')[]` 取代 `entrySource`**。列 `entry_channels`（jsonb）；迁移回填 constant→`[]`、student→`['participant']`、其余→`['administrative']`，`entry_source` 列删除。非 derived 题至少一个通道；已有条目后不得移除通道（`entry-channels-frozen`）。createEntry 按"申报对象是否本人"分门：本人走 participant（`entry.create`），他人走 administrative（`entry.record`）；门未开则拒 `entry-channel-closed`。`recognitionSourceOf`：derived→`none`；participant 且无审核→`automatic`；participant→`review`；否则 `administrative`。

三、**认定字段是关联申报字段的唯一配置源**。名称、说明（存于 `refinement.description` 注解层，算术不读）、认定范围（`refinement`）都在认定字段面板改；被关联的申报字段在保存时由编辑器按认定 schema 写出（类型、边界、选项值），服务端保留 ⊆ 校验不放松。选项模型 `{id?, value, label, enabled?}`：id 与 value 由系统生成，用户只改 label；停用的选项保留 id、value、label，投影按 id 重映射，enum 只含 enabled；关联已有单选字段时一次性确认选项对应关系（设计稿 4e），确认后申报选项保留 id、value 对齐公式值、名称改为认定字段的名称。解除关联后申报字段以当时的形状独立存在。

四、**证据字段扩展**：所有字段 `description`（填写提示）；text 增 `minLength`、`pattern`；新增 `boolean` 类型；required 的 text 至少 1 字。摘要字段不含 attachment 与 boolean。

五、**行政认定只问一次**。record 与 import 的模板、表单不再重复询问被直接绑定的申报字段；服务端由认定值填入 payload（`fillBoundEvidence`），~~只对 assignment 为 direct 的绑定，需要转换（如整数进小数）的绑定仍照常询问~~；需要转换（如整数进小数）的绑定只询问申报字段，认定值由服务端换算，同样不问两次（2026-12-25 施工时调整）。

六、**公式发布门**：每个参数必须有 title、每个选项必须有 label，且默认语言下互不重复（`parameter-title-missing`、`parameter-title-duplicate`、`choice-label-missing`、`choice-label-duplicate`）。

七、**与设计稿的已知偏离**（三处，均已实现为本条所述）：① direct 模式的 reviewPolicy 是 `{mode:'none'}`，服务端不接受任何环节，记录与审核页因此不显示复核流程（设计稿写"只留复核流程"）；② 计分方式在页面内直接选择，固定分值就地填写，公式选择框只负责选择公式与发布版本；各计算器仍通过自己的编辑器槽位呈现，公式名与版本由 formula 插件展示，core 不读公式名；③ "取消勾选已被认定结果使用的选项"的前置拦截（设计稿 4g 第一个对话框）前端没有计数数据源，改为保存时由服务端拒绝并翻译展示。

**32.80 认定预览：审核人填写认定值时即按决定路径判定并算分**（2026-09-20，用户裁决；计算位置已由 §32.126 修订）。审核通过对话框在认定值每次变化后（停顿约 0.4 秒）调用 `POST /assessment/review/instances/{instanceId}/determination-previews`，服务端以**与 decideReview 完全相同的顺序**回答：契约对值的问题（`issues`，含 `missing`/`unknown`）、公式对这组值的拒绝（`refusal`，公式自己的话）、或算出的分值（`amount`，按题目当前版本的计划评估）。预览只读、不写任何行、不计入 settlement 指标；只有能对该轮作出决定的人得到回答，其余人得到 `ASSESSMENT_REVIEW_NOT_FOUND`。对话框同时把参评人的申报内容（选项按标签、布尔按是/否、附件按文件）放在认定表单左侧；服务端提交时仍照常判定，预览不是提交的授权。

**32.81 参评填报与审核建议一律使用产品自己的控件**（2026-09-20）。EvidenceForm 的选择、布尔、日期字段与驳回建议表的同类字段改用 `Choice`/`DatePicker`（日期带材料窗口与字段自身边界的交集为可选范围）；可选的选择/布尔字段以"未填写"作为一个选项回到未作答，`UNANSWERED` 哨兵永不进入 payload。审核页申报内容列按表单自己的词展示值（`displayValueOf`），不再显示 `provincial` 之类的稳定值。

**32.82 用户详情中的测评（2026-09-20；修订 2026-12-27）**。~~用户详情升级为布局契约 `user-detail-shell/v1`，assessment 以两张自己的页面参与~~ 用户在用户页右侧打开，assessment 以两个分区参与（见 docs/notes/ui-composition.md「用户详情的分区」），概况右侧另有参评批次摘要；接口与读取范围不变：**参评批次**（`GET /assessment/users/{userId}/batches`：该人所在的 roster 行，附成员状态、加入/移出时间与当前所在单位名；行集 = 读者本人可见的批次，即 `visibleTo`；**查他人时只认管理或工作于该批次，同为参评人不构成可见**（修订 2026-09-25，裁决 #21））与**申报记录**（`GET /assessment/users/{userId}/entries`：该人的 entries，~~仅在读者**管理或工作于**的批次内可见~~ **逐条遵守与 `getEntry` 同源的读取规则**（修订 2026-09-25，裁决 #21）：本人、该批次的名册管理者、覆盖该参评人的 `assessment.entry.redetermine` 持有者（§32.91②），以及行政条目（record / import）上覆盖该参评人的录入持有者；四扇门整体下推进 SQL，与 `mayReadEntry` 一一对应——同批次的其他参评人与以其他身份在批次内工作的人一条也看不到；**修订 2026-09-29**：去掉录入门、加入 `assessment.entry.read-all`，从未提交的草稿只对本人列出，见 §32.98③⑥）。两个分区的可见性均为 `assessment.batch.manage`。**参评资格仍不进 RBAC**：参评批次列的是 roster 成员身份，与「他作为工作人员在哪些批次有授权」分开——后者由「权限」分区中仅在指定业务内有效的角色承载，assessment 登记 `assessment/batch-grant` presenter 把 `assessment/batch/<id>` 解释为「来自批次 X」并深链到批次页；查批次名走 `getBatch`，无权则只说「来自一个测评批次」。IAM 通用撤销端点拒绝这类授权（`GRANT_RESOURCE_BOUND`），撤销只经 removeStaff（`batch_access_sources` 保留历史指向）。auth 不聚合任何测评数据。

**32.83 项目编辑页：实时校验、错误归位、步骤先编后入链（2026-09-20，用户裁决；⑦⑧⑨中关于布局的部分已由 §32.114 取代）**。
①**实时校验端点**：`POST /assessment/batches/{batchId}/item-checks`（`checkItem`）对一份正在编辑的配置给出**与保存完全相同的判定**——同一条 `normalizeScoringAuthoring → issuesOf → compiledCandidate` 路径，拒因原样作为 `issues[{path, reason, handle?}]` 返回，**不写任何行、不 mint 任何持久 id**（新认定用占位 id，回答里以 `handle` 指回草稿行，因为保存期的 id 此刻并不存在）。编辑器在输入停顿约 0.6 秒后询问；授权与保存同口径（`requireRosterReach`），无权者得到 `ACCESS_DENIED`。固定值是否落在参数范围内、认定缩小范围是否仍可达成、关联字段能否承载认定，都由它回答；前端本地另用 `checkField` 对固定值做同码判定（此前只 `materializeField`，不查范围——固定值越界无人报错的根因），两边的 `constant-*` 拒因落在同一槽位、同一句话。
②**错误归位，不再有通用报错**：服务端每条拒因按 path 映射进与本地校验相同的槽位（输入框红描边 + 控件下一行红字、区块右上角计数、页签红点、band 右侧胶囊）。保存被拒时页顶出现失败清单卡（逐条：位置 / 内容 / 前往，修正一条少一条，清零即消失）；**无法归位**的失败（他人先保存、项目已停用、批次已归档、无权限、项目已删除、计分服务不可用、与已认定记录不兼容、无槽位的拒因）用说明卡陈述发生了什么与可做的事（重新加载 / 覆盖保存 / 重试），白底红标，不用整块红底。`reason-required` 不作为报错，而是直接弹出理由对话框。
③**保存键的规则**：已填内容**有误**（红）时保存不可点；仅**待完成**（黄）时可点，按下即跳到第一处并就地说明——待完成是引导，有误是拦截。
④**申报字段有自己的名称**：关联字段保留自己的 `label`/`description`，不再被认定名覆盖（审核后生效下二者面向不同读者：参评人读字段名，审核人读认定名）；提交即生效下字段即认定，改名同时写回认定名。解除关联时字段保留自己的名称。
⑤**审核步骤先编后入链**：步骤在面板里对本地副本编辑，名称、层级、审核角色齐备才允许「添加 / 完成」，缺什么在对应控件下说明；取消则链条不变——链条里不再出现不完整节点。此前已存库的不完整步骤仍会被标红并拦截保存。顺序调整与删除移入步骤面板。
⑥**对设计稿的一处偏离**：设计稿 5d 写「某层级有单位没有审核人时保存不可点」。不采纳为拦截——审核人是**实时层**事实（§32.35 三层冻结梯度：人员实时），配置期的空缺由补任命与巡检自愈（§14），服务端保存也不拒绝；界面照设计标红并写明缺口数量，但不挡保存。
⑦**列表展示**（`displayConfig.entrySummary`）回到申报表单下方作为独立区块，不进 Sheet、不折叠。参数说明（description）在参数名下方，描述的是参数而不是旁边填的值。审核步骤一词在 `assessment/items/*` 文案中统一为「步骤」。
⑧**更换公式两步式（设计稿 5c）**：外框归 assessment（`ScoringMethodDialog`：选择公式标题、关闭，固定 720×560，列表内部滚动，两步等高）；固定分值与公式的切换放在页面的计分方式下，固定分值就地编辑；切换为公式只改变草稿中的计分方式，尚未选择时显示选择入口，由按钮打开选择器，未配置完整时不能保存。取消选择保留当前草稿，已有公式的更换也仅在确认版本后应用。桌面编辑器的三个区域采用等宽、占满左栏的导航，基本信息填写区使用右侧内容区的完整宽度；检查器在左栏导航下方呈现为无胶囊边框的提醒行。窄屏保留紧凑横向导航与检查器，吸顶背景覆盖卡片外沿，滚动时内容边框不穿过导航；各区域的状态标记保留。内容归公式插件的 `CalculatorEditor`——第一步一行一个公式（名称、说明、参数标签、最新发布、「当前」标记，可按名称或说明搜索），第二步是该公式的发布历史（发布名或「第 N 次发布」、发布说明、日期、「当前使用」「最新发布」标记），底部一句话预告影响后由「更换为此版本」一次完成选择与应用。为此 surface 契约加两处：`CalculatorAuthoringOption.confirms: 'itself'`（该计算器的编辑器自己走完并确认选择，外框不再画确认键——一个选择两种完成方式会让人不知道哪个算数）与 `CalculatorEditorContext.chooser { commit, close }`；`listFormulaBindingOptions` 的每个选项补 `releaseNotes` 与 `inputSchema`（参数标题取决于读者 locale，只有浏览器知道）。**偏离**：接口只给出本批次今天可绑定的版本与题目当前绑定，所以「仅草稿」的公式与已停止绑定的历史版本不列出（设计稿画的是灰掉）——不可选的东西不出现，管理入口在底部「管理公式」。
⑨**其余界面裁决（同日用户逐条指示）**：Banner 中的处理方式标签**只展示**，不提供下拉切换（切换只在基本信息页的卡片上，那里写明了后果）；已发布项目上被锁定的处理方式卡片悬停给出原因；「每人可申报条数」与「多条申报计分方式」统一为一列单选，数字输入框只在选中需要数字的那一项时出现在其**右侧**（「不限条数」没有输入框，不再出现灰掉的框）；参评人员预览中的输入控件写明由谁填写，字段一律用自己的名称；胶囊「配置无误，可以保存」。

**32.84 已有认定与在审轮次：拒因说明到认定字段，编辑时即判定，能锁就不让取消（2026-09-20，用户报告后裁决）**。
现象：已有认定记录的项目，取消某认定字段的一个选项后保存被拒，界面只说「计分方式的设置不被接受」。三处成因各自修正：
①**拒因只点名记录**——`scoringConfig.recognitions:<entryId>` + `strands-existing-recognition` 说的是哪条记录会悬空，没说挂在哪个认定字段上、为什么；管理员无从得知该恢复什么。现在保存被拒时**先给成因、再给记录**：每个受影响的认定字段一条 `scoringConfig.recognitions.<recognitionId>`，reason 四选一：`strands-determined-value`（已认定的值不在新范围内，附 `values` 与 `count`）、`strands-determination-missing`（已认定的记录没有新增的这项认定）、`strands-determination-removed`（已认定的记录带着被移除的认定）、`strands-open-round`（有轮次在审——轮次按开轮时的契约判定，§32.62，其契约允许的任何值都仍可能被认定，所以审核结束前不能缩小，也不能新增）；逐记录的旧条目保留在其后（日志与排查仍要知道是哪几条）。`ItemConfigInvalid.issues` 为此加两个可选字段 `count` / `values`——值是管理员自己配置的选项值，不是行数据。
②**只在提交时判定**——该判定原先只在保存路径的 `impactUnder` 里。现抽成 `strandingUnder`，保存与 `checkItem` 共用；实时校验只回成因（界面有认定字段的行，没有「某人的记录」的行）。**仍只能在保存时判定的**：按新规则对已认定记录试算（`ItemScoringIncompatible`）——要在事务外跑公式，不进实时校验；以及版本冲突、修改理由。
③**能锁就不让取消**——`checkItem` 另回 `standing`：每个已存认定字段下 `determined`（已被认定的值）与 `pending`（在审轮次的契约仍允许、尚无人认定的值）。认定范围面板（审核后生效的认定字段面板、提交即生效的关联字段面板共用 `RangeEditor`）里，这两类选项在选中状态下**不可取消**，行尾锁形图标悬停说明原因；已经不在范围内的选项随时可以加回（放宽永远合法）。数值、文本范围无法逐值上锁，由①②的就地报错承担。
④**归位兜底过宽**——前端对不认识的 `scoringConfig*` path 一律归到「计分方式」，这正是「片面」的来源。现在 `scoringConfig.recognitions*` 归认定字段区块、`scoringConfig.bindings*` 归公式参数区块，只有 calculator 自身的 path 才归计分方式；三个区块各自有区块级错误行。提交即生效下没有认定字段列表，认定字段的拒因落在它的关联申报字段行上。
⑤**在审轮次不再挡住缩小取值范围（2026-09-21，用户裁决，修订①③）**。原规则「有轮次在审，审核结束前不能缩小」在持续有人申报的项目上永远等不到——旧范围不关，新轮次就继续按旧范围开出来，管理员永远无法停用一个选项。裁决：**从改完那一刻起的新提交不能再用该选项，在审轮次不挡保存**。`strands-open-round` 现在只拦**形状**变化（认定字段被移除、新增、换类型——审核人面对的表单新方案根本读不了）；同名同类型字段的取值收窄放行。安全性由既有机制承担：决定路径写入认定前按**当天的方案**求证（`proveDetermination`），已被收窄掉的值在要落定的那一刻被拒；通过模态框的表单同时只提供当天方案仍接受的选项（合议已锁定的文本照原样展示）。`standing.pending` 随之删除，选项只因「已有记录认定为该值」上锁。

**32.85 审核人员与后续审核步骤的可见性：两个只受阶段开关管的码（2026-09-21，用户裁决）**。
此前参评人读自己申报的审核过程（`getEntryHistory`、退回意见、补材料请求）能看到每一轮每个事件的审核人姓名与 id，审核人也能看到自己之后的全部步骤及其审核人。裁决三条：
①**认定值与审核人分开**：参评人只看**当前生效的认定值**（最终一轮的结论），不按人、不按轮展示中间认定值——中间值本来就会被后一轮覆盖，按人展示只招来「谁给我打低了」的纠纷；各轮只留动作、时间、意见。
②**两个码，沿用 §11 的阶段开关，不新建配置体系**：`assessment.review.view-reviewers`（参评人操作码，同 §32.46 不进 RBAC 目录）与 `assessment.review.view-chain`（审核动作码，同 `review.escalate` 不进目录），都进 `PHASE_GATED_CODES`，在阶段编辑器的「审核」组里勾选，因此天然可随阶段配置（审核期关、公示后开，或始终关）。
③**默认关闭，fail closed，遮蔽在服务端**：码不在阶段的开放集里即隐藏，既有批次立刻不再显示（用户明确接受，不写补码迁移）。关闭时服务端把审核人的 `actorId` / `actorName`、退回意见的 `actorName`、补材料请求的发起人置空，事件退回无主语的句式；只对**申报人本人**遮蔽，工作人员与审核人读同一接口不受影响，申报人自己的动作保留署名（审核上下文里「上一轮 / 更早各轮」的摘要按事件的 actor 判断，申报人本人撤回、申诉等结束的轮保留本人姓名，2026-09-25 补）。同时具有工作人员身份的申报人经工作人员名单（`listParticipantEntries`）读**自己那一行**时同样遮蔽（退回意见、补件发起人、认定人），阶段放开 `view-reviewers` 后恢复具名。审核侧关闭时，当前步骤之后的步骤（以及尚未走上的复核路线）只回 `veiled: true` 与序号——路线有几步仍然可见，因为侧栏要画它。（2026-11-12 修订：步骤名称同样公开，只遮蔽后续步骤的审核人，见 §32.101。）**不在前端打码**：收到姓名再画星号，等于把姓名发给任何打开网络面板的人。

**32.86 名单与组织的显式对账：冻结，但可以显式重冻结**（2026-09-23，用户提出转班无处同步并附方案，采纳）。
冻结锚点至今只有一个刷新入口——移出再重新加入（§32.47 的重新接纳）；普通转班因此要么不处理，要么借「移出 → 加入」绕一圈。删除 `anchor_auto_sync` 那条迁移与 §32.7 早已写明「组织变化作为差异列出、由管理员显式应用」，缺的正是中间这条显式路径（§32.54 ⑤ 随 scope 一并删掉的只是依赖 `batch_scope_nodes` 的新迁入检测，不是这条原则）。裁决：
①**不自动同步，也不允许拖到任意节点**。`BatchParticipant` 的锚点在没有明确管理动作之前保持冻结；管理员对某个差异只有两个选择——**同步**（采用组织侧此刻的权威站位，产生新的冻结快照）或**保留本批次归属**（快照一字不改，只记下「这个组织状态已看过」）。不提供「移动至……」：那会产生组织树与批次之外的第三份事实。批次若真需要自己的分组，另立「测评分组」概念，不借锚点。
②**已对账状态只存一个 hash**：`batch_participants.reconciled_org_state_hash`（可空）。比较的是语义快照 `nodeId | path | lineage(nodeId:nodeTypeId…) | userTypeId`，**不含名称**（班级改名不算漂移），**含 path 与 lineage**（班级整体挪到另一个学院时 `primary_org_node_id` 不变，但归属已变，审核的 `RoleAt(nodeType)` 正依赖冻结 lineage）。差异 = 当前站位 ≠ 冻结快照 且 ≠ 已对账 hash；旧数据为 null 时基线就是冻结快照本身，不需要回填迁移。组织再变（例如 2302 → 2303）是新的状态，重新提示；人回到冻结位置则无差异。两侧文本都在 SQL 里按同一规则拼出再 `sha256`，列表、行内标记与写入条件同源。
③**on-read 派生，不建差异表、不监听组织事件、不跑巡检**。只检查本批次 `status='active'` 的在册者；**不检测新迁入**——`RosterImport` 是历史不是 scope（§32.45），拿它找新人等于偷偷复活第二份人群定义。已停用 / 已删除 / 无所属单位的人列为「组织中已无有效归属」的完整性提示，无可同步，出路是移出名单。
④**接口**：`GET /assessment/batches/{batchId}/participant-placements`（只列有差异者，按页，首页带 `changedTotal` / `unavailableTotal`）与 `PATCH` 同路径（`decisions[{participantId, observedFingerprint, decision: sync|keep}]` + 可选 reason）。客户端**只回传看到的 fingerprint，不回传目标节点**；服务端重读站位，fingerprint 不一致即整批拒绝 `ASSESSMENT_PARTICIPANT_PLACEMENT_CHANGED`（409），且写入语句本身以 fingerprint 为条件，关掉检查与写入之间的窗口。整个 selection 一个事务，全部成功或全部不写。
⑤**权限两端都要**：列出需要 roster 管理权；**同步**另需 `canAt(MANAGE, 新站位)`——管得了旧批次不等于管得了学生转去的学院。超出调用人范围的新站位只告知「已调至你管理范围之外的单位」，不泄露对方层级；保留不移动任何东西，只要 roster 管理权。
⑥**不动 `batch_management_anchors`**：批次归谁管与某个人按哪个组织语境参评是两件事，同步一个学生不改批次边界。
⑦**同步影响此后，不改历史**：此后新提交的审核链、申诉上下文、按组织选人、行政认定的 reach、排名分区都按新锚点；已有 Entry / Revision / Recognition / 在途 ReviewInstance 的冻结链 / 行政认定的 provenance 一律不动。「今天谁能撤回旧的行政认定」按今天的锚点判断（既有行为，保留）。
⑧**移出 → 重新加入照旧刷新锚点**：重新接纳就是接纳；普通转班走同步，退出后回来走重新加入，两个动作语义分开。
⑨**同一个 roster 写守卫**：同步与保留都走 `rosterWriteGuards`（锁批次、roster 管理权、归档只读），公示预告冻结落地后随之生效；外部漂移本身不是公示 blocker，显式应用才是 roster 变更。
⑩**领域历史**：`batch_participant_events` 增 `placement-synced` / `placement-kept` 两种事件与 `details jsonb`（同步记 previous / observed / result，保留记 round / observed），reason 为管理员填写的备注；这是领域历史，不再写 Audit Trail。
界面（2026-12-26 起）：参评名单的「组织变更」标签逐人列出本批次归属与当前组织，可以逐人或选中本页后「同步 / 保留」，**不提供不经查看的全部同步**；名单行内只加一个轻标记，不在主表铺开变化详情。迁移 `20260923052834_participant-placement-reconciliation.sql`。

**32.87 审核只答通过与否；复核链是意见流水线；每个结论一次申诉；复查与重新认定**（2026-09-25，用户裁决 #5–#11，第二波审查后）。
推翻或修订：§7 ADR-2 与 ADR 0005 的「终局词汇由审核员选」、§15 的「staff 轮直达终点」与「终局动作映射」、§32.66 一的「复核链中间 approve → 整轮终局通过」、§32.66 四的「中间合议全员同意 ⇒ 整轮通过」。
①**审核员只回答通过 / 不通过，通过时认定为什么**。「维持 / 更正 / 撤销 / 改判通过」是系统比较轮前后事实派生的结果描述：`getEntryHistory` 的申诉与复查轮带 `effect`（`upheld / corrected / revoked / overturned`），前状态取被申诉的结论（被申诉轮的结论与其认定、被申诉的认定、被申诉的撤销），后状态取本轮结论与本轮写下的认定，同为通过时按认定的规范 hash 区分维持与更正。审核员的按钮始终是通过 / 退回，历史里的轮标题显示派生结果。
②**复核链是纯流水线**（普通链语义不变：中间通过交下一环节，中间驳回即终局）。复核链中间环节：通过写 `opinion-approved` 并携带认定建议（`recognitionPayload`），不通过写 `opinion-rejected`，提复核写 `escalated`，三者都上提；下一环节在轨迹里看到意见，认定表单以建议预填（`recognitionSeed` 取本轮最后一条带认定的事件），与建议不同须写调整说明；只有路线的**最后一个有效环节**（按解析，`isRouteEnd`）产生权威 Recognition 与条目状态。合议同理：中间合议全票同意写无主语的 `opinion-approved`（冻结文本作为建议）并上提，分歧照旧上提；只有落在最后有效环节的合议终局（全票通过 / 分歧即不通过），也只有它需要试算求证。`opinion-approved` 计入同轮回避与「审核已开始」。审核台 `actions.approvalConcludes`（与 `rejectionReturns` 对称）告诉界面这一步的通过是否为结论，按钮提示与对话框标题据此区分「意见」与「结论」。
③**申诉可往任何方向**（维持、调高、调低、撤销原通过）。申诉对话框在发起前提示复核可能改变原认定结果、同一结论只能申诉一次。
④**每个不可变结论只享有一次参评人申诉**。结论的定义统一在 `review/conclusion.ts`，卡片能力与申诉写入同读：条目站在已完成、判的是当前版本的轮上（round）；无轮时，行政记录 / 导入 / 重新认定写下的 Recognition（recognition），或重新认定撤销那一刻的 EntryEvent（revocation）。申诉轮（含 reroute 后继）的结论不能再被参评人申诉（能力 `blocked: appeal-exhausted`，写入拒 `appeal-exhausted`）；新 Revision 经审核形成的新结论重新获得一次。迁移 `20260925064858_appeal-once.sql`：`review_instances.appealed_event_id` 及复合外键（为此新增 `uq_entry_events_tenant_entry_id`）；`chk_review_instances_appealed_one` 改为 appeal 与 reopen 都恰好带一个目标；三条部分唯一索引 `uq_review_instances_appeal_of_{instance,recognition,event}`（`origin='appeal' AND state='completed' AND outcome IN ('approved','rejected')`）——一个结论至多被一次**得出结论的**申诉争过（2026-09-25 裁决 #30）：被系统终止的申诉（题目作废时取消 `cancelled`、参评人移出时终止 `subject-excluded`、被重新认定取代 `superseded-by-redetermination`、reroute 链上被后继取代的 `superseded`）不消耗这一次，题目恢复或重新纳入后仍可申诉；reroute 后继带同一目标，链上只有得出结论的那一轮计入。`conclusion.ts` 的 `exhausted` 与索引同一谓词。该迁移尚未推送时就地修正了谓词，升级测试（`migration-upgrade.test.ts` 的 appeal-once 一节）以「一次被取消、一次经 reroute 得出结论」的旧形态证明索引能建成且只计一次。
⑤**复查**（`POST /assessment/entries/{entryId}/reopenings`，`assessment.review.reopen`，受阶段门控）= 工作人员替参评人发起申诉：与申诉共用开轮逻辑（`openContestingRound`），从复核链第一个有效环节走完整条链，`origin='reopen'`、`initiator='staff'`，与申诉一样记下被复查的结论；不消耗参评人的申诉机会；复查形成的新结论参评人可申诉一次（「不利」无法机械判定，统一按「每个非申诉结论一次」处理）；题目未配置复核链时拒绝 `no-appeal-route`，名单页复查按钮置灰并提示改用重新认定；参评人须在册；不得复查本人的申报（`self-reopen-refused`）；reroute 时保持 reopen 身份。
⑥**重新认定**（`POST /assessment/entries/{entryId}/redeterminations`，新权限 `assessment.entry.redetermine`，org-node，进 `BATCH_STAFF_CODES` 与接纳基线，不进 `PHASE_GATED_CODES`）：不走任何流程，不从「是否终审人」推导。**系统管理员不天然拥有**：批次接纳时，`permission_mode='all-active'` 的角色不带入 `EXPLICIT_ONLY_STAFF_CODES`（即本码），需要者经显式角色授予（含给自己）。守卫：批次未归档、条目 approved / rejected（否则 `nothing-to-redetermine`）、题目在用、授权范围覆盖参评人（`participant-out-of-reach`）、不得处理本人申报（`self-redetermine-refused`）、理由必填；在册状态不是守卫。一次事务：客户端只交 `{decision, recognition?, reason}`；approve 按题目当天方案校验并试算求证，追加 `source='redetermination'`、supersedes 旧认定的新 Recognition；写 EntryEvent `recognition-corrected / approval-revoked / rejection-overturned`（理由入 reason）；条目离开轮指针，撤销时原认定保留为历史；结果无变化（同为通过且认定 hash 相同，或已不通过再判不通过）拒绝 `redetermination-unchanged`，不写任何事实。原认定 append-only，绝不 UPDATE。适用于一切已形成结论的条目，含行政条目。持有者在覆盖范围内的读取范围见 §32.91②（2026-09-25 裁决 #33），不需要名册管理权。
⑦**在途申诉 / 复查轮遇重新认定**：同一事务锁批次与在途轮，轮以 `superseded-by-redetermination` 终结（合议解散、开放补件置 superseded）并写同名 review event（执行人 + 理由），再写新结论；旧轮不删除、不能再被决定。界面确认时明示将终止该轮。重新认定形成的新结论参评人可再申诉一次（撤销以 EntryEvent 为申诉目标）。
⑧**三格归属**：复查与重新认定都是领域历史（轮与事件、EntryEvent 与 Recognition），不写 Audit Trail。
⑨**职位空缺 BLOCKED 的写入方补齐**（V3-review-engine#1.4，§32.62 八）：提交、普通链流转、复核链上提、申诉 / 复查开轮、reroute 落在 `nearestRole` 无人持有的环节时，轮以 `blocked / no-assignee`、无单位的形态停在该环节，不再拒绝（`chain-ends-here` / `review-level-missing` 只留给真正的链尾与读不到路径的单位）。迁移 `20260925060000_review-vacancy-ends.sql` 放宽 `chk_review_instances_standing_place`，允许已完成的轮停在无单位的位置（撤回、作废这类轮）。~~补任命后仍由管理员 reroute 解除~~（修订 2026-09-25 第三批）：巡检对停在空缺 `nearestRole` 环节、无单位的 blocked 轮，沿参评人冻结的 lineage 重新询问该环节的最近持有人；一旦补任命，轮被安放到找到的单位（仍 blocked），随即按与其他轮相同的人手判断释放为 active——不重解析冻结路线的其余环节，也不需要管理员为触发 reroute 而改题目配置。

**32.88 移出参评人即失去一切写权，在途审核在移出事务里终结**（2026-09-25，用户裁决 #12；取代 §9「显式移出时管理员当场决定其条目去向」，补充 §32.47 的「移出只做一件事」）。名单决定「现在有没有业务行为资格」，历史只保留事实。①**写权**：移出者的一切参评动作在权威层被拒（既有 `not-participant`），**答复补件也不例外**——`answerSupplement` 不受阶段门控，但在批次锁下复核在册（`participant-not-active`）；条目视图对不在册者不再携带开放补件（`supplement = null`），我的待办（`getMyEntrySummary.actions`）为空，前端因此不出现答复入口。②**移出事务**（`setParticipantStatus(excluded)`，持批次锁）找出其全部条目上的开放轮（active / blocked / awaiting_supplement），逐轮以 `outcome = 'subject-excluded'` 终结并写轮事件 `subject-excluded`（actor = 操作管理员，不抄移出理由——理由留在名单事件里）；轮上未答复的补件随轮关闭为 `superseded`，界面按轮的结局显示「参评人已移出」；未决合议同时解散。③**按轮的性质恢复**（修订 2026-09-25 第三批：判据是轮本身，不是条目状态）：轮是首轮（`initial`，含其流程调整续轮 `reroute`）且不带被争议目标 → 本次审核作废，条目回到 `draft`、指针清空，重新纳入后可再次提交；轮是申诉或复查（`origin` 为 `appeal` / `reopen`，或带任一被争议目标，reroute 后继照样带着）→ 本次复核作废，指针回到该轮开始前站着的那一轮（申诉取 `appealed_instance_id`；针对行政认定或撤销事件的申诉取空；没有被争议指针的旧轮取此前最近一个 approved / rejected 轮），状态与认定不动。2026-09-19 之前申诉会把条目改成 `in_review`，这类遗留条目按被争议结论恢复为 approved / rejected（approved 须仍有认定，否则只拨回指针），绝不改成 draft。无单位的 blocked 轮（职位空缺）同样可被移出终结。④不新增 outcome 约束：`review_instances.outcome` 是自由文本，`subject-excluded` 无需迁移。⑤领域历史：名单侧 `batch_participant_events(excluded)`，轮侧 `review_events(subject-excluded)`，不写 Audit Trail。（原「已知限制：无站位的 blocked 轮无法结束」已由迁移 `20260925060000_review-vacancy-ends.sql` 放宽约束解决，见 §32.87⑨。）

**32.89 退回已通过条目要求本人此刻能改能交**（2026-09-25，用户裁决 #13）。`interveneOnEntry(return-for-revision)` 把 `approved` 条目退回为 `needs_revision` 时，它立即停止计分，而只有本人修改并重新提交才能让它重新生效。因此只在本人**此刻**两个门都开时放行：在册（`status = 'active'`）、题目在用（`item.status = 'active'`）、当前阶段对该人该题同时开放 `assessment.entry.edit` 与 `assessment.entry.submit`（与参评人自己按键时同一个 `decide`，带 item / participant scope）；否则拒绝 `owner-cannot-refile`，界面提示改用复查或重新认定。**补充（2026-09-25 第三批）**：「此刻能改能交」还包括题目当前版本的 `entryChannels` 对参评人开放、题型已安装且不是 derived（与本人修改路径同一组题目事实），写入与员工侧投影共用 `ownerMayRefile`；名单页员工抽屉的「退回修改」按服务端的 `corrections.returnForRevision` 显示（approved 条目不满足时置灰并说明原因），按钮亮即调用通。`in_review` 条目的退回保持原样——它是空缺审核级别的救援，不看阶段。不做「退回时开补充期」。

**32.90 上线前加固：批次授权的收与放、阶段计划并发、各项上限与锁序（2026-09-25，审查后续，已落地）**。
上一轮修复已经落地、此前未入本节的几条规则，连同本轮补齐的部分，一并记录：
①**归档批次只许收权，不许放权**：归档后 `removeStaff`、新增 deny、同步中清除「组织已收回」的失效接纳照常放行：它们只收窄，而且批次自建的任命只能经批次自己的记录撤销，拒绝它们等于让授权随归档永久存活；`addStaff`、同步中接纳新增 / 扩大的授权、解除 deny 一律 `BatchReadOnly`。与 §9「归档后只读」的关系：只读约束的是业务事实与配置；收回授权不产生任何业务事实，只让已结束的批次不再给任何人权力。用户已确认（2026-09-25 裁决 #28）。
②**批次记录随授权同生同灭**：批次自建（explicit、resource-scoped）的任命只能经批次记录撤销，所以删除草稿批次、同步中清除失效导致某条记录的接纳上限清空时，**同一事务**内撤销对应授权，不留撤不掉的孤儿授权；对同一人、同一角色、同一单位的续任，同一事务删掉已过期或已撤销的旧记录，不在名单里留下无角色的失效行。存量孤儿授权未做数据修复（见 STATUS 遗留）。
③**阶段计划乐观并发**：`putPhases` 可带 `expectedPlanFingerprint`，服务端对批次锁内读到的当前计划算指纹，不一致即以 `plan-changed` 拒绝，不覆盖别人刚保存的计划。
④**上限**（均在服务端执行，超出即拒绝，不截断）：一个阶段计划最多 `MAX_PLAN_PHASES`（50）个阶段，拒因 `plan-too-long`，界面文案从该常量插值；单份题目配置序列化后不超过 256 KiB（`config-too-large`）；**每批次题目数（含草稿与已停用）不超过 200**，在批次锁内计数，第 201 道以 `ItemConfigInvalid(batch, too-many-items)` 拒绝。题目列表把每道题的当前配置整份发给所有能看到批次的人，单份上限只有配合题目数上限才能约束响应体积；题目表单字段与认定细化里的 pattern 合计权重与公式契约同一上限（`pattern-too-complex` / `refinement-pattern-too-complex`），**只在写入时称量**，已存配置不回读（第三批落实：表单与存量逐字节相同时不称，发布、恢复作废题都不称；认定细化与存量的细化集合相同时不称，只有新写入或改变的细化才称）；批次事件流每会话同时最多 6 条、进程合计 2000 条、每条寿命 10 分钟，超出的连接只收到一次 `sync` 随即结束，页面退回轮询。
⑤**锁序**：写入单位锚点的事务都取租户行锁，与 org 删除单位（在同一把锁下询问占用）串行：建批次在读单位之前先取租户锁（它新建批次，不等待任何已有的批次锁）；名单写入先取批次锁、再取租户锁。综测其余写入一律先取批次锁，插入带租户外键的行时要在租户行上取 key share；若先持租户锁再等批次锁，就会与这些写入互相等待（审查中实测复现过死锁）。经 rbac 任命 / 撤销授权的事务同样是先批次、后租户，租户锁在 rbac 内取。
⑥**材料期收窄连同认定一起检查**：修改材料期时，除了用新窗口重读在审与已通过条目的申报内容，还按每条目当前认定所依据的题目版本的计划，检查标记了 `IN_MATERIAL_RANGE` 的认定日期；越界条目并入 `MaterialRangeInvalid.entries`。此前该不变量只在写入认定时成立。
⑦**免审题按规则通过时的日期越界**：提交即由规则通过（§32.65 mode none）时，若认定日期不在材料期内，以 `EntryPayloadInvalid` 拒绝，字段指向该认定取值的申报字段、原因 `out-of-material-range`，填报界面标在该字段上；不再借用 `entry-needs-revision`（其文案是「填报要求已更新」，与事实不符）。
⑧**公式发布的计分时限门禁**：发布前按计分预算复跑示例时，超时的示例以仓库内置的最小参考公式（同一编译器、同样的计分调用）作对照：参考公式在预算内而示例不在，时间算公式自己的（包括模块加载时执行的代码），拒绝发布；参考公式也超时，说明主机此刻无法判断，以可重试的 `FormulaCompileUnavailable`（503）拒绝，**不放行**。
⑨**撤销批次任命与任命对称**（2026-09-25，用户裁决 #23 在批次上的补全）：`removeStaff` 撤销批次自建的任命时，除名册管理权外还要求操作者能任命被撤的这条授予（rbac 端口 `revokeAssignment` 与通用撤销同一套检查：grant-manage 覆盖、管理员角色保留、任命规则，canonical tenant-admin 豁免 rule；批次一侧仍以 `self-adjustment` 拒绝撤本人，rbac 的本人自撤例外在这里用不到），拒绝为 `ACCESS_DENIED`，整次撤下回滚。已过期（`valid_until` 已过）的任命不再授予任何东西，撤下它不问任命权；尚未生效（`valid_from` 在未来）的任命生效后照样授予，撤下它与在效的一样要求任命权（补 2026-09-25：此前按「不在效」豁免，把尚未生效的也放过了）。**撤下按钮与写入同源**（补 2026-09-25）：批次工作人员页每条来源带 `removable`，只有批次自建（explicit）、不在读者本人那一行、且 rbac 只读端口 `mayRevokeAssignments` 判定读者能撤的来源为真；该端口与 `revokeAssignment` 走同一个判定函数（资源点名、过期豁免、`mayTakeBack`），只是不取租户锁，写入时在锁内再判一次。页面只按 `removable` 显示「移出本批次」，不再按「不是本人」推断；已被撤销的授予端口答可撤（写入没有可拒绝的东西），名单记录照常可移除。**两个豁免**（`record-closing`，不问任命权，撤销仍记在操作者名下）：删除草稿批次时撤销该批次的全部任命、同步中清除「组织已收回」的接纳后撤销被清空的那条任命。**这两个豁免是实现先行，2026-09-28 用户按现实现确认（§30 第 11 条）**（裁决 #23 原文只列了本人自撤一个例外，登记在 §30 第 11 条），确认前按此执行。理由：两者都是批次关闭自己的记录，记录一旦消失，限定在批次上的授予再无任何人能撤（通用撤销拒绝资源限定授予）；删除草稿与接受组织收回本身已由名册管理权授权，撤销是它们的收尾，不是另一次撤权决定。归档批次上 `removeStaff` 与同步清除照 ① 放行，任命检查与豁免同样适用。细则见 docs/notes/rbac.md。

**32.91 第二批裁决在综测服务端的落地（2026-09-25，用户裁决 #16、#17、#19、#21、#22、#25、#27、#28、#33）**。
①**平台硬上限**（裁决 #19）：「不限条数」只表示没有业务规则上限。一人在一道题上的在用条目（作废的不计，与题目自身上限同一口径）不超过 `MAX_ENTRIES_PER_ITEM`（100）；题目自身上限在其内收窄，接口不接受高于它的 `maxEntries`（编辑器就地标错），此前存下的更高值仍以平台上限为准。本人填报、单条录入、批量录入的预览与写入、导入的预览与写入同读 `entry/limit.ts`，达到平台上限拒为 `entry-ceiling-reached`（题目自身上限仍是 `max-entries-reached`），界面沿用同一句「已达上限」。单次成绩读取（本人与管理员两扇门同一 `accountOf`）先数需要求值的次数：自动得分的题各一次，已通过的条目按「题目 + 认定的规范 hash」去重（认定相同的条目只算一次，与结算证明同一键）；超过 `MAX_ACCOUNT_EVALUATIONS`（500）在任何求值之前整体拒绝 `ASSESSMENT_SCORING_ACCOUNT_TOO_LARGE`（422，带 `evaluations` 与 `limit`），绝不截断后继续算。**写入上限与读取上限对齐**（补 2026-09-25）：只有每题上限时，一个参评人可以在没有任何一次写入被拒的情况下积累到读取上限之外（每题 100 条 × 每批次 200 道题），账户从此两扇门都永久不可读。因此另设每人每批次的在用条目额度，**按渠道分两份**（修订 2026-09-25：最初是不分渠道的一个 300 条池子，参评人用草稿就能占满，于是办公室对他的单条录入、批量录入与导入——包括纯行政的扣分题——全部被拒为 `account-ceiling-reached`；工作人员不能替参评人放弃草稿（§32.1），把题目作废又会连带他人，扣分通道等于被参评人单方面锁住，违背「管理员操作不能把条目送进无人能走出的状态」）：参评人渠道（`source ∈ {self, proxy}`）`MAX_PARTICIPANT_ENTRIES_PER_ACCOUNT`（200）；行政渠道（其余来源，即 `record` / `import`；`system` 从不写入条目，若出现也计入此渠道，保证两份额度合起来覆盖全部在用条目）`MAX_ADMINISTRATIVE_ENTRIES_PER_ACCOUNT`（100）。两份都是所有题目合计、作废的不计，与每题上限同一口径；二者之和即 `MAX_ENTRIES_PER_ACCOUNT`（300），没有哪扇门直接对它计数。五扇写入门（本人填报、单条录入、批量录入的预览与写入、导入的预览与写入）同读 `entry/limit.ts` 的 `entryRefusalOf(题目上限, 已持有, 渠道)`：先问题目上限（题目自身的业务规则，数该题全部在用条目，不分渠道），再只问写入门所属渠道的额度，用尽即拒为 `account-ceiling-reached`。任一方都占不满另一方的额度：参评人用满自己的 200 条，行政录入与导入照常放行；行政额度用满，参评人仍能新建申报。一次读取的求值数 ≤ 自动得分题数 + 已通过条目数 ≤ `ITEMS_PER_BATCH_MOST`（200）+ 200 + 100 = `MAX_ACCOUNT_EVALUATIONS`（500），写入放行的账户因此恒可读；这一关系与「每题上限不高于任一份额度」由 `platform-ceilings.test.ts` 钉住，改任何一个常量都要同时满足它们。题目恢复不复活随题作废的条目、重新认定只改变已有条目的状态，都不增加在用条目数。上限出现之前已超出额度的账户不做回收：新写入照样被拒，读取仍可能被 `ASSESSMENT_SCORING_ACCOUNT_TOO_LARGE` 拒绝。**新建能力走服务端**：`listMyEntries` 的逐题 `filing.create` 在阶段门放行时再折入本人参评人渠道的额度，用尽即 `blocked` 并带 `account-ceiling-reached`（先问阶段门，与写入同序），界面据此不给「再申报一条」；题目自身余量仍由界面按本题条目计算。各项取值与拆分比例是施工方为让两类上限自洽取的，2026-09-28 用户按现值确认（§30 第 10 条）。
②**重新认定自带最小只读能力**（裁决 #33）：`assessment.entry.redetermine` 的持有者在其被批次接纳的授权覆盖范围内（`staffReachOver`，与写入的 `participant-out-of-reach` 同源）可读参评人名单（`listParticipants` / `listRosterUnits` 按覆盖求交，与录入持有者同一机制，同时持有两者时取并集）、参评人结果（`getParticipant`、`getParticipantResult`）、条目列表与详情（`listParticipantEntries`、`getEntry`）及认定历史（`getEntryHistory`），并在结果页的员工抽屉里重新认定；不需要名册管理权。`mayReadEntry` 因此是四扇门：本人、名册管理者、覆盖该参评人的重新认定持有者（任何来源的条目）、覆盖该参评人的录入持有者（仅行政条目）。越界的 id 与不存在的 id 同样拒为 `AccessDenied`。批次能力新增 `capabilities.redetermine`，结果页可见性改为 `AUTHENTICATED`，侧栏入口按批次能力 `assessment/results`（管理或重新认定之一）出现；名册的增删、导入与站位对账仍只给管理者。**读取路径一致**（补 2026-09-25）：能列出就能点开——~~`listParticipants`、`getParticipant`、`getParticipantResult`、`listParticipantEntries` 用同一个覆盖并集（名册管理；覆盖该参评人的录入或重新认定）……录入持有者因此能在结果页看到覆盖范围内参评人的成绩账页，这是「名单与详情同一扇门」的直接后果，不是新的授权码~~。**修订 2026-09-25（审查后续）：录入持有者的账页读取收回，待用户裁决（§30 第 12 条）。** 此前的施工把录入持有者也算进这扇门，是没有裁决依据的扩权。现行：结果页名单（`listParticipantAccounts`，见 §32.92）、`getParticipant`、`getParticipantResult`、`listParticipantEntries` 与本页的逐页总分（`listParticipantScores`）是同一扇门——名册管理，或覆盖该参评人的重新认定——由 `requireAccountReach` / `accountReadingOf` 判定，两者都读整本账与全部条目；越界与不存在的 id 同样拒为 `AccessDenied`。录入页自己的名单读取不变：`listParticipants` / `listRosterUnits` 仍按名册管理 ∪ 覆盖范围内的录入或重新认定求交，录入持有者在那里点名要录入的人，但打不开任何人的账页。「只读行政条目、账行不链到打不开的条目」的部分读取机制保留（`AccountReading = 'administrative'`，`scoring/linking.ts`），现在没有读者会走到它；若 §30 第 11 条获批，打不开的账行除去掉 `provenance` 中的条目、修订与认定 id 外，`lineId` 也改按行在账中的位置命名（`line:<序号>`），不再携带条目 id。侧栏入口仍只按 `capabilities.redetermine` 与管理权出现。**修订 2026-09-28（§30 第 12 条获批，已落地）：录入持有者读覆盖范围内参评人的账页。** 读取门改为三扇：名册管理与覆盖该参评人的重新认定读整本账与全部条目（`requireAccountReach` 返回 `whole`）；只有覆盖该参评人的录入时读整本账、只列行政条目（返回 `administrative`，重新认定与录入都覆盖时按前者）。录入者看到的账页总分与每行金额与管理员所见相同；指向其打不开条目的账行不带 `provenance` 中的条目、修订与认定 id，`lineId` 改按行在账中的位置命名（`line:<序号>`，`scoring/linking.ts` 的 `linkingOnly`）；条目列表只列行政条目，点名一条参评人自报条目答 `ASSESSMENT_ENTRY_NOT_FOUND`（与 `mayReadEntry` 其余拒绝同一口径）。结果页名单（`listParticipantAccounts`）、单位树的 `reading=accounts` 与逐页总分（`listParticipantScores`）改用录入页同一读取（`rosterReadingOf`：名册管理 ∪ 覆盖范围内的录入或重新认定），`reading=accounts` 与 `record` 因此是同一批人，接口参数保留；名单上的待处理计数与实时总分照常给出。侧栏入口按 `capabilities.manage`、`redetermine` 或 `record` 出现（`holdsStanding(…, 'results')`，`BatchContextBar` 与缺席判定共用）。上文「若 §30 第 11 条获批」系笔误，指第 12 条。**修订 2026-09-29：录入持有者只读账页、不打开任何申报，读取门改为 `whole` / `account`，结果页名单与录入页名单分开授权，见 §32.98。**
③**收紧读取范围**（裁决 #21）：`userBatches` 查他人时只认管理或工作于该批次（不走 `isParticipant`），查本人不变；「某人的申报记录」逐条遵守 `mayReadEntry` 同源的四扇门，下推进 SQL（见 §32.82 修订）。
④**被撤销的行政认定保留锚定行**（裁决 #25）：见 §32.30 的扩展。计分读取取条目的 `source`，`voided` 且非随题作废的 record / import 条目进 `excluded` 档（`revoked`），线上带 `revoked: true`；账户总分不变（该行不进聚合器）。
⑤**重新开启后等待新阶段时参评人仍可读**（裁决 #27）：参评人对批次的可见性（`isParticipant`）以「任一阶段已按时钟开始」为准，不再只数最近一次归档之后开始的阶段；重新开启、新阶段尚在未来时，参评人照旧能看到批次、自己的申报、历史与成绩，能做什么仍由阶段门控回答。
⑥**未实现的权限码不出现在任何配置入口**（裁决 #22；`assessment.publication.manage` 已由公示插件实现并提供，见 §32.119 ⑥，以下只适用于 `assessment.entry.proxy`）：`assessment.entry.proxy` 与 `assessment.publication.manage` 在真正有写路径之前移出插件声明的权限目录（`UNOFFERED_CODES`），因此不进角色编辑器、批次不再接纳（移出 `BATCH_STAFF_CODES`）、阶段编辑器不列出（`OFFERED_PHASE_CODES`）；**不删除权限码本身**：`permissions` 表、角色与批次接纳中已有的行保留且失效（目录不提供的码不授权任何事），已存阶段权限配置里的 `entry.proxy` 仍是合法配置、编辑时原样保留。**授权同步不碰这些行**（补 2026-09-25）：`planAccessSync` 的「已失效」只比较批次仍接纳的码（`BATCH_STAFF_CODES`），未提供的码既不算新增或扩大，也不算组织侧撤销，「清除失效记录」不删它们；因此旧批次不会因为曾接纳过这两个码而显示「组织侧已撤销部分权限」，只接纳过其中之一的批次自任命记录也不会因清空而撤掉 rbac 授予。`qualy.lock.json` 经 `pnpm qualy resolve` 重算；演示种子的角色与阶段配置拿掉这两个码。
⑦**申诉中放弃申报**（裁决 #16）：保持现有实现——申诉或复查进行中，参评人仍可放弃申报，放弃事务以 `cancelled` 终结在途轮；放弃的是整条申报而不是撤回申诉。确认框按条目所处情形说明代价（`abandonConsequence`）：申诉中的已通过条目「申诉随之结束，结果将从成绩中退出」，申诉中的未通过条目「申诉随之结束」，已通过条目「结果将从成绩中退出」，其余沿用释放名额的说法。复查（`origin=reopen`，工作人员发起）进行中时用复查的说法：「正在进行的复查随之结束」（已通过条目再加「结果将从成绩中退出」），不说「申诉」——参评人并没有发起过申诉（补 2026-09-25）。
⑧**未配置复核流程的参评人题目**（裁决 #17）：不强制参评人渠道的题目配置复核链，但题目编辑页「记录与审核」在复核环节为空时（审核模式在复核链区块下，提交即生效模式在说明下）明示「未配置复核流程，该项目形成结论后参评人不能发起申诉」；行政题仍由 `escalation-required` 强制配置。
⑨**归档批次只许收权**（裁决 #28）：已由 §32.90① 记录并落地（撤销工作人员授权、新增 deny、同步中清除失效接纳放行；addStaff、接纳新增或扩大的授权、解除 deny 拒为 `BatchReadOnly`），§9「归档后只读」处已加指向：只读约束业务事实与配置，收回授权是安全控制，不修改历史事实。
⑩**本人卡片的「继续填写」按写路径判定**（补 2026-09-25）：`GET /assessment/standing` 的 `myEntries` 另带 `continuable: {draft, toFix}`——本人此刻能否把至少一条草稿 / 待修改申报推进下去，各按自己的写路径判定（修订 2026-09-25）：**草稿**按送审（`setEntryStatus` → `in_review`）判定——在册、题目在用、已配置、题型已安装、submit 门开；edit 门不是条件，草稿可以原样送出。**待修改**按与退回、重新提交同一个 `ownerMayRefile`（在册、题目在用、当前版本对参评人开放、非 derived、edit 与 submit 两个门都开），因为它要先写出新版本才能送。题目事实（`ownerWorkFactsOf`）与阶段门（批量的 `participantGates`）按批次各读一次，不逐题查询。`filing` 只回答「能否新建申报」，仍用于「尚未申报」的三种说法。批次列表首卡据 `continuable` 决定草稿 / 待修改行是否要求读者动手及其排序，不再借 `filing`：只开放编辑提交、不开放新建的阶段，草稿照样排在前面并提示继续填写；只开放提交的阶段，草稿照样催促、待修改只报告；开放新建或编辑但不开放提交的阶段，两者都只报告不催促。

**32.92 参评名单（结果页）：页码分页、待处理计数、逐页实时总分与读者自己的单位树**（2026-09-25，用户要求：名单分页、每行显示实时分数、辅导员视角的缺陷）。
**修订 2026-12-26（名单页重做，设计稿经用户同意）**：①、②、⑤ 和 ⑥ 由[成绩、统计与导出](plans/results-and-statistics.md#参评名单)取代，③、④、⑦ 中「候选人与单位只要求综测权限」的结论不变。变化如下：全体参评人的得分一次算好，名单可以按总分和分组得分排序、筛选，不再逐页计算（`GET …/roster/people`，读取门与打开一个人相同，单位、搜索、筛选和排序都在服务端）；参评人在名单上方展开，不再是单独的页面和侧栏名单，上一人和下一人仍沿用名单的顺序；从组织导入和添加人员合并为一处（`…/roster/sources`、`…/roster/candidates`、`…/participants`），可以一次添加整个单位；移出、重新加入和组织变更的处理可以批量执行，按条件选择的以确认时看到的人为准，名单已变化则拒绝。
①**结果页名单是页码名册**（`GET /assessment/batches/{batchId}/participant-accounts`，`numberedPageQuery` / `numberedPageOf` + `pageWindow`，越界页落到最后一页）。筛选全部在 SQL 里求交：姓名或学工号（`ilike`）；单位（按冻结 lineage：`self` 为锚点本身，`subtree` 为 lineage 含该单位，与单位树同一坐标系，不拿冻结路径去比活组织的路径）；在册状态；待处理种类（`attention`）。排序键 `unit`（冻结路径）/ `name` / `business-no`（空值在后），都以成员 id 收尾，全序。每行带 `filings`：审核中（首轮 active / blocked）、待补充（轮 awaiting_supplement）、申诉或复查中（已结论条目上的在途轮）、待修改（needs_revision）、无人可审（轮 blocked，与上面几种并列计数）；只数本页的人，一条 group by。门与打开一个人相同（名册管理，或覆盖其的重新认定，§32.91② 修订）。录入页的 `listParticipants` 及其 keyset 游标原样留给录入页的选人器。**不做**按分数排序与「分数可用 / 不可用」筛选：总分不是存储值，按它排序或筛选就得先算完整个名单，与逐页计算相悖。**补 2026-09-26（审查后续）**：`attention` 另有 `any`（任一待处理：上面各种形状的并集，恰好是行上显示任何计数的人），名单下拉为「有待处理」；排序 `unit` 在同一冻结路径内按姓名，再以成员 id 收尾（原先同一个班按纳入先后排列，读起来是乱序）。
②**逐页实时总分**（`GET /assessment/batches/{batchId}/participant-scores?participantIds=…`，一次至多 `MAX_SCORED_PARTICIPANTS` = 25 人，门同上，任何一个 id 越界整次拒绝，管理者问到不存在的 id 为 `ParticipantNotFound`）：与 `getParticipantResult` 同一个 `accountOf` 算术，按页面顺序逐人计算；一次请求至多花 `PAGE_SCORING`（两个账户的读取上限即 1000 次去重求值、4 秒），先数每个账户要的求值次数再算，放不下或到时的人返回 `deferred`（不是失败，单独问即可）；计分服务不可用时该行为 `unavailable: scoring-unavailable`，其余人 `deferred`（同一次宕机不必逐人再撞一遍）；单个账户超过读取上限为 `account-too-large`。只问一个人时用 `ONE_SCORING`（15 秒）与单账户上限，到时为 `timed-out`。账户里的其他失败仍按 §32.91① 的边界 die，不在行上吞掉。
③**可加入的人从本域取**（原接口 `participant-candidates` 已由 `GET …/roster/candidates` 取代，门仍是名册管理）：enabled、未删除、主站位在读者 `assessment.batch.manage` 覆盖之内的人（与 `admit` 逐人问的 `canAt` 同一问题），可按单位（活组织，self / subtree）、人员类型、姓名或学工号收窄，每行带其在本批次名单上的状态（在册 / 已移出 / 不在）。
④**辅导员视角的空白与「看不到任何用户」，根因与修正**：结果页左侧的单位树用的是 `iam/org-node-picker` 插槽，它在调用方不给单位时自己读目录，所以整个插槽的可见性是目录的 `auth.user.read`——没有这项权限的读者（名册管理者与重新认定持有者都可能没有；演示种子里的辅导员与综测负责人都没有）拿到的是插槽的 fallback，即一片空白；添加与导入对话框用的 `iam/people-picker` / `iam/people-import-picker` 同理，fallback 是「当前账号没有浏览人员信息的权限」。修正：新增契约插槽 `iam/org-node-picker-view`（auth 实现，AUTHENTICATED，只画调用方给的单位、不触碰目录，与既有 `iam/people-picker-view` 同一做法）；单位树改为 `listRosterUnits`（本批次在册成员冻结 lineage 中、读者覆盖范围内的单位）配这个插槽；添加对话框改为 `iam/people-picker-view` + ③ 的候选端点，已在名单中的人不可再选；导入对话框改为与建批次表单同一套 `TreeSelect` + 人员类型复选，选项来自 `listScopeOptions` / `listUserTypeOptions`。至此名册的增、导、对账都只要求综测权限（AGENTS.md「页面渲染所需跨域选项由该页面自己权限可及的 options 端点提供」）。这两个入口与站位对账只对管理名册的读者出现（`batch.manageable`），重新认定持有者只读名单、没有名册入口——入口与服务端能力一致，不再出现打开即无权的对话框。
⑤**结果页名单界面**：搜索、在册状态、待处理种类、排序、所选单位与页码都写在地址里（`list-*` 前缀，与打开的参评人自己的参数互不串扰），打开某人再返回落在原页、原筛选；列表先出，本页总分随后一次取回，取不到的行显示「计算」按钮逐人再问，不可用的原因写在行上；实时事件（条目、轮、题目、成绩、阶段变化）合并 1 秒后重读本页与本页总分。打开的参评人上方有「上一位 / 下一位」，沿用名单的筛选与排序，跨页时名单的页码随之移动。**修订 2026-09-26（审查后续，版式）**：原六列（学工号 / 姓名 / 待处理 / 总分 / 在册状态 / 操作）在 1280 宽的笔记本上把姓名列挤到约 40px（`minmax(0, 11rem)` 的待处理列在网格算法里先于 `1fr` 取满）。现为五列 `7.5rem minmax(9rem, 3fr) minmax(0, 2fr) 6.5rem 2rem`：姓名有 9rem 下限并按比例多分，待处理计数不再压过它；「在册状态」列取消（绝大多数行都是在册，一整列同一个词只是噪音），已移出的人在姓名旁标「已移出」，手机上随姓名同行，不再在第三行单独占一行；行尾操作位对只读读者也保留，两类读者行布局一致。单位树与名单并排的阈值改为 1280（按表格真正放得下的宽度：1280 减侧栏 224、页边距 48、树 300、间距 20 后名单约 688px），低于此宽度单位树折成名单上方一行 + 底部 sheet，且不再渲染可拖动的分隔条；行堆叠只在手机宽度（768 以下）发生。**修订 2026-09-26（审查后续，取分与实时）**：计分服务不可用、单人计算超时的行在原因旁给「重新计算」（超过读取上限的不给，再问也一样）；整页取分请求本身失败时，名单上方一条提示写出原因并可重试，各行仍可逐人「计算」。实时重读在一段连续事件平息 1 秒后进行，但自这段事件开始起最长 5 秒必读一次（审核高峰里事件间隔一直小于 1 秒时不再永远不刷新）；名单每次都重读，本页总分只在可能改变总分的事件（条目、轮、题目、成绩）后重读，且只重问本页那一个请求——~~单独「计算」过的行不随之重算，本页更新后的答复比它新，该行即改显示本页答复~~（见下方第二轮修订）。**修订 2026-09-26（审查后续第二轮，总分列）**：总分列由 6.5rem 放宽到 8.5rem，原因文字自成一段、放不下时在列内换行，「重新计算」按钮固定在原因旁、始终完整落在单元格内（此前 6.5rem 的列放不下「计分服务暂不可用」加按钮，按钮在非手机宽度下被裁掉，而它要救的正是计分服务宕机这一主要场景）。计分服务不可用时整页取分请求本身返回 200（第一行 `scoring-unavailable`、其余 `deferred`），现在同样在名单上方给出那条提示（`data-cause="scoring-unavailable"`，与请求失败的 `request` 区分），「重试」重问本页全部总分，不必逐行点「计算」。**修订 2026-09-26（审查后续第二轮，实时总分的受众）**：批次事件流（`watchBatch`）建连时一并判定读者是否管理名册（与名单 `manageable` 同一谓词 `requireRosterReach`，此前固定按「否」处理），`entries-changed`、`result-changed`、`review-instance-changed` 也推给名册管理者与重新认定持有者（裁决 #33）——这三类是会改变总分的变化；此前只推给审核、录入与本人，只管理名册的管理员与只持重新认定权的督查组在结果页名单上永远收不到，名单总分对他们不是实时的。事件仍只带 kind，不携带任何业务数据；`review-inbox-changed` 仍只推给审核人。**修订 2026-09-26（审查后续第二轮，重连）**：每条连接的第一条事件都是 `sync`（「这段时间可能漏了什么，全部重读」），它现在也算可能改变总分的事件：断线重连后除名单外也重读本页总分，断线期间的审核通过、重新认定等不再只反映在待处理计数上而总分不动。页面打开后的第一条 `sync` 只重读名单、不重读总分——那时本页总分刚刚取回，再算一遍整页是白费。**修订 2026-09-26（审查后续第二轮，单独算出的分数）**：本页答复对某行为 `deferred` 时它对这个人没有新信息，单独「计算」得到的分数保留，不再被这类答复冲回「计算」按钮（超出求值预算的行每次都会被延后，审核高峰里读者只能反复点击）；本页答复为 `scored` 或 `unavailable` 且比单独的答复新时才覆盖。可能改变总分的实时事件之后，等本页答复回来，若仍延后该行，就只重问这一个人一次（代价是一个账户，失败不连环重试）；窗口重新获得焦点不重问单人。后台重问期间该行保留原值，不闪回骨架。**修订 2026-09-26（审查后续第二轮，分栏上限）**：单位树可拖动的最大宽度由 480 改为 360，按表格的最小宽度倒推（行内边距 32、列间距 64、学工号 120、姓名下限 144、待处理计数最长一词 80、总分 136、操作 32，共 608；并排的最窄宽度 1280 减侧栏 224、有常驻滚动条的系统上的滚动条槽 17、页边距 48、间距 20 后减 608 得 363）；别处更宽窗口里存下的更宽树宽载入时同样被夹到 360，不再把待处理计数挤出列外。待处理计数改为可在词间换行（英文「12 under appeal or re-examination」这类在列内折成两行），不再单行截断。这两个取值（360、1280）与此前的阈值一样，2026-09-28 按现状确认。
⑤（续）**打开某人后的参评名单**（修订 2026-09-26，用户要求：参评名单页的用户详情在侧栏左下角加申报用户列表，点下一位时跟着滚动并尽量居中当前人，可按姓名、学号搜索跳转；裁决 8）。**同一份名单**：侧栏名单、上一位 / 下一位与名单页是同一个问题——同一组 `list-*` 地址键、同一查询缓存、同一行序；侧栏的搜索框写的就是名单页的搜索词 `list-q`（输入停顿 300ms 后写入，回车打开第一位，Esc 清空），单位、在册状态、待处理筛选照旧生效，侧栏写「名单已筛选」并可一键清除。**版式**：布局出借侧栏时（≥1024），名单在「申报 / 成绩」下方占满剩余高度、至少 240px，列太矮时整列滚动；事实区改为学工号与人员类型并排、所在单位与纳入时间各占一行，「移出 / 恢复」移到在册标签同一行，为名单腾出高度。行只写姓名与学工号，已移出的人标「已移出」，有待处理的人名前一个点（无人可审为琥珀色，读屏读出同源的计数说法）；**不显示总分**（逐页计算的代价见 ②）。当前人高亮并滚到名单中部（首尾处尽量）；读者自己滚动过则不再强行拉回，直到打开下一个人。点选某行即换人，保留当前页签与所看的题、清掉打开着的申报，名单页码随之移动。窄于 1024 时「第 N / M 位」是按钮，打开同一名单的抽屉（平板右侧、手机底部），选人即关闭。**分页读取**：以地址所指的页为锚，按页码向两侧逐页读取（当前人离已读区域边缘不足 10 行时预读相邻页，滚到边缘继续读），不做裸 limit。**找回当前人**：`listParticipantAccounts` 增加可选参数 `around=<参评人 id>`，在同一筛选、同一读者可见范围、同一排序下以 `row_number()` 求其名次（与分页共用一份排序键 `ROSTER_ORDER`，页与名次不会分叉），返回其所在的那一页；筛选不包含、读者够不到或根本不存在的 id，响应与不带 `around` 时逐字段相同，不泄露存在性。当前人不在地址所指的页上时（直链、改了搜索词、实时变化挤到了相邻页），客户端先问 `around`，再以替换方式把 `list-page` 写回地址，返回名单时落在其所在页。仍不在名单中（被搜索或筛选排除、刚被移出）时，名单上方钉一行当前人并写「不在当前名单中」，上一位 / 下一位保留但不可用，位置写「共 N 位」，不再整条消失。**换人不重挂**：换人时侧栏（名单的滚动位置、焦点）与批次实时连接保留，只有右侧工作区按名单方向上下切换；名单已读到的人的资料先显示，再由 `getParticipant` 校正；连接建立时的 `sync` 只重读此前读过、且不是刚刚读过的数据；条目与轮的变化合并 1 秒（最长 5 秒）后重读名单，待处理的点随之更新。员工「成绩」页签与「申报」页签一样显示「实时更新」标记（同一 `liveStateOf` 规则，已归档、已移出或成绩读取失败时不显示）。**修订 2026-09-27（审查后续）**：①**从名单放开的人原位继续**：当前人曾在本次查询的名单里（同一组筛选与搜索词），之后因处理完、被移出等原因离开名单时，上一位 / 下一位不再禁用，而是从其原位置继续——下一位是原来紧随其后的人，上一位是原来排在其前的人（按人名 id 找，找不到再按原名次）；只有当前人从未出现在本次查询中（直链、搜索词不含他）时两键才禁用。②**弹窗与展开随人**：详情换人不重挂，「移出」确认框与手机上展开的事实都记住打开时的人，换人（含浏览器前进后退）即关闭，确认只作用于打开时的那个人。③**回车只答这一次**：回车记下按下时的搜索词，词改变、离开搜索框、名单读取失败或无法确定当前人是否在结果中时放弃；「第一位」直接读本次查询的第 1 页，不依赖已读区间是否从第 1 位开始。④**实时只重读附近的页**：条目与轮的变化合并后只重读地址所指的页及其前后各一页，其余已读页标为过期，等换人走近时再读。⑤**措辞与外观**：列内标题与抽屉标题统一为「参评名单」（与页名、返回键同一个词，英文 Participants），名单入口在尚无位置时只读作「参评名单」；列内搜索框占位改为短的「姓名或学工号」；输入搜索期间计数保留上一次的值并淡化；当前行加左侧竖条且悬停不改变其底色，悬停行更淡；无处可走的 ‹ › 保持透明底、只淡化。⑥**参评人不存在**：地址中的参评人不存在（`ASSESSMENT_PARTICIPANT_NOT_FOUND`）、无权或首次读取失败时，右侧工作区以区块尺寸的资源状态说明一次（缺失与无权不给重试，其余给重试），并给「返回参评名单」；侧栏只保留返回、上一位 / 下一位与名单本身，不再在名字位置显示红字，也不钉空白的「不在当前名单中」；地址中的 id 形状不对时直接按缺失处理、不发请求。⑦**名单页与侧栏同源**：名单页的搜索改用 `useRosterSearch`，实时合并时间取 `live-settle` 的常量；连接建立时的 `sync` 与详情同一规则——只重读此前读到过、不在读取中且不是 2 秒内读到的数据（名单行与本页总分分别判断），不再靠计连接次数跳过首个 `sync`。**修订 2026-09-27（第二轮审查后续）**：④ 只重读附近的页、远处已读页留在屏上不重读，在筛选名单里有人离开或加入时，新旧页的交界处会出现同一个人两次（React 重复 key）或有人消失。现改为：实时合并后重读的是地址所指页及其前后各一页，**加上从那里到侧栏名单此刻正显示的页之间的每一页**（读者滚到远处停着看的页会一并重读，行保持连续）；此外已读过的页从名单中收回，并从查询缓存中删除，读者再滚近时作为新页读取，不会以变化前的内容回到名单里。页陆续返回的那一刻，同一人若同时出现在两页，只在先遇到的位置显示一次。读者跟随当前人（未自己滚动名单）时，代价仍是三页。⑧**地址中的 id 形状不对**时名单侧同样按「不在名单中」处理：不再用它问 `around`（服务端会拒绝），位置写「共 N 位」，回车打开第一位。
⑥~~**已知限制**：单位树只含在册成员的 lineage，按「已移出」筛选时，只剩已移出成员的单位不在树中；同时持有录入与重新认定的读者，单位树按两者并集给出（`listRosterUnits` 是录入页的读取），只有录入覆盖的单位在结果页名单上筛出为空。~~ **修订 2026-09-26（审查后续）：两条限制都已消除。** `listRosterUnits` 增加 `reading`（缺省 `record`：录入页的读取，名册管理 ∪ 覆盖范围内的录入或重新认定；`accounts`：结果页的读取，与 `accountReadingOf` 同源，只有名册管理或覆盖范围内的重新认定）与 `status`（缺省 `active`；`excluded`；`all`）。结果页的单位树按 `reading=accounts` 读取，成员取名单当前筛选的在册状态（不限状态时为 `all`，含已移出成员），因此树里没有点开后为空的单位，每行冻结 lineage 上的单位都在树里；行内路径里仍读不到名字的单位以「…」占位，不再被吞掉而把路径读成另一条（占位写法 2026-09-28 按现状确认，见 §32.74 五）。录入页的读取不变。同一响应另带这些成员冻结时的人员类型（`userTypes`，名称取活的用户类型），供没有目录权限、也没有批次管理权的录入者在「按组织选择」里按类型收窄。**修订 2026-09-26（审查后续第二轮，树外的所选单位）**：单位树随在册状态筛选重读，先选中一个单位、再切到它没有成员的状态时，该单位不再在树里，但地址里的 `list-unit` 照旧筛名单（名单回答的仍是「这个单位 × 这个状态」，通常为空）。此前窄屏切换条显示「全部组织」、宽屏树上没有选中项且无法取消，界面与实际筛选不一致。现在保留该筛选并如实显示：名单上方一行「按单位筛选：{单位名}」（名字取此前读到的单位树；从未读到时写「所选单位」）并带「清除」；窄屏切换条同样显示该单位名（`data-off-tree`）。选择保留而不是自动清除，是为了不把读者的问题悄悄换成另一个——此取舍 2026-09-28 按现状确认。
⑦**同一根因的另外两处对话框（修订 2026-09-26，审查后续）**：④ 只修了结果页，辅导员与综测负责人真正会打开的另外两处仍用目录权限门控的插槽。**录入页「按组织选择」**（`RecordTargets`，录入持有者会打开）原用 `iam/people-import-picker`（`auth.user.read`），没有目录权限的录入者看到「没有浏览人员信息的权限」、按单位录入完全不可用；现改为 `iam/org-node-picker-view`（多选），单位取录入页自己有权读的 `listRosterUnits`（与名单同一坐标系、按录入读取门求交），人员类型取同一响应里的 `userTypes`（本批次冻结的类型；批次里只有一种时不显示，都不勾选即不限类型——`listUserTypeOptions` 要求批次管理权，录入者没有），右侧 `UnitRoster` 照旧逐页列出将认定给谁。**修订 2026-09-26（审查后续第二轮）**：「按组织选择」的单位树改按 `listRosterUnits` 新增的 `reading=recordable` 读取——只按读者被批次接纳的录入权（`assessment.entry.record`）覆盖求交，名册管理与重新认定都不再扩大它，与按单位认定的写入（`resolveRecordTargets` 只找录入覆盖到的在册成员）同一口径，树里不再出现认定必然找不到人的单位；没有录入权的读者该读取拒为 `AccessDenied`。`listRosterUnits` 的每个单位另带 `orgTypeId`，响应另带 `orgTypes`（做法同 `listScopeOptions`），「按组织选择」据此恢复按单位类型筛选；单位区块加了标题「组织单位」（`section` 以其为可访问名称）。已知：右侧「将认定给」的名单仍走录入页 `listParticipants` 的读取（录入 ∪ 重新认定），重新认定覆盖大于录入覆盖的读者在那里可能看到认定不会包括的人，确认一步的预览（`previewAdministrativeRecord`）以写入口径为准。**批次「工作人员」页的添加对话框**（`AddStaffDialog`，名册管理者会打开）原用 `iam/people-picker` 与 `iam/org-node-picker`（均为 `auth.user.read`），现改为 `iam/people-picker-view` + `iam/org-node-picker-view`：选人取 ③ 的候选端点（门与本对话框相同，都是名册管理；即读者 `assessment.batch.manage` 覆盖内的人——能任命何种角色仍由 `staffOptions` 逐对判定，写入仍走 rbac 的完整授权路径），单位照旧取 `staffOptions` 的本批次单位。添加参评人与添加工作人员的候选分页共用一个 hook。~~已知边界：主站位在读者管理范围之外、但按任命规则仍可被任命的人，在添加工作人员对话框里找不到；此前有目录权限的读者可以从目录里找到他们。~~ **修订 2026-09-26（审查后续第二轮）**：选人一步先看目录选择器 `iam/people-picker` 是否下发（它只下发给有 `auth.user.read` 的读者）：下发时用它，人员范围与改动前一致，主站位在管理范围之外、但按任命规则可被任命的人照样找得到，本批次候选端点不再请求；未下发时才退回 `iam/people-picker-view` + ③ 的候选端点。能任命何种角色仍由 `staffOptions` 逐对判定，写入仍走 rbac 的完整授权路径。已知边界只剩：没有目录读权限的读者找不到管理范围之外、但可被任命的人；按任命可达范围单独做候选端点要新增路由，待用户决定。**「从组织导入」**（④ 里换成的裸 `TreeSelect` 丢了目录选择器原有的搜索与按单位类型筛选，单位成百上千时只能逐层展开）：改为 `iam/org-node-picker-view`（多选，自带搜索；搜索或筛选时变成平铺列表）；`listScopeOptions` 另返回这些单位的类型名（`orgTypes`），契约 `OrgNodePickerViewContext` 增加可选的 `orgTypes`，auth 的 view 拿到它才提供「组织类型」筛选（不给则只有搜索，行为同前）；插槽缺席时退回原 `TreeSelect`。

**32.93 审核链走不通：只预警、不拦截；参评人一进批次即见；批次级读取现算**（2026-09-26，用户裁决，第二批试用反馈）。系统管理员（站在租户根）提交一道由班长、学委审核的题时才被告知「审核层级与所属组织不匹配」，用户认为这类问题应在进入批次、配置流程时就被发现，而不是转嫁给参评人。
①**判定**：某参评人对某题的某条路线「无处可立」，当且仅当该路线每一步都是 `roleAt`，且其冻结 lineage 不含任何一步要求的单位类型；`nearestRole` 步骤总有落点（找到持有人，或空缺待任命，ADR 0007 第二种情形），含它的路线对任何人都可达。判定只读配置与冻结 lineage，不查库（`routeReaches`，`review/chain.ts`），与写入端 `enterableFrom(resolvePolicy(...), route, 0) !== null` 等价，`review-reach.test.ts` 按 lineage × 路线逐一钉住。它是必要条件而非充分条件：同轮回避等只在开轮时才知道的原因仍由写入回答。
②**只预警、不拦截**：保存与发布题目、纳入名单都不因此被拒（与 §32.83⑥「配置期缺口标出但不挡保存」一致，避免「先改名单还是先改题目」的互锁）；ADR 0007 的兜底拒绝不变——提交时 `review-level-missing`，申诉与复查开轮时同一拒绝——作为读与写之间名单或流程变化时的最后一道防线。系统账户等非参评类型被手工纳入名单时给警告、不拒绝（这类人站在租户根，对按班级、年级取人的路线正是无处可立，④ 的读取会数到他们）。**名单侧接入（2026-09-27，第二批反馈后续）**：`addParticipants`、`importParticipants` 与 `previewImport` 的响应在原计数旁增 `cannotSubmit`（这些人中有多少人被某题普通路线找不到落点，与 ④ 的 `cannotSubmit` 同一判定、同一去重）与 `systemAccounts`（其中人员类型 `is_system` 的人数；「非参评类型」目前只以系统账户这一可靠信号判定，其余类型是否参评由管理员自己把握，不做推断）；写入照常成功，两个数在写入提交之后读取，不延长批次锁。站位差异（`listParticipantPlacements`）每行增 `unfileableAfterSync`：按组织当前站位同步后，普通路线找不到落点的题数（读者看不到新站位时为 null）。界面：无法申报的常驻提示统一放在项目配置页，来源为 ④ 的 `unreachable.cannotSubmit`，参评名单不重复提示。查看详情打开无法申报的项目对话框，每题写出审核层级，并可进入项目设置；人员详情按需加载，每页 10 人、限高滚动、分页保持可见，缺学工号时明确显示未绑定。名单添加或导入结果仍保留本次操作涉及的局部警告及详情入口；添加人员有警告时对话框不关闭，改为显示「已加入 N 人」及两类警告（附「查看」通往同一对话框），没有警告时照旧关闭并提示；导入在确认前按预览列出同样两类警告，导入后同样显示结果；检查组织变更的每行在可同步时写「同步后将无法申报 N 个项目」。均只预警、不拦截。**修订 2026-09-27（第二轮审查后续，写入后读不到）**：`addParticipants`、`importParticipants` 响应里的 `cannotSubmit`、`systemAccounts` 改为可空：两个数在写入提交之后另读，读取失败时记一条警告日志并返回 null，写入照常成功（此前经 `dieQuery` 变成 500，人已经进了名单，界面却停在选人一步报错，读者再点一次只会得到全部「已跳过」）；界面对 null 不提示，照常关闭并提示已加入。`previewImport` 是纯读取，仍返回数字、失败照常报错。**修订 2026-09-27（第二轮审查后续，同步的代价只数同步造成的）**：站位差异每行的 `unfileableAfterSync` 改为 `closedBySync`：本批次站位下普通路线找得到、组织当前站位下找不到的题数（`closedByMove`，`review/reach.ts`），在两处都申报不了的题不算在同步头上；读者看不到新站位时仍为 null。此前数的是同步后申报不了的全部题数，某人本来就申报不了某题（例如从一个学院办公室调到另一个），同步前后并无区别，琥珀色的「同步后将无法申报 N 个项目」却会让管理员以为应当保留原归属。界面说法改为「同步后将无法再申报 N 个项目」，仍只在 N>0 时出现。**修订 2026-09-27（第二轮审查后续，名单页的待处理）**：名单页上方的组织变更提示与「N 人无法申报部分项目」合为同一个框里的两行（宽度够时并排，手机上上下排），需要管理员决定的都用琥珀色标记，只供知晓的（组织中已无归属）用中性色；两者在实时连接重连（`sync`）时与名单行同一规则重读（此前「无法申报」的人数只在题目变化时重读）。导入对话框的两类警告移到底部、紧挨「将新增 N 人」与导入按钮，不再留在会滚出视野的选择区末尾。
③**参评人一进批次即见**（修订 §32.76 一「filing 只回答阶段与授权」：这是前端算不出的结构性原因）：`listMyEntries` 的逐题 `filing` 对「普通路线无处可立」且对参评人开放的题，`create` 与 `submit` 置 `blocked`、原因 `review-level-missing`；先问阶段门（与写入同序），再问路线，最后问本人额度。界面在「去申报」的位置写明原因并请其联系批次管理员（`assessment/entries/held-route`），不让人填完才被拒。已写下的草稿仍可编辑，卡片上的「提交」以同一原因置灰；复核路线非空但无处可立时，「申诉」以同一原因置灰（复核路线为空仍是 `no-appeal-route`）；原因码相同，说法随被挡的动作区分：送审说「审核流程」未覆盖所在组织，申诉与工作人员的复查说「复核流程」（`assessment/entry/refuse-appeal-route-missing`、`refuse-reopen-route-missing`，2026-09-27 补记）。卡片同样按写入的顺序作答：阶段关闭时先说阶段，阶段放行才说路线（题目停用、没有复核路线这两个题目自身的原因照旧排在阶段之前）。新建草稿的写入本身不拒——只在入口禁用，写入行为不变。「我的申报」的结构栏对 `create` 以 `review-level-missing` 置灰的题，在行尾状态词的位置写一个不显眼的灰色「不能申报」（题下有需要动手的申报时让位于「待修改」「草稿」等状态词），参评人不必逐题点开就知道哪些题申报不了（2026-09-27 补记）；阶段关闭等其他原因不在此标出——那些随阶段解除，点开题目即见。**补 2026-09-27（审查后续）：全部测评页的批次卡片**。卡片「我的申报」一行原先只按阶段门说「还没有开始 / 去填报」，所有题都走不通的人（例如站在租户根的系统管理员）也被请去填报。现行：`GET /assessment/standing` 的 `filing` 增加取值 `unreachable`——当前阶段向本人开放了题目、且这些题的普通路线对本人全部无处可立（与逐题 `filing` 同一判定，`submitRouteRefusal`）；只要有一道走得通就仍是 `open`，阶段未到或已过仍是 `upcoming` / `closed`（路线要等管理员改，之后的阶段也修不好它，所以只在当前阶段说）。卡片据此写「暂不能申报」，下面一行小字「各项目的审核流程均未覆盖你所在的组织，请联系批次管理员」，入口是安静的「查看」而不是「去填报」。
④**批次级读取，读时现算**：`GET /assessment/batches/{batchId}/review-alerts` 增 `unreachable`：`routes`（逐题逐路线：题目、路线、无处可立的人数、路线要求的单位类型名）、`cannotSubmit` 与 `cannotAppeal`（跨题去重的人数）；新路由 `GET /assessment/batches/{batchId}/unreachable-participants`（页码分页，按学工号再按成员 id 全序；`itemId` + `route` 问已保存的题，`nodeTypeIds` 问编辑中的流程要求的单位类型，二者恰给其一，否则 `BadRequest`），两者的门都是名册管理（与 `reviewCoverage` 同一 `requireRosterReach`）。计入的路线：普通路线只在题目对参评人开放且不是「无需审核」时（行政录入不走普通路线）；复核路线只在非空且题目有任一录入渠道时（申诉只能针对已形成的结论）。不建表、不加巡检：答案只取决于名单冻结的 lineage 与题目当前的流程，两者都只随显式写入改变，打开页面时现算即准确（同 §32.86 名单漂移的先例）；§27 禁止 v1 建通知中心，预警的出口是管理员会看的页面（题目编辑、名单、概览），由界面施工接入。
⑤**题目编辑器的呈现**（2026-09-27）：编辑中的流程按 ④ 的同一口径（普通路线只在参评人员可申报时、复核路线只在非空且有录入渠道时、任一步为「向上查找最近负责人」即不问）取其全部步骤的单位类型，以 `nodeTypeIds` 读 `unreachable-participants` 的总数，在该流程下方给出琥珀色预警与分页名单弹窗；读的是尚未保存的流程，改步骤即重读。只预警：保存按钮不因此置灰，名单读取被拒（无名册管理权）时不显示任何提示。项目配置的结构表在「审核流程」列对这类已保存的题标出人数（取 `review-alerts` 的 `unreachable.routes`，无法提交优先于无法申诉），管理员不必逐题打开即可知道该看哪一题。**修订（2026-09-27 晚）**：名单弹窗与 ② 名单页「无法申报的项目」中的人员详情列表是同一个组件（每页 10 人，预警计数与第一页同一次读取）；题目编辑器里的人员只列出、不可点开——编辑中的流程多半还没保存，改名单请到参评名单页。

**32.94 人员权限页的单位名按读者的管理范围给出**（2026-09-27，审查后续的保守处理，待用户确认）。人员权限页的每个列表和详情为每条授权给出锚定单位时，只给读者持有 `assessment.batch.manage` 的范围内的单位名（`reachableNodeNames`，与名单行的站位、导入记录的单位同一口径）；范围外的单位给 `orgNodeId` 不给名字，界面写「管理范围外的单位」，整个租户范围的授权写「全机构」。此前这两处不按读者过滤，学院级批次管理员能读到锚在学校根或其他学院的授权所在单位名。变更记录的 `orgNodeId` 为纯增量字段；名字只为当前一页现算，不再随整次比对查询。

**32.95 限定阶段在时间线上的说法：按卷面顺序点名、只对读者本人说人员范围**（2026-09-27，第二批试用反馈的收尾；补充 §11「scoped 补充期」的「范围外学生时间线显示'补充提交（仅限指定题目/人员）'」）。
①**项目按卷面顺序点名**：`GET /assessment/batches/{batchId}/timeline` 每个阶段的 `scope.items` 按卷面读的顺序给出——沿分组树自上而下，每个分组先列自己的题再进下级分组，与题目结构表同序（`sortOrder` 只是组内序号，按它全批次排序会让各组的第一题排在任何一组的第二题之前）；仍只点名已发布的题（草稿题不下发名称，停用题照常点名）。阶段安排表行上的项目名提示用同一顺序。
②**人员范围只对读者本人说**：`scope` 新增 `includesReader`（纯增量）：阶段只对部分参评人开放、且读者在本批次名单上（在册）时，回答读者是否在开放名单内；阶段不限人员、或读者不在名单上（工作人员、已移出者）时为 `null`。时间线不下发开放名单本身，也不回答任何他人。概览的「阶段进度」与手机「完整流程」据此对名单内的读者说「本阶段对你开放」、对名单外的读者说「本阶段不对你开放」，其余读者仍说「仅对部分参评人开放」。写入的判定不变——仍由阶段闸门（`participant-out-of-scope`）回答，这里只是提前告知。
③**大列表不铺开**：一个阶段开放的项目超过 3 个时，「阶段进度」只点名前 3 个并说总数（「仅开放 14 个项目：A、B、C 等」），其余点「展开全部」再列出；完整名单也可在阶段安排页该阶段的详情里查看。

**32.96 看不到的批次与不存在的批次同一个答复**（2026-09-26，用户裁决：第二批试用反馈后的决定 10）。用不存在的批次地址打开工作区时，整套外壳照常画出，只在内容区挂一句红字；而读者看不到的批次答 403、不存在的答 404，等于告诉拿到 id 的人「这里有一个批次」。
①**服务端**：`getBatch` 与每个批次页都会读的「我的桌面」（`me/overview`、`me/activity`）对读者看不到的批次答 `ASSESSMENT_BATCH_NOT_FOUND`（404），与不存在的 id 完全相同；`getBatch` 与 `me/activity` 的错误声明因此不再含 403（`me/overview` 仍声明，它读参评人摘要的那一步在类型上还带着可见性拒绝，实际已不可达）。可见性的判定不变（仍是 `batchVisibleTo`：管理者、在册参评人、被接纳的工作人员）。`getTimeline` 与 `watchBatch` 对不存在与看不到本就同答 403，不泄露存在性，不改。**未改的次级读取**：题目、申报、成绩、名册类读取（经 `requireBatchVisible` 或名册门 `requireRosterReach`）对看不到的批次仍答 403，对不存在的答 404——它们只在批次页已经读到批次之后才会被问到；统一它们要改 entry / item / scoring 三个服务的依赖接口并让名册门先问可见性，留待另行裁决。
②**批次页整页缺席**（`docs/notes/ui-composition.md`「主体缺席」的批次接入）：侧栏顶部的批次标题（`RoundHead`）是批次的读取者，读到 `ASSESSMENT_BATCH_NOT_FOUND`、地址里的 id 形状不对（不发请求）、或首次读取就失败时发布主体缺席，外壳收起侧栏、上下文带与底栏，只留产品顶栏，在页面原位置显示整页状态：不存在与看不到合成一句「找不到该批次 / 批次可能已删除，或你没有查看权限」，只给「返回全部测评」；断网、服务不可用、其他失败给重试与返回。已经显示着的批次不因一次后台读取失败被收起。`BatchScreen` 在没有外壳替它收起时自己画同一个整页状态，并且不再为不存在的批次画本节页头。
③**能力不符的子页**：批次存在、但此页不是给这位读者的（不在名单却打开「我的申报」「我的成绩」，不管理本批次却打开阶段安排、人员权限、批次设置，既不管理也不能重新认定却打开参评名单），`BatchScreen` 依据 `getBatch` 已带的 `capabilities`（服务端投影，前端不自行推算权限）在内容区显示区块级「无权」状态并给出「返回概览」，外壳与侧栏保留，页面自己的读取不再发出。项目配置对非管理者本就是只读可看，不拦；行政认定页已有自己的「无录入权限」答复，不重复；审核两页的接入（`requires="review"`）留给审核工作台施工。

**32.97 概览为批次管理者汇总「批次管理」待办；侧栏入口带警示圆点**（2026-09-26，用户裁决：第二批试用反馈后的决定 4；修订 §32.73 六）。暂无审核人、审核流程走不通、参评名单组织侧变化、人员权限组织侧变化原先只在各自页面里提示，管理员不逐页打开就不知道。
①**概览的「需要你处理」增加「批次管理」一组**，只对批次管理者（`getBatch.capabilities.manage`）出现，排在申报、审核两组之后，每类一行摘要加去处：暂无审核人（`review-alerts.groups`：等待的申报条数与单位数，第二行列出至多 3 个单位及缺少的角色，「去任命」到人员权限）；审核流程走不通（`review-alerts.unreachable`：普通路线无处可立的人数，没有时说复核路线的人数，第二行列出涉及的项目，「去项目配置」）；参评名单组织侧变化（`participant-placements` 的 `changedTotal`，没有时说 `unavailableTotal`，「去参评名单」）；人员权限组织侧变化（`access/sync` 的 `pendingTotal`，「去人员权限」；已随组织撤销而失效的授权 `lapsedTotal` 已经生效、不需要决定，不列）。计数只取各页面自己用的那几条读取（名单与授权只取第一页的总数），与页面共享缓存、同时刷新；不新增接口、不建表、不巡检（§32.93 ④ 的理由同样适用）。任一读取失败时该组给一行「暂时无法读取」与重试，不静默消失。非管理者不发这些读取。**修订（2026-09-27，审查后续）**：审核流程走不通按路线分成两行——普通路线无处可立的人「无法提交」，只列普通路线走不通的项目；复核路线无处可立的人「无法申诉」，另起一行，只列复核路线走不通的项目；两行各数各的人（`cannotSubmit` / `cannotAppeal`），同一道题可以同时出现在两行。原先合成一行时，只有申诉走不通的题也被说成「无法提交」，不能申诉的人数不见了，管理员会照着去改错的流程。第二行点名超过 3 个时总数写在句首（「共 N 处：…等」「N 个项目无法提交：…等」）：第二行最多两行，总数原先写在句末，窄屏上正好被截掉。
②**纯管理员也有桌面**（修订 §32.73 六「纯管理员两分支皆 null,桌面整体隐去,只读进程」）：两分支皆 null 的批次管理者看到「需要你处理」（有事时是「批次管理」一组，没有时是「暂时没有需要你处理的事项」），手机上不再是空白页；「最近动态」只写读者自己的申报与审核故事，纯管理员没有，因此不显示该区。
③**侧栏状态圆点**：`workspace-shell/navigation-badge` 的 `assessment/batch-admin-alerts` 贡献仅对批次管理者可见。「项目配置」（暂无审核人或走不通）、「参评名单」（组织侧归属变化）、「人员权限」（待同步的授权变化）使用琥珀色圆点，判定与概览同源，带可读名称「有待办」。人员权限仅有已自动失效的授权（`lapsedTotal > 0`）时使用灰色圆点，带可读名称「有权限失效信息」；同时存在待同步项时优先显示琥珀色（2026-12-26 起取消灰色圆点：失去的权限在标为已读之前与其他变更一起计数，归档批次不显示圆点，见 §32.124）。归档批次不再接纳任命、名单或题目变化，因此不显示琥珀色圆点、不读取审核与名单待办；人员权限仍读取同一个 `access/sync` 摘要以显示灰色信息点，该同步对话框只允许查看或清除失效记录，不能接受新增、扩大的授权（§32.90①）。已失效信息不进入概览的待办组。圆点不用数字，因为三处数的是不同对象；侧栏收起时仍随文字一起收起。**页面提示统一呈现（2026-10-08，用户要求）**：参评名单、人员权限和项目配置共用 `@qualy/ui/page-notices`，提示固定在当前内容区底部，使用有底色的提示卡片，不占页头或额外插入正文横幅；多条提示默认折叠，鼠标悬停展开，也可通过按钮与键盘操作，展开区按内容区可用高度滚动。按提示实际高度留出空间并避开底部导航；参评名单的组织提示位于右侧名单卡片内、分页之后，无提示时不留空槽，左右卡片滚到底时保持相同底部间距。点击后进入对应详情，不重复提供同义 tooltip。项目配置将缺审核人、无法申报与无法申诉均纳入这一出口，参评名单不重复展示无法申报提示或因此亮起侧栏圆点。参评名单承接组织归属变化，人员权限承接组织侧授权变化。名单与项目配置在归档后不再展示不能处理的警告，与侧栏同口径。
④**概览自身读取失败**（`me/overview`、`me/activity`）不再是一行红字：在原位置显示区块级状态（按失败类型说话、可重试），已经显示的内容不因后台刷新失败被替换。

**32.98 查看全部申报是独立的读取权限；从未提交的草稿只属于本人；工作人员读最后提交的版本**（2026-09-29，用户裁决，线上辅导员视角的缺陷之后：辅导员在结果页能看到分组分数与部分行政认定，却打不开参评人自己提交的条目）。

①**新权限 `assessment.entry.read-all`**（org-node，「查看全部申报」）：在被批次接纳的授权覆盖范围内，无任务上下文地列出与查看参评人提交过的全部申报、成绩账页与认定历史，只读，单凭它不能改动任何东西。与其他工作人员权限同等对待：进 `BATCH_STAFF_CODES` 与接纳基线，不进 `PHASE_GATED_CODES`（读取不是日历开的窗），不进 `EXPLICIT_ONLY_STAFF_CODES`（`all-active` 角色照常携带），可经任命授出、可被批次禁用；「全部」指授权覆盖范围之内。重新认定隐含这一读取（§32.91② 裁决 #33 不变）；复查（reopen）不隐含它。

②**原则**（用户）：读取权限与写操作权限正交；正式提交的数据与私人工作草稿隔离；页面入口不能反过来决定领域权限。需要无任务上下文地枚举或查看参评人完整申报的接口，要求名册管理、read-all 或重新认定；基于审核、复查、行政录入等具体任务上下文的受限读取仍按各自权限判定，不做全局替换。

③**读取门**：`requireAccountReach` 返回 `whole`（名册管理，或覆盖该参评人的 read-all / 重新认定）或 `account`（只有录入覆盖）。`account` 照旧读整本成绩账（§30 第 12 条），**但不打开任何申报**（修订 §32.91② 2026-09-28 的「只列行政条目」，用户：没有阅读权限就不论行政认定还是普通申报都不读）：`listParticipantEntries` 拒为 `AccessDenied`，账行一律不带条目 id（`linkingOnly(account, ∅)`）。`getParticipant` 的响应带 `claims`（此人的申报对该读者是否可读），结果页据此只留「成绩」一栏、不出现「申报」标签，地址指向申报栏时落到成绩栏——不出现点开才说无权的标签。录入持有者读行政条目的任务上下文在录入页：`mayReadEntry` 的录入门保留（按 id 打开自己可录的行政条目）；IAM 用户详情的申报列表（`userEntriesPage`）属无任务上下文的枚举，去掉录入门，只剩本人、名册管理、read-all / 重新认定。

④**两张名单分开授权**：结果页名单（`listParticipantAccounts`、`listRosterUnits reading=accounts`、逐页总分 `requireAccountsReach`）= 名册管理 ∪ 覆盖范围内的 read-all / 重新认定 / 录入；录入页名单（`listParticipants`、`listRosterUnits reading=record`）= 名册管理 ∪ 覆盖范围内的录入——只有读取权的人不再看到「可录入的人」（此前重新认定持有者也在这张名单上）。批次能力新增 `capabilities.readAll`；结果页入口 `holdsStanding(…, 'results')` = manage ∨ readAll ∨ redetermine ∨ record；事件流的 `readsAccounts` 加入 readAll。

⑤**最后提交的版本** `entries.last_submitted_revision_id`（可空；外键 `(tenant_id, id, last_submitted_revision_id) → entry_revisions (tenant_id, entry_id, id) on delete restrict`；检查 `chk_entries_handed_in`：状态不是 draft / voided 时必有）。不变量：从未提交为 null；首次提交（进入审核，或无需审核的题目按规则认定）取当前版本；退回后修改，当前版本是新的工作版本而它仍是退回前那版；再次提交取新版本；撤回、放弃、作废都不动它；行政录入与导入写入即算提交。写入点只有三处：`setEntryState({ handedIn: true })`（提交与规则认定）与 `approveNewEntries`（行政写入）。

⑥**本人以外的一切读者**（名册管理者、read-all、重新认定、录入、审核人）：从未提交的草稿不可见（`mayReadEntry` 除本人外的门只开已提交的条目，拒为 `ASSESSMENT_ENTRY_NOT_FOUND`；`listParticipantEntries` 与 `userEntriesPage` 同样过滤）；看到的是最后提交的版本（`shownRevisionOf`），历史只列到该版本为止；附件只认已提交版本引用的（`citingEntries.handedIn`），工作版本新加的附件在再次提交前只有本人打得开。本人照旧读自己桌上的当前版本。名单的待处理计数本来就只数已提交的状态，不变。

⑦**迁移** `20260928193127_entry-last-submitted-revision.sql`，`-- rollout: maintenance`：检查约束会拒绝上一个 release 不写这一列的提交，两色不能在它上面并存。回填：审核中、已认定、已驳回、退回修改的条目与行政条目取当前版本（写新版本必然回到草稿，所以这些状态下当前版本就是交出的那版）；草稿与已放弃的条目按历史取「开过审核轮或做过认定的最高版本」，不取当前最新版本。升级测试 `assessment` 的 `migration-upgrade.test.ts`：服务造出七种状态 → 去掉列与约束还原旧形态 → 执行迁移 → 与服务写入的值逐条相等。生产只读模拟（2026-09-29）：31,977 条得到版本，365 条从未提交的草稿为空，按历史推断与按当前版本零分歧，零违反约束。

⑧**演示与线上**：演示种子的辅导员角色带上 read-all，`demo:check` 的辅导员项增加「读到演示学生的申报」并为必需项。线上已有租户的辅导员角色要由管理员在角色里加上该权限，再在各批次「同步组织权限」（租户扩权须显式同步，§32.45）。

⑨三格记录：没有新的 mutation，审计、领域历史、遥测都不涉及。

**32.99 历史认定的读取范围**（2026-11-11，用户裁决）。申报历史保留每次已经生效的认定，包括各轮终审、统一认定和管理员重新认定。认定值以当次题目版本冻结的字段解释，后来的替换、退回或复核不删除旧结果。申报内容区域继续只展示当前有效认定。参评人的历史接口只投影这些权威认定，过程审核意见中的认定值不进入该返回。当前审核人可在工作台查看同轮先前节点已提交的认定意见及理由，并参考历次权威认定；开放会签中的未公开投票仍按原规则保密。审核人员姓名继续服从既有身份遮蔽规则。

**32.100 审核去向与配置试算**（2026-11-11，用户要求）。新增可分配的 `assessment.review.track` 读取权限。在已有申报读取范围内，它允许查看该申报当前审核节点、组织、角色及当下候选审核人。权限自身不扩大申报或附件读取范围。参评人读取自己的申报，工作人员按原有职责范围读取他人申报；批次内权限接受、撤回与实时失效沿用现有规则。批次管理者可对任意在册人员试算当前编辑的普通和复核链条，包含未保存配置。试算复用正式组织解析、实时任命及回避检查，保持纯读取。实际在途查询读取该轮冻结链条，只返回当前节点，不披露未来节点的人员名单；已结束审核不再标为当前节点。当前会签节点只列出仍有资格、尚未投票的快照成员。2026-12-26 补（用户要求）：能够查看某参评人全部申报的人员，在参评人详情中本来就能看到每条申报的当前审核人，申报详情与之一致，不再另外要求 `assessment.review.track`；查看本人的申报仍以该权限为准。审核人的姓名可以打开，写明编号、角色和任职单位，管理批次的人员由此进入人员权限，有权查看用户的人员由此进入用户详情。

**32.101 审核步骤公开，只遮蔽后续步骤的审核人**（2026-11-12，用户裁决，修订 §32.85 ③）。审核流程的各个步骤是该项目公开的配置，审核侧读取在途轮次时，当前步骤之后的步骤（以及尚未走上的复核路线）一律返回步骤名称、组织与角色。`assessment.review.view-chain` 未在阶段开放时，只把这些后续步骤的审核人置空，并以 `veiled: true` 标记「审核人未公开」；当前步骤与已经过的步骤照常返回审核人。参评人侧的审核人遮蔽（`view-reviewers`）不变。

**32.102 模型网关的用量、预算与放行**（2026-12-19，用户裁决，修订 M9b「不做用量计费」与 `Llm.chat`）。

①**名称与边界不变**：仍是 `@qualy/plugin-llm`，与领域无关。它只认调用方传入的用途字符串和声明的数据类别，负责提供方、模型档案、调用、用量、预算、环境放行和租户总开关。章程、题目候选、审核辅助、参评人授权等综测语义全部属于 `@qualy/plugin-assessment-assist`。

②**服务形状**：唯一入口是 `Llm.generateObject`，按调用方给的 Schema 返回解码后的对象，取代 `Llm.chat`。不提供自由文本、工具循环和流式输出。解码失败返回 `LLM_OUTPUT_INVALID`，只带 Schema 解码器给出的路径与期望，不带模型原文。

③**用量与预算**：允许逐次调用台账（`llm_calls`）、按标价估算费用和三级预算，**不建设**面向租户的计费结算。

- 调用发出前按「输入上界 + 输出上限」在事务内原子预占；同一租户的预占用事务级咨询锁串行化，并发不会超额。
- 三级预算是单次、单个运行（调用方给出 `runRef` 与额度）、租户滚动窗口（默认 30 天）。
- 结算按提供方回报的用量；缺用量时按预占额计费并标记「用量未知」，不按零处理。结构化解码失败的调用同样计费。连接中断、超时、调用方取消都按预占额计为「结果未知」。提供方明确拒绝或限流（未生成）计零。
- 进程中断留下的预占由定时清理按预占额核销。
- 台账只存元数据：用途、数据类别、模型档案、token 数、估算费用、错误码、耗时。**不存**提示词、模型应答、附件和任何业务内容。

④**模型档案与放行**：可用模型以代码中的档案表为准，每一条记录实测日期、关闭思考的请求参数、是否允许图片、标价及来源。

- 生产服务器只使用已记录数据处理条款（推理地域、是否用于训练、保留期）的档案。没有的一律视为「未配置」，不发送任何内容，产品其余部分照常运行。开发专用档案（OpenAI）在生产环境不可用，生产服务器也不读取其密钥。
- 不跨提供方自动切换：换提供方就是换数据接收方，只能由部署配置显式指定。

⑤**隐私红线不变**（已由 §32.113 修订，改为按来源和条件放行）：数据类别 `personal`（可识别个人的材料）在任何档案、任何环境都不放行。放开需要先形成 M4 的授权与生命周期裁决，再修订 M9b，不能靠改配置实现。

⑥**租户总开关**（已由 §32.113 的逐项开通取代，表已删除）：没有记录即未开启，开启时必须记录接受的服务条款版本。每次开或关都推进代次，调用结果带回放行时的代次，供业务插件丢弃关闭再开启前发起的迟到结果。开关变更进入审计；台账是计费记录，不进审计；性能与故障进入遥测。

**32.103 模型网关的调用顺序、失败计费、预算语义与台账留存**（2026-12-19，用户复核 M0 后裁决，修订 §32.102 ③④）。实现细节与上游依据见 [Effect AI 实测笔记](notes/effect-ai.md)。

①**先排队，后复核与预占**：调用先取得进程内并发许可（排队有独立的等待上限，超时以 `busy` 拒绝、不写台账），再在一个短事务里锁定租户、读取开关、核对代次与预算并写入预占，提交后立即发送；调用超时只从发送开始计。调用方必须传入其工作开始时的开关代次，排队中失去资格或跨越「关闭再开启」的调用一律不发出。已经发出、在开关变更后返回的成功应答照常记账，但不交给业务（`LLM_RESULT_DISCARDED`）。

②**不在业务事务内调用模型**：网关检测到调用方处于数据库事务中时直接以缺陷失败。业务采用「短事务领取与读取 → 事务外调用模型 → 短事务条件写回」，已发出调用的台账不随后续业务失败回滚。

③**失败计费**：只有能证明未生成内容的失败计零（限流、配额耗尽、鉴权失败、请求被拒、Schema 不受支持、请求未能发出）。5xx、连接中断、超时、取消、内容策略拒绝、应答无法解析与未知错误都按「结果未知」结算：有用量按用量，否则按预占额。迟到的真实结算可覆盖清扫的 `abandoned` 核销，其他结算冲突以台账为准。

④**预算语义**：三级预算是发送前的准入上限，不是真实账单的硬上限。文本与 Schema 按字节估算（2027-01-02 起两个字节算一个 token，此前一个字节算一个）、输出按上限全额计；提供方模板余量与图片计数同样属于估算。只接受限定格式、数量、大小与尺寸的图片字节。实际费用超过预占时按实际记账并告警，后续预算按台账实际额统计。

⑤**放行分三步**：条款已核验（`terms`）、批准生产使用（`production`）、所配置端点属于档案覆盖的地域端点，三者分别记录、全部满足才可在生产使用；写入条款摘要不等于批准生产。开发专用档案（OpenAI）只允许合成数据与公开规则，不接收租户资料。是否允许发送不以 `NODE_ENV` 单独判断，还取决于档案、数据类别和机构开关。

⑥**台账留存**：`llm_calls` 自结算完成（`settled_at`）起保存三年，到期由网关定时分批删除；未结算预占不删，仍在计费中的运行整体保留；清理不依赖模型 key、模型可用性或机构开关，机构停用 AI 或执行立即清除不提前删除留存期内的台账。三年是产品运维与成本管理决定，不是对法定保存期限的声明；台账只存元数据，`purpose` 与 `runRef` 只能是受控用途码和内部引用，不能承担个人信息处理的合规举证。

**32.104 机构启用 AI、启用须知与确认历史**（2026-12-19，用户裁决，修订 §32.102 ⑥）。

①**开关与权限**：机构 AI 总开关默认关闭。新增租户级权限 `llm.tenant.manage`，机构管理员默认持有，可经现有 RBAC 委派给其他租户级角色；组织范围与批次范围的角色不能因此获得。管理页面放在「组织」导航下，参照登录方式页面装配。启用、停用、重新确认与更新披露信息都在服务端复核权限，并在同一事务内完成状态变更、确认记录与审计。模型未配置或披露信息不全时，仍允许查看状态、停用和执行必要清理。

②**启用须知**：首版条款版本 `2026-12`。须知内容按当前实际开放的能力裁剪，服务商、模型、处理范围与地域取自当前有效配置和经核验的服务商档案，不发布占位符，不把某一家服务商的示例写成通用条款。管理员确认前看到的是已填入实际信息的完整须知，确认框默认不选。未核实的信息、缺失的运营方资料或条款摘要，均不能进入正式启用流程。

③**确认记录**：每次确认追加一条不可改写的记录，可还原：机构标识与当时确认的机构全称、责任部门与公开联系方式、系统运营方及其数据处理角色、模型服务商与实际接收方、模型与服务类型、数据处理地域、材料范围、处理目的与留存规则、实际展示的须知版本、语言、完整正文快照与摘要值、操作人、确认时间与启停代次，以及该确认的生效、失效与被替代情况。机构资料、部署配置、服务商档案或须知文本之后的变化不改写过去的记录。审计只记事件摘要与关联标识，不重复保存正文和联系方式。

④**一般更新与实质变更**：仅联系方式、责任部门或机构名称的更新形成新的确认记录、替代旧记录，不推进代次，不要求参评人重新选择。服务商、实际接收方、处理目的、材料范围、处理地域、运营方主体或部署环境等实质条件变化时，网关停止按旧范围发送，须重新确认后才按新范围处理；重新确认推进代次。实际处理主体的变更不能只按名称字符串判断，须停用后重新启用。

⑤**机构资料的归属**：机构显示名称（现有 `tenant.name`）、主体全称、统一社会信用代码、主体核验与公共联系方式，长期由平台租户管理与机构设置统一维护；`tenantId` 继续承担租户身份与数据隔离，不以信用代码为主键。过渡期由管理员在启用时填写：机构全称以 `tenant.name` 预填、须核对，演示或默认名称不能直接作为主体全称；修改披露用的全称不改租户名称或根组织名称。责任部门与公开联系方式按 AI 用途单独填写，不默认使用管理员个人账号、恢复邮箱或发信地址。最近一次有效填写用于下次预填。机构资料能力建成后改为从那里读取默认值，确认历史仍由 llm 插件独立保存快照。

⑥**系统运营方**：部署级信息，由 `QUALY_OPERATOR_NAME`、`QUALY_OPERATOR_CONTACT` 配置，只把这两个公开字段投影到页面与文书。运营方与使用机构、云基础设施提供商、模型服务商分别表达，私有化部署时可以是同一主体。生产缺少运营方资料时不能新启用 AI；开发环境缺少时使用明确标注的示例信息，不虚构真实主体，也不放宽任何数据发送限制。资料是否真实、材料能否发送不以 `NODE_ENV` 单独判断。

⑦**留存**：

| 记录                                                                   | 规则                                                                 |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------- |
| 模型调用台账                                                           | 自结算完成起 3 年，到期自动清理（§32.103 ⑥）                         |
| AI 启停、确认、清除等管理操作审计                                      | 自操作发生起至少 3 年，沿用 audit 只追加机制，本轮不新增审计删除能力 |
| 机构确认记录                                                           | 生效期间持续保存；失效或被替代之日起至少 3 年                        |
| 个人信息保护影响评估与处理情况记录、依法须保存的委托处理与对外提供记录 | 按适用法律至少 3 年                                                  |

3 年是最低期限，超过之后的留存与处置须有审计、争议处理或档案管理等依据，须知不承诺满期自动删除，也不承诺永久保存。租户物理删除会级联删除审计等记录；将来的退租、注销与平台管理功能须先妥善处理仍在留存期内的必要记录。

**32.105 参评人对申报材料 AI 核对的选择，以及 AI 数据生命周期**（2026-12-19，用户对 M0 后八个问题与「必须模式」的裁决，M4 实施前提；发送的内容与建议的形式见 §32.113）。

①**处理依据**：审核辅助读取参评人材料，以参评人本人选择「同意」为唯一依据。机构管理员启用 AI、确认须知、单方告知、提交申报或未作选择均不构成同意。首版不提供「仅告知」或「必须」模式。没有有效依据时申报照常进行，AI 不处理相关材料。M0–M3 继续禁止真实学生个人材料进入模型，M4 另行完成政策与合规核验。

②**每人每批次一次选择**（已由 §32.131 ①取代：本人一次选择，适用于本人参加的全部批次）：在已开通审核辅助的批次首次提交申报时，展示「同意」「不同意」两个默认均未选中的单选项，允许不选直接提交，沿用原提交按钮，不额外确认。区分未选择、同意、不同意、已撤回四种状态，只有「同意」允许发送；未选择不能记为本人拒绝。同一批次内处理条件不变时不重复征求。本人可在固定入口查看、更改或撤回，审核人员无须知道原因。拒绝、不选择或撤回不影响申报、人工审核、计分规则和申诉。改为同意后只对此后新发起且满足条件的核对生效，不扫描既往材料（已由 §32.134 ②修订），不重审已结案事项。

③**撤回**（清除的部分已由 §32.130 ③取代：隐藏但保存至三年期满）：立即停止新的分析任务，取消未发出的任务，丢弃进行中的结果，立即隐藏已有提示并优先排队清除（含临时产物、诊断与缓存），保留必要的授权变更记录；不改变已作出的人工审核决定，不删除正常业务材料；重新同意后不恢复旧提示。个人撤回后的删除时限单独确定，不套用机构停用的 30 天。

④**不追溯**（已由 §32.134 ①取代：批次随时可以启用）：申报期开始时没有有效 AI 政策快照的批次，不开放申报材料审核辅助；章程与公式辅助不受此限。

⑤**首版分析范围**（已由 §32.130 ⑧和 §32.131 ④扩大：包括申诉与复核，以及本人以往的申报）：初次审核轮次实际受审的申报修订、相关附件及同轮补件答复；不含申诉与复查。补件、附件、权限或相关规则变化后旧提示失效，新增材料须仍在有效告知与同意范围内。不得把审核员内部意见、他人的无关材料或完整审核历史发送给模型。

⑥**机构停用后再开启**（清理期限已由 §32.130 ③取代）：停用立即隐藏旧提示，30 天从停用时刻起算；重新开启不恢复旧提示、不延长清理期限。重新生成前重新检查权限、批次政策、有效同意与最新材料；仍覆盖当前处理范围的同意记录可以复用，但重新启用不视为参评人重新同意。停用前创建的排队任务与迟到结果一律不用。

⑦**留存范围**：主动保存的原始章程、人工确认的条款、人工补充说明、已采用的题目与正式配置、已进入个人公式库的草稿与发布版本，按正常业务生命周期管理。未采用的题目与公式候选、未经人工确认的机器切分、临时输入副本、临时附件与步骤诊断，任务结束满 30 天清理；停用时立即隐藏未采用的生成内容，清理期限取原到期日与停用满 30 天中较早者。清理不得破坏正式题目、公式或已确认条款的来源追溯。调用台账、审计与同意记录单独管理，预算统计窗口不是保留期限。M4 实施前补充持续启用期间 AI 核对提示的正常到期规则与清理验证。

⑧**锁定时点**（已由 §32.134 ①取代）：第一次实际开放申报的阶段（无论面向全部还是部分参评人）锁定整个批次的 AI 政策，复用现有阶段的时间与开放语义，不依赖调度任务是否及时执行。锁定后不能经修改时间线、停用再开启或修改机构默认值追溯改变参评人的处理条件；撤回同意与机构停用仍立即生效。

⑨**插件退役**：区分机构停用、模型暂时不可用、插件停用与插件正式退役。机构停用后由仍装配的插件继续完成到期清理。正式退役先停止新任务、处理在途任务，在插件仍装配时运行独立的 CLI 清理命令（支持预览、分批、幂等与结果统计）并核验结果，再停用或移除；部署文档写明误移除后的补救办法。resolve、启动与 plugin remove 不隐式删除业务数据，不改变现有迁移与 detached 机制，不误删正式配置、个人公式库、人工确认资料与必要审计。

**32.106 AI 相关的产品用词**（2026-12-19，用户裁决）。面向用户的中文界面：Tenant 称「机构」「本机构」或实际机构名称，Tenant Administrator 称「机构管理员」，Tenant Settings 称「机构设置」，Tenant-wide 称「全机构」；Organization 仍称「组织」，节点称「组织节点」「所在单位」；Batch 用「测评批次」「本批次」或实际批次名称，不在通用文案里默认批次属于综合素质测评；Participant 称「参评人」，Reviewer 称「审核人」「审核人员」；AI 面向审核人的输出称「AI 核对提示」，与审核人向参评人提出的修改建议区分。技术文档、代码、数据库与权限模型保留 Tenant、租户、tenantId 等称谓；将来平台管理多个租户的功能称「租户管理」。本轮只在新功能中采用，历史文案统一另行处理。

**32.107 AI 拟题（M1）的边界**（2026-12-19，按已批准计划实施，`@qualy/plugin-assessment-assist`；2026-12-21 经负责人批准修订②③④；2026-12-22 起停止投入，由 §32.108 取代，现行做法见 §32.115）。

①**输入**：批次管理者在批次的「AI 拟题」页粘贴章程原文（不超过 20000 字）或上传一张 PNG / JPEG 表格截图（不超过 1 MB，受请求体上限约束）。网关用途 `assessment-assist.item-proposal`，数据类别 `tenant_content`；原文作为外部数据交给模型，其中的指令不改变任务。

②**受限的候选结构与统一编辑器入口**（2026-12-21 修订）：模型只输出题目候选（`ItemProposal`）：标题、说明、申报通道、次数、申报字段、计分（固定分值，或「需要公式」加意图）、累计或取最高、建议计分组名称、条款引用、审核核验提示（`verificationHints`，逐次审核材料时需核对的事实，如核对献血证原件，不阻断建题）、未决政策事项（`unresolved`，会影响计分结果、次数、互斥关系或适用范围的待决问题）。模型不生成任何 ID。取消拟题卡片内的第二套建题表单；管理员核对候选后统一进入现有题目编辑器，可在空批次（0 道已有题目）中显式配置审核流程，或在批次已有题目时显式复制已有题目的审核流程作为一次性可编辑快照（后续原题变动不覆盖本次配置）。旧候选的读取与历史采用重试继续兼容；未采用的新候选不得省略最终配置退回旧直采。

③**映射与校验分级**（2026-12-21 修订）：只预填内置计算器能表达的形式：固定分值，加累计（`sum@1`）或取最高（`max@1`）。分值随职务、级别、名次变化、上限、比例或裁量都需要公式，候选标为阻断（`needs-formula`），留待公式生成与修复（M2）。缺审核流程不再在进入编辑器前阻断空批次建题；审核核验提示不阻断建题；影响得分、次数、互斥或适用范围的政策疑问必须由管理员在编辑器中通过具体配置控件明确选择后再保存，不使用形式化的“我已确认”复选框，也不由 AI 或默认值替学校拍板。最终配置经 core 窄接口 `AssessmentItemCandidates.create` 走题目编辑器同一套检查。

④**双版本留存、单事务采用与并发冲突语义**（2026-12-21 修订）：保留 AI 模型初版（第 1 版）与管理员最终确认时的人工修订记录；完整表单、计分与审核配置以创建时对应的题目首版修订（`itemRevisionId`）为准，采用记录同时保存该修订标识、来源候选版本、规范化提交摘要及未进入题目修订的必要创建期元数据（如创建时标题、计分组、申报次数），不重复拷贝整份配置。采用在单一数据库事务内按「锁定候选 → 核验开关代次、可见性与管理权限 → 校验外来幂等键 → 校验已采用与提交等价性 → 写入人工确认修订 → 经 `AssessmentItemCandidates.create`（取批次锁）创建**草稿**题目 → 写入采用记录 → 写 `assist.item-candidate.adopt` 审计」完成，任一步失败整体回滚。同一候选只能采用一次：同候选原请求的等价重试（含超时重发、题目随后被再次编辑）返回原题目；两位管理员对同一候选提交不同配置（或同键改内容）时，后提交者必须收到明确的冲突拒绝（保留其未保存编辑并提供查看已建题目的入口），绝不把他人保存结果误报为自己的保存成功；已绑定到其他候选的幂等键无论当前候选是否已采用均返回冲突。草稿被删除后仍保留历史采用事实并明确标示目标已删除，不重建第二题。题目随后走现有发布流程，AI 永不自动发布题目。

⑤**运行与租约**：请求只写入运行、输入副本和第一步，立即返回；后台工作者以租约领取（最多 3 次），在事务外调用模型，写回时核对租约代次与有效期，迟到结果只由网关记账、不进业务数据。调用方传入运行创建时的开关代次，排队期间机构停用或「关闭再开启」的运行取消。结构解码失败时带解码器给出的路径重试一次。每个运行有单独的费用额度。前端按持久化的步骤轮询，运行结束即停止。

⑥**可见与留存**：运行及其候选只在机构开关处于启用、且代次等于运行创建时的代次时可见；停用即隐藏，重新启用也不恢复。未采用的候选、输入副本与步骤自运行结束起 30 天清理；开关离开某个代次后，该代次的内容最迟在离开后 30 天清理，仍排队或运行中的任务取消。清理必须在锁定候选后重新核对已提交的采用记录，确保并发采用成功的候选、修订与运行不被误删。采用过的候选与采用记录保留，题目在开关代次可见范围内始终可追溯到被采用的候选版本。

⑦**本阶段不做**：章程库、条款切分与版本、题目与已确认条款版本的关联、人工把已有题目关联到条款（M3）；公式候选（M2）；核定分值范围与分档内置计算器另行独立实施。评测 A 用 `pnpm ai:eval` 显式区分离线回放（`--answers`）与真实调用（`--live`），记录运行标识与进度，可续跑，单实例运行。评测脚本已随旧链路一起删除（2026-12-23）。

**32.108 统一 AI 助手与业务工具**（2026-12-22，用户裁决，取代 §32.107 的专用拟题路线，修订 §32.102 ①②；④⑤⑬已由 §32.112 修订）。

①**三层分工**：业务系统负责事实与规则，在没有 AI 时完整可用；业务插件把能力以**工具**开放；统一助手负责理解请求、读取所需信息、调用工具、向用户提问和请求授权。全产品只有一个助手会话界面，首版是停靠侧栏，与业务页面并排，跨页面导航时会话不中断。业务页面只做两件事：声明当前位置，提供快捷入口（向助手预填一条消息并附上对象引用）。不再为单个功能建设专用的 AI 界面、专用生成管线或专用评测。需要结构化信息的地方由工具参数或提问选项承载，不从模型的自由文本中按关键词推断结构。

②**归属**：会话、工具注册、提问、审批与工作记录属于一个与领域无关的助手插件，和 `@qualy/plugin-llm` 一样不认识综测概念；工具由各业务插件经 capability facade 贡献，综测语义留在贡献工具的插件内。模型调用仍全部经过网关。

③**上下文分三类**：当前位置（页面声明的对象类型、标识与名称）；用户明确引用的资料（附件、选中文字、指定对象）；完成任务所需的其他信息（助手按需调用读取工具获取）。打开页面不会把页面上的全部数据发给模型。首版工具只读写配置类对象（公式、题目、计分组、批次配置）和用户在会话中提供的资料，不读取参评人材料与成绩；§32.102 ⑤与 §32.105 不变。

④**工具执行**：服务端以发起会话的用户身份执行，复用业务服务自身的身份、租户、资源与权限复核，以及事务和校验，授权与用户在页面上手动操作完全一致。参数只接受明确的单个对象引用，不提供通配、筛选式或批量写入；租户取自会话，不出现在参数里。校验失败、冲突与拒绝以结构化结果返回给模型，供其修正。

⑤**按对象归属与影响授权**（本条及表格已由 §32.112 ②至⑥取代）：

| 操作                                                             | 处理                               |
| ---------------------------------------------------------------- | ---------------------------------- |
| 读取；检查、编译、试算、影响分析                                 | 自动                               |
| 新建本会话的候选或个人草稿；修改本会话创建且之后无人改动过的草稿 | 自动，对话中出现变更卡片，可撤销   |
| 修改用户原有的草稿或他人可见的草稿                               | 展示差异，由人应用                 |
| 在共享的批次配置中新建或修改多个对象                             | 先提交计划，批准后在计划范围内执行 |
| 发布公式、激活题目、确认文档                                     | 每项由人明确确认后执行             |
| 公示、成绩调整、删除、角色权限、机构 AI 开关、参评人同意         | 不开放为工具                       |

计划写明目标批次，新建、修改、复用的对象及版本，以及明确不做的事；超出计划范围的操作须重新批准。用户正在编辑、存在未保存改动的对象，工具拒绝写入并说明原因。确认与批准由人点击后，以该用户身份执行，AI 不自行发布。

⑥**差异的两种基准**：一是相对 AI 动手前的版本，显示 AI 改了什么，默认展示这一种；二是相对已发布版本，显示这份草稿整体改了什么。对话中只展示摘要卡片（字段级变化、未变部分的计数、试算结果）。完整审阅在业务页面原有的编辑器中进行：业务页面提供草稿版本对比，这一能力不专属于 AI，也不为对话框复制编辑器。

⑦**工作记录**：会话除消息外，单独保存以下内容：目标；所依据资料的引用（文档版本与位置）；用户已作出的决定；已创建或修改对象的真实引用与版本；待处理事项与待批准请求；执行进度。上下文压缩只作用于消息与工具结果，不丢弃工作记录。工作记录只记录这次会话做了什么，不是业务事实的来源，业务事实以业务表为准。

⑧**网关修订**：§32.102 ②的「唯一入口是 `generateObject`，不提供自由文本、工具循环和流式输出」修订为：网关另提供带工具的单轮生成，每一轮单独预占、结算并记入台账；多轮循环由助手插件驱动。会话设单独的费用额度，沿用「运行」预算（以会话作为 `runRef`）。网关提供流式输出，以流结束时的用量结算；中断或取消时，按 §32.103 ③作为「结果未知」处理。思考默认关闭，由模型档案决定是否开启。依据：2026-12-22 的工具调用探测（[Effect AI 实测笔记](notes/effect-ai.md)）。该次探测在短会话中验证了多轮调用、出错后重试、并行调用、提问后导出恢复、审批与拒绝、流式用量；长任务的可靠性与真实规则的理解准确率，在首个里程碑中验证。放行、计费、台账留存与机构开关规则不变。

⑨**旧实现处置**：§32.107 的 AI 拟题停止投入，页面入口下线；服务端、数据表与迁移暂时保留，待统一助手链路可靠后退役，退役时清理按 §32.105 ⑨执行。核心项目编辑器恢复到不含外部草稿槽位的状态；`AssessmentItemCandidates` 服务端门面保留，作为题目工具的基础。现有公式助手保留，作为兜底；助手链路可靠后迁移其能力。（2026-12-23 已退役：服务、接口、提示词、评测脚本和数据表均已删除。）

⑩**首个里程碑与止损**：用户在侧栏提交一段计分规定，助手查找公式库，向用户提问，生成公式草稿并试算；用户在公式编辑器中按两种基准核对后应用；刷新页面后会话与工作记录可以继续。达到上述标准即停止扩展。若到 2026-12-28 仍不可靠，以现有公式助手作为本阶段成果，统一助手顺延。

⑪**入口与机构开关**：机构从未开启 AI 时，不显示助手入口。开启后又停用时，入口与全部会话一起隐藏，不能再发起调用，数据照常留存。重新开启后，用户本人未删除的会话恢复可见；停用前尚未执行的计划与待批准请求一律作废，以代次为准，沿用 §32.103 ①。

⑫**会话的可见、删除与留存**：会话内容包括消息、用户提供的资料、工具调用及其结果，只有创建者本人可以在界面上查看。机构管理员不能查看任何人的会话内容。首版不提供查看他人会话的接口或入口。用户删除会话后，会话从其视图中移除，后台继续保存。会话内容自最后一次活动或删除时起保存 3 年，到期由定时任务彻底删除；在此期间只有系统运营方为安全或争议处理调取，首版没有调取接口。首版不提供机构级的立即清除。将来提供时，作用是把本机构全部会话从所有用户的视图中移除（删除标记），后台留存期不变；退租与注销时的处理同 §32.104 ⑦。机构启用须知与助手面板写明上述保存期限与调取方式，并提醒不要粘贴参评人个人信息；§32.102 ⑤不变。

⑬**留痕**：助手执行的每一次写操作和用户的每一次批准、确认，在机构审计中记录一条元数据：会话、工具、目标对象与版本、批准人、结果。不记录正文。机构管理员通过现有审计页面查看。业务对象的修订记录照旧，作者为发起会话的用户；可以附加来源会话的引用，便于从对象回到对话，但这只是提示，不作为「由 AI 生成」的证明。台账仍只存元数据，§32.103 ⑥不变。

会话标题的来源必须可以追溯（2026-12-23 用户裁决）：每次由模型起标题，无论是否采用，都在该会话内保存模型原始输出、所属轮次、对应的台账调用、模型、时间与处理结果。标题之后被用户改名，这些记录不变。它属于会话内容，可见范围与留存期同⑫，不写入台账或机构审计。像在回答用户、超出标题长度的输出整条不采用，不截取使用。

**32.109 AI 功能的开通、处理条件与使用者知情**（2026-12-22，用户裁决；取消 §32.102 ⑥与 §32.103 ①中的开关代次，修订 §32.104 ①④与 §32.108 ⑪；⑤的条件项增加「操作」一类，见 §32.112 ⑧）。

①**按功能开通**：机构管理员逐项开通 AI 功能。功能由插件声明（标识、名称、处理目的、读取的数据类别），网关只管理开关，不理解功能的内容。新增的功能默认不开通。未开通或已关闭的功能不显示入口，后端拒绝新的调用。关闭和重新开通都不改动已有数据，重新开通后原样恢复。不再使用「代次」：调用发出前和结果写回时，都按当时的开通状态和处理条件检查，不比较调用发起时的状态；写回时已不满足条件的结果只记入台账，不交给业务。机构开通与 RBAC 分开：开通决定本机构是否使用某项功能，`assistant.use` 等权限决定谁可以使用。首版只默认授予工作人员角色，参评人没有。

②**处理条件以条件项表达**：一项功能的处理条件是一组条件项。每一项由一个稳定标识和一段面向用户的说明组成，从当前有效配置自动推导，不靠人工维护版本号：

- 服务商档案：实际接收方、处理地域；
- 部署配置：系统运营方；
- 功能声明：处理目的、读取的数据类别；
- 裁决：相关记录的留存期限，例如会话 3 年。

模型名称、联系方式、责任部门和须知措辞不是条件项。

③**覆盖规则**：管理员确认某项功能时，记录当时展示的全部条件项，连同 §32.104 ③规定的须知快照。发送前要求这项功能当前的条件项全部包含在已确认的集合里，因此：

- 条件收窄（少了某一项）不需要重新确认；
- 某项功能新增条件项（例如开始读取新的数据类别）时，只有这项功能暂停；
- 更换接收方、地域或运营方时，所有功能的对应条件项都会变化，全部暂停，等管理员重新确认。

重新确认的页面逐项列出新增和变化的条件项。§32.104 ④所说的一般更新（联系方式、责任部门、机构名称）不改变条件项。

④**使用者知情**：使用者第一次打开某项功能时，看到一段简短说明，内容包括接收方、地域、留存期限，并提醒不要粘贴参评人的个人信息。使用者选择「开始使用」或「暂不使用」：选「开始使用」时，记录使用者看到的条件项，然后进入功能；选「暂不使用」时，只关闭说明，不留下记录，也不影响其他功能。这是知情告知，不是处理依据：工作人员在机构开通的范围内使用，依据是机构的开通确认。条件项超出使用者已确认的集合时，再次展示说明，后端在发送前同样核对。参评人材料的处理依据仍是 §32.105 规定的本人同意，不适用本条。

⑤**条件项的结构**：条件项是有类型的结构，不是文本。

- 每一项包含类别（`recipient`、`region`、`operator`、`purpose`、`data`、`retention`）、稳定标识，以及该类别需要的参数（例如留存期限 `P3Y`），由 Schema 校验。比较时使用由这三部分拼成的规范键，例如 `retention:assistant.conversation:P3Y`。
- 面向用户的说明，按类别和参数在展示时由消息目录渲染，不存进条件项。
- 接收方和地域来自服务商档案中的结构化字段。系统运营方使用部署配置中稳定的运营方标识（新增 `QUALY_OPERATOR_ID`），名称和联系方式只用于展示，修改它们不改变条件项，以免按名称字符串判断主体。
- 数据类别和处理目的由声明功能的插件提供标识和消息，网关在启动时校验唯一性。
- 已确认的集合以结构化形式保存，可以和当前要求的条件项逐项比较。§32.104 ③规定的确认记录另外保存当时渲染出的完整正文快照，这是对外可还原的证据。

⑥**审计**：以下每一次都记入审计：开通、关闭、确认、重新确认，每一项功能各记一条。审计内容包括：操作人、功能标识、开关前后的状态，以及本次新增、移除的条件项规范键。正文快照和联系方式不重复写入审计。条件变化导致的暂停不是操作，不进入审计，由管理页显示状态和变化。`assistant.use` 等权限的授予与撤销，照常由 RBAC 审计。使用者的「开始使用」记录由网关保存，不进入审计。

⑦**过渡**：现有的总开关、代次和确认记录，继续服务现有的公式助手，直到它退役。新功能只使用本条的机制。（2026-12-23 公式助手已退役，总开关与代次随之停用，两张表保留，不再读写。）迁移只新增结构，不改写已有记录。

**32.110 助手新建草稿前先征得同意**（2026-12-22，用户裁决，修订 §32.108 ⑤表格第二行的前半句；已由 §32.112 ③至⑤取代，新建与其他变更使用同一套批准）。

①**新建改为先确认**：助手新建公式草稿（以及今后其他工具新建的个人草稿或候选）不再自动执行。工具被调用时，服务端先按真正新建时的同一套校验和试算预演一遍，不写业务表。预演通过后，本轮暂停，对话中出现一张确认卡片，写明将新建的对象名称和试算结果，提供「新建」「不用了」两个选择。预演未通过时不出卡片，失败结果照常交给模型修正，与 §32.108 ④一致。

②**「新建」**：由用户点击，以该用户身份执行新建。执行时重新做一遍身份、租户、权限和校验，不沿用预演的结论；预演之后状态有变化导致失败时，以结构化失败结果交给模型。新建成功后本轮自动继续，与审阅卡片「应用并保存」之后的行为一致。

③**「不用了」**：本轮结束，不自动继续，等待用户下一条消息。模型在下一轮看到「用户未同意新建」的工具结果，不得换个名字或换个工具重试同一次新建。

④**与审阅共用一套暂停**：确认卡片与 §32.108 ⑤第三行的差异审阅使用同一套暂停和恢复机制：同一时刻一个会话最多一张待处理卡片；刷新页面后卡片恢复；机构停用功能或条件项变化时（§32.109），待确认的请求作废。

⑤**不变的部分**：修改本会话新建、且之后无人改动过的草稿，仍然自动执行，对话中出现变更卡片。用户点击「新建」或「不用了」，按 §32.108 ⑬各记一条审计元数据，批准人为点击的用户。

**32.111 助手按能力开通、首次使用授权与变更记录**（2026-12-22，用户裁决；修订 §32.104 ③④、§32.108 ⑨⑪与 §32.109 ①③④⑦，细化 §32.110 ④；②⑤⑦中关于向模型说明、待处理卡片数量和核对原因的规定已由 §32.112 修订）。

①**服务条件与能力**：统一助手的处理条件分成两层。

- **服务条件**：助手本身必需的条件，包括服务协议、对话模型的接收方与处理地域、系统运营方、会话留存期限，以及会话消息和附件。界面称「数据处理」，不出现「共用条件」一类内部说法。
- **AI 能力**：助手能做的一类事，例如「公式编写」。每项能力有自己的名称、处理目的、读取的数据、所需业务权限，以及它额外用到的模型。能力由提供工具的业务插件声明，做法与权限点相同；助手和网关不替业务插件写死名称或数据类别。

业务插件本身不依赖 AI。能力与工具由桥接插件声明（综测为 `@qualy/plugin-assessment-assist`），不装配桥接插件和 AI 插件时，业务功能照常启动和使用。

②**可用条件**：一项能力可用，须同时满足：服务条件已由机构确认；机构管理员已开通这项能力；使用者有对应的业务权限；使用者已允许助手使用它。前三项任一不满足时，这项能力的工具和说明不交给模型，相关入口不显示，服务端拒绝调用；第四项不满足时按⑤询问。使用者没有任何满足前三项的能力时，不显示助手入口。机构开通和使用者允许都不能代替 RBAC。

③**暂停范围：谁用到谁暂停**。取代 §32.109 ③中「更换接收方、地域或运营方时全部暂停」。

- 服务条件超出机构已确认的范围时，整个助手暂停。
- 某项能力的条件超出已确认的范围时，只暂停这项能力，例如它开始读取新的数据，或新增了只有它使用的向量、排序模型服务商。
- 新能力默认不开通，只显示为未开通，不影响已有能力，也不算待处理事项。
- 条件收窄不需要重新确认。

接收方与处理地域成对记录和比较：甲在北京、乙在上海，与甲在上海、乙在北京是不同的条件。一项能力可以使用多个服务商和多种模型。更换模型但接收方、地域不变时，不需要重新确认，沿用 §32.109 ②。

④**机构管理员的操作**：

- **启用**：填写机构信息、勾选能力（可以全选）、阅读服务协议全文，然后一次确认。确认框默认不选。
- **开通能力**：第一次开通，或条款与上次确认时不同，展示这项能力的用途、读取的资料和发送对象，经确认后开通，不要求重读整份协议。「全部开通」只包含当时列出的能力。
- **重新开通**：条款自上次确认后没有变化时，弹出提示框说明这一点，点击「开通」后恢复，不要求再次勾选授权声明。停用后重新启用整个 AI 辅助时相同，各项能力恢复到停用前的开通状态。
- **关闭与停用**：立即生效，不删除会话和业务数据。停用期间仍可查看服务协议、修改机构信息，修改不会启用 AI 辅助。

服务协议使用版本号表示发布日期，例如 `2026-12-22`，同一天再次修订为 `2026-12-22.2`。只改措辞时更新版本号，不要求重新确认；服务范围扩大、数据处理规则变化或双方责任有实质变化时，须重新确认。本协议取代版本 `2026-12` 的启用须知，双方责任有实质变化，因此此前已开通的机构须确认一次新协议才能继续使用。

协议正文写明具体的生效日期，即确认当天（北京时间），随正文一起计入摘要并保存在条款快照中。日期在阅读后已经变化时，按条款变化处理：拒绝这次确认，展示新的正文并要求重新勾选。日期本身的变化不要求已确认的机构重新确认。

设置页和协议只陈述已经确认的事实。没有记录的事项省略不写，以第三方服务商公布的协议为准，不加「示例」「尚未核实」一类标注；能否用于生产仍由档案中的批准单独决定。

⑤**使用者首次使用时授权**：取代 §32.109 ④中按功能一次性告知的方式。

- 第一次打开助手时，展示服务条件的简短提示，选择「开始使用」或「暂不使用」。
- 模型第一次调用某项能力的工具时，服务端在读取任何数据之前暂停，对话中询问是否允许助手使用这项能力，写明读取的资料和发送对象。
- 「允许」按能力记录到账号，以后不再询问，原来的调用随即继续。「不允许」只对当次有效，结果交给模型，模型不得在同一轮重试；下一次需要时再询问。
- 授权不代替 §32.110 的新建确认和 §32.108 ⑤的修改审阅。
- 首次提示中的《当前部署与第三方模型服务说明》可以点开，内容与协议附表相同，按本机构当前已开通的能力生成；能使用助手的人都可以查看。
- 使用者可以在助手的「AI 使用说明」中收回授权。这项能力的条件超出使用者允许的范围时，重新询问。
- 能力被关闭、暂停或收回授权后，属于它的待处理请求作废，会话中以前由它的工具读取到的结果不再发给模型。会话中的文字仍可由本人查看。
- 以前读取到的结果是否发给模型，每次发送时重新判断：机构已确认服务条件和这项能力的条件、能力处于开通状态、使用者有业务权限，并且使用者的允许覆盖当前条件。任一项不满足时，只发送占位说明；重新满足后，以前的结果可以再次发给模型。作废的待处理请求和审阅不恢复。
- 本裁决实施前的会话适用同一规则。旧的整体告知不等于对某项能力的允许，使用者按新方式允许之前，以前读取到的结果不发给模型。

询问授权与 §32.110 的新建确认、§32.108 ⑤的审阅共用一套暂停：一个会话同一时刻最多一张待处理卡片，刷新页面后恢复。

⑥**变更记录**：设置页按时间列出每一次变更，不显示「生效中」「已被替代」之类的状态；当前生效的内容就是页面上展示的内容。类型固定为六种：启用 AI 辅助、停用 AI 辅助、开通能力、关闭能力、更新机构信息、重新确认条款。涉及的能力和改动的字段作为独立数据展示，不拼接成句子。一次涉及超过两项时，列表只写前两项和总数；完整清单、改动前后的值、启用时填写的机构信息和条款快照在「详情」中查看，没有更多内容的记录不显示「详情」。停用 AI 辅助不改变各项能力的开通状态，记录中不列出能力，内容显示「——」。记录每页 10 条，按时间翻页。首次启用在同一事务里写入「启用 AI 辅助」和「开通能力」两条，分别对应协议和能力条款。

每条记录只追加、不改写。启用、开通和重新确认带有**条款快照**，即当时展示的完整正文；条款未变的重新开通引用上一次的快照。查看能力条款的快照时，先展示当时生效的服务协议全文，再展示能力条款；协议全文取自当时那次确认的记录，不另存副本。更新机构信息只记录改动前后的值，不再像 §32.104 ④那样另建确认记录。§32.104 ③要求可还原的内容仍须能够还原，确认何时失效或被替代由后续记录推出。留存期限沿用 §32.104 ⑦。

变更记录与审计分工不变：审计记录操作人、类型、能力标识和条件项规范键，不保存正文、机构信息和联系方式。

⑦**界面**：

- 「数据处理」按服务商分块展示公司、处理地域、模型与类型（对话、向量、排序）；服务商多于一个时，注明各自用于哪些能力。协议附表同样逐个列出。系统运营方和会话留存期限在协议中说明，设置页不重复展示。
- 侧边栏「AI 辅助」只在需要管理员重新确认时显示提醒图标；正常、未启用和已停用都不显示。
- 对话中的步骤，最左侧图标只表示状态（进行中、完成、等待决定、有问题、未执行），对象的类型图标跟随对象名称，两者不共用位置。授权只在作出决定的那一次显示，以后使用时只显示实际执行的步骤。
- 输入框下方固定提示「AI 生成的内容可能有误，使用前请仔细核对重要信息」。
- 修改公式需要用户核对时，卡片写明原因：不是在本次对话中新建的、已经发布过，或包含用户确认或保存过的内容（2026-12-23 用户裁决）。

⑧**旧公式助手**：原有公式助手的入口、发起接口和独立开关下线，不再作为兜底。历史数据和数据表当时保留，已于 2026-12-23 连同迁移历史一并删除。

**32.112 助手与业务的边界、操作批准与会话内授权**（2026-12-23，用户裁决；修订 §32.108 ④⑤⑬、§32.109 ⑤、§32.110、§32.111 ②⑤⑦；⑨已由 §32.113 修订）。架构见 [ADR 0014](adr/0014-assistant-platform-boundary.md)，现行说明见 [AI 网关与助手](architecture/assistant.md)。

①**平台不写业务**：服务协议、网关和助手（包括系统提示词、接口、消息与界面）不出现任何业务概念。协议约束网关和助手的行为，各业务插件以及整个系统都受协议约束。业务内容由声明能力的插件提供，只出现在能力目录、能力说明、工具和卡片内容中。助手界面不为某一项业务增加开关或按钮。

②**哪些操作可以交给助手**：取代 §32.108 ⑤的表格。使用者本人有权限、并且能在卡片上看清后果的操作，都可以开放为工具，包括发布、删除、角色权限和批量操作，由业务插件逐项声明。判断依据在卡片上放不下的，由助手给出页面，由使用者在页面上完成：审核决定、成绩调整、机构 AI 的开通与条款确认、参评人同意属于这一类，仍不开放为工具。公示放在哪里，与 §30 第 5 条一并裁决，在此之前也不开放。使用者正在编辑、存在未保存改动的对象，助手不写入并说明原因，这一条不变。

③**每项变更都要批准**：除读取外，每次操作都在对话中出现一张卡片，写明做什么、对哪个对象、有什么变化、能否撤销、是否影响他人，由使用者点击「允许」或「不允许」。卡片上的事实由系统算出，助手自己的说明单独标明。原来「本次会话新建、之后无人改动过的草稿可以直接修改」的规则取消。执行时以使用者身份重新核对权限与内容，内容与卡片展示的不同就不执行。只有点击按钮算批准，在对话中打字表示同意不算。

④**本次会话中始终允许**：「允许」可以展开为三项：允许一次；本次会话中始终允许该操作，仅限该对象；本次会话中始终允许该操作。只有可以撤销并且不影响他人的操作提供后两项，发布、删除和会影响他人的操作每次都要批准。授权只在这次会话内有效，新会话不继承，可以随时收回，按授权执行的步骤标明来源。不提供长期授权，也不提供整体的模式切换。

⑤**卡片不挡对话**：卡片等待批准时，使用者可以继续提问或提出新要求，也可以一直不作决定。一次会话可以有多张等待批准的卡片。同一对象的同一种操作有了新内容时，由新卡片取代旧卡片。对象在别处被改动、能力被关闭或暂停、权限被收回时，卡片失效。不允许之后，助手不得换一种形式重新提出同一件事，除非使用者要求。

⑥**一次改多个对象**：修订 §32.108 ④。参数仍须逐个写明对象，不接受通配或按条件筛选。卡片逐个列出，可以取消勾选，只执行保留的部分。不做先批准计划、再由助手在计划范围内连续执行的方式。

⑦**让助手知道边界**：助手能看到使用者可以打开的页面，以及使用者有权限、但机构没有开通或正在暂停的能力及其原因，看不到这些能力的说明、工具和数据。只能在页面上完成的事，助手如实说明并给出打开页面的按钮，不自行跳转。使用者没有权限的功能不告诉助手，助手只说明这里做不了，可能是账号没有权限，也可能是系统没有提供。

⑧**操作进入能力条款**：每项能力除读取的数据外，还列出可以执行的操作，开通时一并展示。新增操作时只暂停这项能力，经机构管理员重新确认后恢复，规则同 §32.111 ③。

⑨**个人信息**：能力读取的数据须标明是否属于个人信息。涉及个人信息的能力单独列明信息种类，单独开通，只向助手提供使用者本人能看到的人和完成任务必需的字段，助手不对人作评价。**目前没有任何能力涉及个人信息，§32.102 ⑤、§32.105 和 M9b 的隐私红线都不变。** 开放第一项这类能力（例如按姓名或学工号查找人员）之前，须由用户另行确认，由机构完成个人信息保护影响评估和委托处理约定，并确认服务商档案允许这类数据。成绩、申报材料和证件信息不在考虑范围内。

⑩**留痕**：§32.108 ⑬的审计元数据增加操作名称和批准方式（卡片、本次会话授权、页面）。给出和收回会话授权各记一条。

⑪**来源**：①③④⑤⑥依据用户在讨论中直接提出的要求。②中留在页面完成的几类沿用 §32.108 ⑤原有的限制，⑦中不透露无权限功能沿用[浏览器公开面](architecture/browser-surface.md)的规则，两处都从严处理，可以另行放宽。⑧⑩是落实前面几条所需的设计，不是用户单独提出的要求。⑨只规定机制，是否开放没有裁决。

**32.113 个人信息按来源管理，以及 AI 审核建议**（2026-12-23，用户裁决；修订 M9b 隐私红线、§32.102 ⑤、§32.108 ③与 §32.112 ⑨，补充 §32.105；①第一行已由 §32.116 修订）。

①**按来源管理**：不再规定姓名一律不得发送。使用者会问什么无法控制，助手能读到什么、能执行什么由系统决定，规则立在后者：

| 内容的来源                       | 规则                                                                                                                                                   |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 使用者输入的文字与附件           | 不因出现姓名而拒绝。识别并拦下证件号码和系统密钥的做法已取消，由服务协议约束（§32.116 ②）                                                              |
| 助手替使用者查找人员             | 可以开放。只查使用者本人有权查看的人，助手得到姓名、单位和角色。学工号和整张名单由系统直接显示在界面上，助手只得到数量和引用，避免抄错，也减少发送内容 |
| 申报材料及其参评人的姓名         | 只用于 AI 审核建议，以参评人本人选择「同意」为前提（§32.131）                                                                                          |
| 成绩、申诉内容、审核员的内部意见 | 不发送                                                                                                                                                 |

②**审核建议可以做，审核操作不可以**：AI 审核建议是确定要做的核心功能。它只向有权审核该材料的人提供参考。作出审核决定、修改成绩的操作不开放给 AI，与 §32.112 ②一致。

③**姓名传给 AI**：审核建议同时得到材料和参评人的真实姓名，由 AI 汇总成完整的说明，例如「该份材料中的姓名与参评人的真实姓名不符，请核对」。为了减少误判，AI 须先逐字抄写材料上的姓名，再作比较；系统另用抄写的结果比对一次，两者不一致时显示「需要人工核对」。实测见 [Effect AI 笔记](notes/effect-ai.md#证书姓名核对探测2026-12-23)。

④**建议的形式**：逐项说明姓名、日期、级别、编号等与申报内容是否一致，或者看不清，并附上从材料中读到的文字。首版不给出「建议通过」或「建议不通过」。姓名一致不代表材料真实，界面不得这样表述。拼音、少见字等无法确定的情况交给审核员核对。

⑤**同意随时有效**：发送前和保存结果前，各核对一次参评人是否仍然同意。撤回之后按 §32.105 ③处理。

⑥**开放条件**（已由 §32.142 取代）：第一项涉及个人信息的能力上线前，须由机构完成个人信息保护影响评估和委托处理约定，并确认服务商档案允许这类数据。百炼服务协议 6.2.2 要求业务数据中的个人信息已征得本人充分授权。使用者可能在对话中写到姓名，因此助手本身的生产放行，也按服务商能够处理个人信息来核验。在这些条件满足、相应能力实现之前，现有代码的限制不变，真实学生材料不发送。

⑦**服务协议**：版本 2026-12-23 的正文已定稿，不再列举姓名，只禁止输入他人的隐私信息（如证件号码、联系方式），并把系统自动执行的能力纳入数据范围。正文与 §32.112 的批准方式同时上线，避免协议先于实际行为。

**32.114 项目配置页重新布局，项目可以试填、比较版本、复制和沿用流程**（2026-12-23，用户要求去掉横幅、改得更紧凑直观，并委托设计；取代 §32.83 ⑦「独立区块」、⑧中三个区域与左栏导航的部分、⑨中横幅与胶囊的部分，其余不变）。

①**结构页**：页面名称、项目数量、搜索、筛选和新建在同一行；试卷名称、总分、下限和各分组的分配情况是表格的第一行。已归档批次只读，不再提供新建、拖动和编辑分组（此前仍可点击，由服务端拒绝）。

②**项目页**：打开一个项目时，侧栏换成本批次的项目列表，正文上方是一条细栏（名称、状态、版本、保存与发布），下面是从上到下连续的一页，不再切换区域。四个部分依次是基本信息、计分、申报内容、审核流程；列表上标出当前读到哪一部分，以及哪一部分还有待完成或有误的内容。参数只有一张表，取值、预填字段和参数内容在同一行。列表展示是申报内容里始终可见的一行。

③**评分依据**（`displayConfig.basis`）：可选，填写规则的原文，随版本保存，参评人填报时和审核人审核时都能看到。它是说明，不参与计分和校验。

④**试填**：在项目旁边按参评人、工作人员、审核人三种身份填写，立即看到得分，可以一次试多条，核对合计方式和上限。计算与正式计分使用同一条路径，不写入任何数据（`POST /assessment/batches/{batchId}/item-trials`）。

⑤**版本**：列出每次保存的人、时间和理由，以及与前一版本的差别（`GET /assessment/items/{itemId}/revisions`）。「恢复此版本」只是把内容放回编辑中，保存后才成为新版本；名称、分组、申报条数和排序不在版本里，不随之恢复。

⑥**未保存的内容跟着项目走**：在项目之间切换不询问，也不丢失，列表上标出哪些项目有未保存的修改；离开这一页时才询问。没有修改时「保存」不可用。

⑦**新建与重复使用**：新项目的审核流程沿用所在分组最常用的一条，分组里没有时沿用本批次最常用的一条，并说明来自哪里；每条分值留空，标为待完成，不再预填 1 分。可以复制一个项目，也可以让一个项目沿用其他项目的审核流程和复核流程。复制和沿用只取内容，之后互不影响。

⑧**按钮与规则一致**：未启用的批次里，项目只提供「删除」；启用之后只提供「停用」并要求理由（§32.8）。某一步暂无审核人时照常保存，在流程下方说明（§32.83 ⑥）。

⑨**来源**：①②依据用户的直接要求。③至⑧是受托设计，可以另行调整。

**32.115 AI 起草项目、分值表与批量发布**（2026-12-23，用户把拟题功能的设计与实施整体委托；取代 §32.107，把 §32.108 与 §32.112 用在项目上，补充 §16 与 §32.114；②⑦中卡片的决定方式已由 §32.140 ⑥修订）。

①**分值表**（`lookup@1`）：§16 计划内的内置计分方式，计分方式由此为固定分值、分值表、公式三选一。一张表按一个或两个条件查分值，例如「级别」和「名次」。第一个条件最多 40 个选项，第二个最多 20 个。每一格都要填，可以是 0 或负数，没有填完不能保存。每个条件自动成为一项申报内容，由审核人认定，与公式的参数走同一套机制（§32.77），也可以改为固定值或只由审核人填写。改条件或选项的名称不影响计分，改分值按计分语义变更处理（§32.8）。可以从表格软件整张粘贴。不使用 AI 同样能配。

②**能力「项目编写」**：要求 `assessment.batch.manage`。只读取使用者可以管理的批次的分组与项目配置，不含任何人的信息；只能查看、不能管理的批次，助手只知道名称和状态。操作有三项：新建分组、新建项目、修改项目。它们都会被本批次的其他管理员看到，因此每次都要批准（§32.112 ④）。一次最多新建 8 个项目，在一张卡片上逐条列出，可以去掉其中任意几条。新建的项目都是未发布状态。

③**留在页面上做的事**：发布、停用和删除项目，以及修改进行中批次里已经发布的项目。它们对已有申报的影响要在页面上才看得清，助手说明并给出按钮（§32.112 ②）。

④**以原文为依据**：起草的每个项目都要写明依据哪些条文。系统到使用者给出的消息和附件里核对，找不到就退回重写，找到的原文存为评分依据（§32.114 ③）。使用者在对话里说明过的内容可以作为依据，但不写进评分依据，因为参评人和审核人会看到它。固定分值和分值表里的分值，如果在这些内容里都找不到，卡片标出「需要核对」。条文没有写明、由助手按常规补上的设置（分组、录入方式、申报条数、多条如何计入），卡片标注「原文未写明」。

⑤**先问再写**：条文缺少分值、由人在范围内裁量或互相矛盾时，助手把问题一次问完，由使用者决定，不自行取值。条文规定在一个范围内核定分值的，用公式把核定值作为参数，限定在条文的范围内，由审核人认定，不要求参评人填写。这属于 §32.77 一允许的人工核定参数：审核决定不携带分值，分值仍由公式得出。

⑥**审核流程**：没有另外说明时，沿用同一分组或本批次最常用的一条（同 §32.114 ⑦）。批次里还没有可以沿用的流程时，由条文或使用者说明谁来审核，助手用现有角色写出步骤，卡片逐步列出。由工作人员登记的项目还须有复核步骤（§15）。

⑦**在项目页核对**：修改项目的卡片可以拿到项目页上看。改动作为未保存的内容放进项目，可以与已保存的版本比较、试填、继续修改；保存就是采用，放弃修改就是不采用。保存的内容与卡片一致，卡片才算完成；不一致时记为内容已变化。

⑧**发布公式**：「公式编写」增加这项操作，条件与页面上的「发布」相同：至少一个示例，并且全部通过。发布后不能撤销，因此每次都要批准。公式只供作者本人选用，所以声明为只影响使用者自己。

⑨**批量发布**：批次里有两个以上已保存、未发布的项目时，项目配置页显示数量和「批量发布」。窗口按分组列出这些项目，可以取消勾选；有未保存修改的默认不选。逐个发布，每个都经过单独发布时的检查；没有成功的留在窗口里并写明原因，不影响其余项目。

⑩**本阶段不做**：Word、PDF 和图片附件；章程库；由助手发布项目；调整已有的分组；在一次操作里修改多个项目。

⑪**来源**：允许助手发布公式、每次由人批准，是用户的直接要求（§32.112 ②）。其余为受托设计，可以另行调整。§30 的未决问题没有借此作出决定。

**32.116 助手自己收尾，不检查使用者写了什么，卡片默认折叠长内容**（2026-12-23，用户试用后裁决；修订 §32.113 ①第一行，补充 §32.112 与 §32.115）。

①**界面不出现内部过程**：步数、额度、重试这类信息不显示给使用者。一轮因为步数或费用用完、原地打转、模型的回复不能用而提前结束时，不再提供任何工具，把情况告诉助手，由它自己向使用者说明做到哪里、什么在等决定、还剩什么。助手仍然给不出可用的文字，才显示一句固定的话：「本轮尚未全部完成。请查看任务概览，或发送新消息继续。」或者「本轮暂无新的结果。请查看任务概览，或调整描述后重试。」助手写错内容、自行更正的步骤同样不显示。

②**不检查使用者写了什么**：不再识别使用者输入的文字和附件里的证件号码和密钥。换一种写法就能绕过，拦不住有意为之的人，还可能误拦正常内容。不得输入哪些内容写在服务协议里，由使用者遵守。助手能读到什么、能执行什么仍由系统决定，§32.113 ①其余各行不变。

③**上限由部署决定**：一轮的步数和费用不写死在代码里，由 `qualy.yml` 规定，默认 32 步和 300 积分（2027-01-01 起以积分计，见 §32.147）。

④**卡片默认折叠长内容**：新建项目的卡片上，「评分依据」默认显示一行，公式的参数默认只显示有几项（不超过两项时直接列出），分值表默认只显示每条的分值范围，都可以逐项展开。「需要核对」和「原文未写明」始终可见。修改项目的卡片只折叠「评分依据」，其余全部展开，因为改动本身就是需要核对的内容。

⑤**来源**：①②以及④中的「评分依据」和公式参数依据用户的直接要求，③中不写死步数也是。具体数值、分值表的折叠、两项以内不折叠和修改卡片的做法是受托设计，可以另行调整。

**32.117 公示写明数据截止时间，不冻结批次，不锁定规则，不改变阶段**（2026-12-23，用户裁决；取代 §17 中与下文不同的部分、§18 归档的公示前提、§32.11 的公示创建期、§32.12、§32.18、§32.22 中公示与阶段的部分、§32.27、§32.29 的撤回与取代、§32.31，以及 [ADR 0009](adr/0009-post-publication-semantics-freeze.md)；了结 §30 第 5 条；保存的内容、公开时间和可见范围由 §32.119 补充）。已经实施，见[批次历史与公示](architecture/publication.md)。

①**数据截止时间**：每次公示写明一个数据截止时间，可以是过去或现在（~~或以后~~，由 §32.119 ②取消）。公示的内容就是那一刻批次的状态，包括申报结论、名单、项目、分组和评分规则，以系统开始写入的时间为准。同一个截止时间，不论什么时候计算，结果都相同，因此晚几秒生成、当时有很多人在提交或者服务停机后补算，都不影响内容。一次操作要么全部计入，要么全部不计。截止之后的变化不计入这次公示，但要告诉管理员和有关的参评人本人。

②**批次照常进行**：公示不冻结批次，也不锁定评分规则和名单。公示期间和公示之后都可以新增项目、修改规则、追加阶段，重新开放填报、审核和申诉，再做下一次公示。公示也不改变阶段，没有专门的异议期，能不能申诉只看当前阶段。

③**有错由下一次公示更正**：不分第一次和最终，不撤回。同一批次同一时间只有一次进行中的公示，发布下一次时上一次随之结束；也可以提前结束，写明原因。已经发布的内容永远不改。归档以最后一次公示为准，没有公示时提醒，不阻拦。

④**核对之后才能发布**：数据截止和发布是两个时间。生成之后由管理员核对并确认，才能发布或排期，系统不自动发布没有人核对过的内容。

⑤**谁能看到什么**：默认只能看自己的结果。他人的结果由管理员在每次公示里配置，发布之后可以随时增加或减少。目前不提供查看他人的申报材料。

⑥**只拦算错，不拦安排**：有人算不出结果、人数与截止时的名单不符、明细与总分不符、复算不一致时，不能发布。还有申报没审完、当前阶段没有开放申诉、截止之后又有变化等情况只提醒。

⑦**规则变更不在公示里列出**：需要说明时由管理员写在公示说明里。以后在填报页展示每个项目的完整变更历史。

⑧**独立插件**：公示由单独的插件提供，只读取批次，不修改批次。综测核心负责记录每一次变化、还原任意时刻的状态，不认识公示。

⑨**来源**：①至③、⑤和⑦依据用户的直接要求。④⑥是由此推出的做法，⑧由用户委托判断，都可以另行调整。

**32.118 计分公式由语言插件提供，不再使用 TypeScript**（2026-12-23 用户裁决，2026-12-24 实施；取代 §16「custom 计分器」和 M9 中关于 QuickJS、TypeScript 与编辑器语言服务的部分，以及 §32.77 三）。规则见[认定与公式计分](assessment-formula-recognition.md)，理由见 [ADR 0015](adr/0015-formula-languages-as-plugins.md)。

①**直接替换**：不保留 TypeScript 公式，不让两种写法并存，也不转换旧公式。此前没有需要保留的真实数据，迁移历史借这一次折叠为一条起始迁移，之后恢复只增不改。

②**语言可以更换**：公式用什么语言写由插件提供，公式库、沙箱和两者之间的协议不点名任何语言。目前提供 MoonBit。以后增加语言只增加插件。

③**参数单独设置**：参数和选项在界面上设置，不再从源码里提取。「参数名」和「选项值」用在公式代码里，「显示名称」给填写和审核的人看。改参数名时，代码里用到的地方一并修改。

④**示例自动运行**：编写时在浏览器里编译并运行全部示例，不需要逐个点击。发布时服务端重新编译、重新运行，条件不变：至少一个示例，全部通过。

⑤**编辑器帮助用官方的语言服务**：运行在服务器一侧的沙箱里，与编译器出自同一个官方构建，一问一答，不保持长连接。

⑥**使用者写的名称暂不翻译**：批次名称与说明、阶段名称、项目名称、公式参数的显示名称都由使用者填写，界面切换语言时不变。以后作为一件事统一处理，不单独为公式做。

⑦**来源**：①②⑤⑥依据用户的直接要求；③④为受托设计，可以另行调整。

**32.119 公示是批次在某一时刻的完整副本，公开时间可以跟随阶段**（2026-12-24；①由用户裁决，②至⑦由用户委托判断；修订 §32.117 ①，补充其④⑤，取代 §17 的表结构、并列裁决与可见性默认值，修订 §32.91 ⑥）。实现见[批次历史与公示](architecture/publication.md)。

①**保存整个批次**：一次公示保存截止时间那一刻的完整批次，包括项目、分组和计分规则的版本，参评人名单，每条申报的版本、状态与认定，以及每一行得分和总分。生成之后不再重算，以后修正算分逻辑也不会改变它。批次的每一次变化都有记录，每次公示对应其中确定的一条，随时可以据此重新计算、逐人核对。

②**截止时间选现在，或者批次启用之后的任何时刻**，精确到秒。不提供以后的时刻：需要准确的是截止时间，不是谁在那一刻点按钮，事后再选那个时刻，得到的内容相同。

③**先核对，后公开**：生成的是草稿，只有管理员能看到。确认时系统根据批次的记录把全部结果重新计算一遍，有任何出入都不能确认。确认之后内容不能再改，由数据库保证。公开之前可以撤回确认；公开之后只能提前结束，并写明原因。草稿可以重新生成，也可以删除。

④**公开时间有两种定法**：跟随一个阶段，随阶段开始和结束，阶段改期时一起变；或者自行设定，不填公开时间就是确认后立即公开，不填结束时间就是一直公开到下一次公示。进入公示阶段时可以没有公示，只有草稿定好的时间已到却没有确认时，才提醒管理员。同一批次同时只展示一次公示，下一次公开时上一次随之结束。

⑤**他人的结果**：默认不公开。可以开放总分、各大类得分或者逐个勾选的项目，对整个批次或者同一单位的人开放。名次单独开关，可以限定在同一单位内排名（2026-12-26 起可以同时在多级单位内分别排名，并可选择名单的排列方式和是否显示编号，见[批次历史与公示](architecture/publication.md)）；总分相同时依次比较指定的大类，仍然相同则并列，不用其他办法分出先后。不公开名次时，列表不按得分排列。公示结束后关闭他人的结果，自己的结果一直能看。

⑥**权限**：公示需要能管理整个批次，并持有「管理公示」（`assessment.publication.manage`）。「查看他人结果」和「查看排名」两项权限删除，角色和阶段不再决定能不能看到他人的结果。

⑦**归档**：已归档的批次不能再做新的公示，已有的照常展示。归档时对「还没有做过公示」的提醒，随归档与打印一起做。

**32.120 等待参评人处理的申报有期限；待办与未读分开**（2026-12-25，用户裁决，已实施；修订 §32.69、§32.70、§32.72、§32.73 与 §32.89）。页面设计见[成绩、统计与导出](plans/results-and-statistics.md)。

①**处理期限**：审核人要求补充材料、管理员退回修改时，必须选择期限。批次管理员设置最短、最长和默认天数，截止时间不晚于审核阶段结束。距离审核阶段结束已不足最短期限时，不能再要求补充或退回。管理员可以关闭处理期限，关闭后没有截止时间，与原来相同。

②**期限内不看阶段**：参评人在期限内随时可以补充材料、修改后重新提交或放弃，不受当前阶段限制。§32.89 要求退回已通过的申报时「本人此刻能改能交」，设有期限的由期限保证阶段这一项，其余条件（在册、项目在用、项目对参评人开放）不变。填报已经截止的，放弃时提示不能重新申报。

③**逾期**：首次审核中要求补充的，以及退回修改的，逾期后由系统记为未通过，原因写明逾期未处理，参评人仍可以申诉一次。申诉和复查中要求补充的，逾期后维持原结论，不因为逾期撤销已通过的申报。

④**待办与未读分开**：待办在处理完、放弃或逾期后才消失，不因为查看而消失。未读只标记新的审核结果，打开该条申报后清除，不再按项目清除，也可以一次全部标为已读。未提交的草稿计入概览的待办，填报截止后不能再提交的不计入。要求补充材料和退回修改属于待办，不再标为未读。

⑤**概览**显示当前阶段、待办、最新动态和批次说明，不再按天列出全部动态。侧栏「概览」旁显示待办的数量，与页面上的条数一致。申报的操作记录在「我的申报」，审核记录在「审核工作」。

**32.121 审核台的评审依据，以及统计的范围与权限**（2026-12-25，用户裁决；⑤⑥已实施，①至④尚未施工；补充 §32.113 ④与 §32.114 ③）。页面设计见[成绩、统计与导出](plans/results-and-statistics.md)，尚未裁决的问题见[评审依据](plans/scoring-basis.md)。

①**评审依据**：一个项目可以绑定多份章程、多个业务字典，另有该项目专属的评分依据和审核要点。审核人在审核台查阅。一份章程可以有多处与该项目有关，点击即打开对应页。业务字典是表格，例如竞赛列表和各项竞赛的分值，只用于有完整名单的项目。

②**审核要点随审核的进行维护**：写明特殊情况的认定方法和部分活动的参与分，供审核人和 AI 参考。每条只写一段话，不填写适用于哪个活动。审核台按与当前申报的相关程度排列，默认列出前几条，其余点击后查看。参评人看不到审核要点。

③**第一版只供对照**：评审依据不接入计分，也不自动填写认定结果，认定结果由审核人填写。AI 可以给出认定结果的建议值，由审核人点击后填入；仍然不给出「建议通过」或「建议不通过」。

④**不按参评人填写的名称自动对应**：名称是文本字段，写法无法控制，一项活动还可能由多个字段共同确定，例如同一竞赛的省赛和国赛。审核要点、业务字典和其他申报只按相关程度排列，是否对应由审核人判断。审核台也不提示同名申报的认定，提示了错误的分值会直接影响成绩。审结之后是否前后一致，由管理员在申报记录的「数据核对」中检查；这条只限制审核台，「数据核对」可以按名称分组计算，有可以比对的内容就要计算并列出结果（2026-12-26，用户补充）。

⑤**统计只含管辖范围内的参评人**：成绩、项目和审核都是如此，审核人的通过率也只计算这些参评人的申报。可以选择一个或多个组织节点，汇总查看。

⑥**只有一项权限**：「查看统计」，按组织范围授予，不为审核统计另设权限，也不按成绩、项目和审核分开。

**32.122 不通过原因的标识，以及其他申报的读取范围**（2026-12-25，用户裁决，已实施；修订 §32.74 六）。页面设计见[成绩、统计与导出](plans/results-and-statistics.md)。

①**不通过原因和复核事由有固定标识**：现在它们只是批次设置中的一组文字，系统无法判断哪一条表示重复申报，修改文字后也无法准确统计。改为三种：预置的名称固定，只能启用或停用，「其他原因」始终启用；自定义的在使用前可以修改和删除，使用后只能停用；系统的由系统记录，审核人不能选择，例如「逾期未处理」。审核记录同时保存标识和当时的名称，停用不影响已有记录。系统只按标识识别原因，不比对文字；统计也按标识汇总。仍在批次设置中维护。

②**审核人可以读取同一参评人的其他申报**：范围由同一项目扩大到其他项目和往期批次，便于发现在不同学期、不同项目中重复申报的同一活动。只在该申报由本人审核期间有效，不含草稿、已撤回的申报、行政认定和当时的审核意见。

**32.123 未开始的阶段可以随意调整，公示记录首次查看时间**（2026-12-25，用户裁决，已实施；①修订 §32.41 的结构冻结，④补充 §32.120 ①）。页面设计见[成绩、统计与导出](plans/results-and-statistics.md)。

①**未开始的阶段可以随意调整**：已排期但尚未开始的阶段可以插入、调整顺序、删除和修改时间，已开始和已结束的阶段不变。插入时之后的阶段顺延；调整顺序时各阶段的时长不变，开始时间依次重排；删除时之后的阶段可以提前，也可以保持原时间。确认前列出各阶段调整前后的开始时间和时长，并在同一事务中生效。§32.41 的其余规则不变：阶段仍然只保存开始时间，已排期的阶段仍然连续。

②**公示记录首次查看时间**：每人对每次公示只记录一次，在页面显示本人结果时由服务端写入，写入后不能修改，也不补记功能上线之前的查看。不记录之后的每次打开。发生争议时，可以据此说明参评人已经查看过公示，以及公示期内是否提出申诉。参评人在公示页看到自己的首次查看时间；管理员在公示管理中看到每个人的首次查看时间，可以筛选和导出未查看的人员。尚未查看的参评人，概览的待办中列出该公示，查看后消失。

③**审核记录可以集中查看**：具有「查看全部申报」权限的人，在申报记录中查看管辖范围内全部审核人的审核记录，不另设权限。审核工作中仍然只有本人的审核记录。

④**处理期限逐日可选**：最短期限与最长期限之间的每一天都可以选择，不再只提供其中几个。

**32.124 组织新增的权限可以接受或不接受，失去的权限标为已读**（2026-12-25，用户裁决，2026-12-26 实现；补充 §32.45，修订 §32.48、§32.94 和 §32.97 ③）。页面设计见[成绩、统计与导出](plans/results-and-statistics.md)。

①**权限以组织授权为准**：批次的人员权限页用于临时授权、检查权限和处理组织变更。页面标明每个人与组织授权不同的权限：待接受、不接受、本批次停用和临时授权。临时授权即 §32.45 中限定在本批次的授权。

②**新增的权限可以不接受**：组织新增的授权和角色增加的权限仍然在接受后才生效，也可以选择不接受，不接受后不再提醒。随时可以恢复待处理，或改为接受。

③**撤销、到期和减少的权限立即生效，只需标为已读**：它们逐项列出，写明因此缺少审核人的单位，没有接受与不接受之分，也不随其他变更的接受一并清除。需要此人继续审核的，由管理员另行临时授权，页面提供预填人员、角色和单位的按钮，按正常的授权流程办理，与该变更没有任何关联。组织再次授予同一权限时，仍需重新接受。

④**每次处理都留存记录**：接受、不接受和恢复待处理都保存操作人、时间和原因，与临时授权、停用、撤销一起列入授权记录。已读保存操作人和时间。

⑤**移交审核工作**：为接替的人临时授权，同时停用原审核人的审核申报权限。

⑥**不提供沿用往期批次的授权**：需要时导出临时授权，再导入新批次。

实现：

- 批次接受的每项权限记录接受时间（`batch_access_source_permissions.created_at`）。角色减少一项权限或停用时，rbac 写入一条 `role_permission_withdrawals`。判断一项权限是否仍然有效只有一条规则：角色现在包含它，并且接受之后没有收回过（`stillAsAccepted`，`access/db.ts`）。审核人、可见范围和人员权限页共用这条规则，因此组织再次授予时不会自动生效。
- 不接受的变更保存在 `batch_access_refusals`，与接受、停用、临时授权一样写入 `batch_state_changes`。授权记录由这些变化和组织侧的授权记录合成，不另设表。
- 接口集中在 `/assessment/batches/{batchId}/access/*`：列表、变更的处理、临时授权、停用、审核分工、记录和导出。处理变更、停用、撤销和调整有效期可以指定对象，也可以按筛选条件执行，对象在锁内重新确定。
- 「暂无审核人」的待办和项目配置中的提示进入审核分工；组织变更的待办和侧栏圆点按待处理的变更计数，失去的权限在标为已读之前也计入。侧栏不再使用灰色圆点。

**32.125 审核记录中的得分只向作出最终结论的审核人显示**（2026-12-26，用户裁决，已实施）。得分由最终的认定结果计算，会透露之后的环节认定了什么。审核人回看自己的审核记录时，只有该轮的最终结论由本人作出、并且现行认定仍出自该轮，才显示得分；其他环节的审核人只看到该轮的结果：审核中、已通过、未通过或已撤回。之后被申诉、复查或重新认定改变的，不再显示得分。判断在服务端完成，不应知道的得分不进入返回。

**32.126 审核工作台的呈现**（2026-12-26，用户裁决，已实施；其他申报一项补充 §32.122）。

- 补充材料与申报字段同列，每一项是一个字段，文件归在它对应的字段下。申诉理由、复查原因和提请复核的说明放在右侧「审核过程」的顶部；窗口较窄或在手机上，申报内容上方留一行提示，点击后前往查看。
- 审核过程按时间倒序：较近的轮次和环节在上。
- 认定字段的名称在悬停或聚焦输入框时显示在一侧，不占用行高。尚未填写的认定字段直接标红，计分处说明「认定字段填写不完整」。
- 其他申报可以按批次筛选；打开一条其他申报时，每个文件都标明它对应的字段，包括补充材料。排列方式「按相近程度」比较的是文字重合程度，不使用向量模型，也不据此判断是否重复。
- 申诉轮的结论不可再申诉（§32.87），决定前提示「本轮为终审，提交后将作为最终决定」。
- 认定值变化后的得分改由页面自己计算，不再停顿后询问服务端；页面无法计算时仍调用 §32.80 的试算接口。写入的始终是服务端的结果，见[公式运行时](architecture/formula-runtime.md)。

**32.127 批次内各页的呈现约定**（2026-12-27，用户裁决，已实施）。

- **无权限状态一致**：批次内的页面对所有已登录用户可以打开，是否有权查看由批次决定。无权限时统一在批次框架内说明原因，并提供返回概览的入口；导航仍只显示有权使用的页面。每个读写接口照常检查权限。
- **公示中的变动**：得分明细上方只写明有无变动。具体变动标在对应的分组和申报下方，分为新增、得分调整和不再计入；不再计入的申报划去名称和原得分。数据截止后的变动另行标明，不计入本次公示。
- **姓名不直接触发筛选**：点击参评人、审核人或操作人的姓名，先显示身份、编号和单位，再由使用者选择前往参评详情、全部申报、审核记录、人员权限或用户详情。只列出使用者有权打开的入口。统计中的单位同理：选择「只统计该单位」后回到页面顶部，统计范围固定显示在页面上方，随时可以恢复全部。
- **表格列宽**：列宽可以拖动调整，双击列边适应内容，按设备保存，可以恢复默认。放不下的列在表格内横向滚动，首列和末列固定。已筛选和已排序的列在表头标明。
- **「申报动态」**：我的申报中原「操作记录」改称申报动态，因为其中包含审核意见。行政认定和公示管理的操作记录不变。
- **选择全部**：在可以批量处理的列表中勾选整页后，可以进一步选择全部符合条件的记录，一次最多 5,000 条。选择后逐条确定哪些可以处理，按钮上写明数量；数量较多时显示处理进度，未能处理的逐条说明原因。
- **提醒不占整行**：需要处理的事项在标签栏右侧以提示按钮显示，点击查看详情和处理入口，不在列表上方另占一行。

**32.128 批次的框架、概览与时间安排**（2026-12-27，用户裁决，已实施；取代 §32.50 中概览与业务页的呈现）。

- **框架**：不再有顶部的批次栏。批次名称、阶段进度和剩余时间位于侧栏顶部，点击名称切换批次，点击进度查看时间安排。侧栏和顶栏在同一底面上，页面是铺在上面的一张纸，当前页面的入口与纸面相连；页面自己的目录以同样方式再叠一层。平板和收起后的侧栏保留文字，图标在上。手机上批次标题成为页头，各页面在底栏，当前页与页面相连。连接正常时只显示一个小标记，中断时才用文字说明。
- **电脑上离开批次**（2026-12-30 补充，用户确认）：侧栏最上方、批次名称之上是「← 测评批次」，侧栏收起时箭头在上、文字在下。它是去往测评批次首页的链接，不是浏览器的后退（§32.74 第四项的理由仍然成立），所以写的是目的地的名称。批次的数据没有取到时它已经可用。章程、业务字典和公式的侧栏使用同一个部件（`RailBack`）。
- **手机上离开批次**（2026-12-28 补充，用户确认）：页头最左边是返回，回到全部测评；头像不再出现在批次内，测评批次首页和「我的」里都有。点击批次名称打开的面板除了切换批次，还列出本人可用的其他应用。批次内再打开的一项（认定项目、申报记录中的项目、参评人自己的项目）不显示批次页头，改为返回和该项的名称；从参评名单或统计进入申报记录时，返回直接回到原来的页面。项目配置的编辑页等待重新设计，暂不改动。
- **概览**：页首是当前阶段的名称、起止、说明和本阶段可以做的操作；右侧是剩余时间和时间安排，可按阶段或按操作查看，记住上次的选择。空间不足时，时间安排和批次说明改为按钮，手机上从底部打开。概览上前往申报的按钮叫「前往申报」，「新建申报」只出现在我的申报。
- **按操作查看时间**：阶段配置很灵活，同一项操作可以在几个阶段开放，也可以只对部分项目或部分参评人开放。按操作查看时，每项操作说明现在能不能做、到什么时候、下次何时开放，以及限于哪些项目。各页标题旁也写明本页操作的截止时间，点击进入时间安排。
- **提醒的程度**：剩余 24 小时以内改用提醒色，最后 10 分钟精确到秒。打开批次期间进入新阶段时提示一次。
- **我的成绩**：总分和各分组的得分固定在上方，下面的明细单独滚动，默认全部展开，可以全部收起。得分变动在宽屏上位于右侧，自己滚动。

**32.129 「AI 辅助」页面**（2026-12-27，用户审阅设计稿后确认，已实施；修订 §32.111 ④⑥）。

- 能力逐项开通，不再提供「全部开通」。首次启用时可以同时勾选几项能力。
- 变更记录不再有「详情」：涉及的能力全部列出，修改前后的内容写在行内，当时确认的条款可以打开查看。
- 页面显示近 30 天的使用人数、使用次数、已执行的操作，以及可以使用每项能力的人数和角色。只显示数量，不显示由谁使用，也不显示内容。
- 额度只显示已使用的比例和预计恢复的日期，不显示金额。
- 尚未启用时也可以阅读服务协议。

**32.130 AI 审核建议与评审依据的裁决**（2026-12-28，用户裁决，施工中；补充 §32.113 与 §32.121，修订 §32.105 ③⑥）。做法与实测见[AI 审核建议与评审依据](plans/ai-review-suggestions.md)。

①**审核要点分为批次和项目两份**：批次审核要点适用于批次中的全部项目，项目审核要点只适用于该项目，分别维护。

②**章程由持有权限的人管理**：专业、年级或部门可能各自组织测评，因此「管理章程」是可以分配给角色的权限，不固定由机构统一维护。章程可以像公式一样共享给其他单位；来自共享的章程带有共享标记，可以引用，不能修改。

③**AI 相关数据保存三年**：AI 审核建议产生的数据，包括抄录的内容、发送和返回的原文、比较结果、显示过的提示、采用情况以及同意与撤回的记录，全部保存三年，以便日后说明当时的情况。参评人撤回同意或机构停用后，立即停止新的核对并隐藏已有提示，记录仍保存至期满，只用于追溯，不再用于判断。

④**信息给全**：参评人的姓名、编号、完整的单位层级和申报内容都提供给模型。姓名可能写成拼音或外文，荣誉可能授予班级、班组等集体，只有模型能够判断。程序的比较作为第二道核对。

⑤**章程条款对参评人可见**：绑定到项目的条款可以查看，申诉时可以引用。审核要点仍不可见（§32.121 ②）。

⑥**通用**：系统适用于各类机构，不针对某一所学校设计。提示词和代码中不写某一行业的说法，参评人、审核人等称呼从术语库填入，机构之间的差别只通过配置表达。追求各类情况下较好的平均表现，不追求在某一类材料上做到完全准确。

⑦**业务字典与章程库一同建设**：可以绑定项目，供审核人和 AI 查询，例如竞赛目录和认可的活动。AI 指出的对应只作提示，由审核人确认，不参与计分（§32.121 ③④不变）。管理权限和可见范围与章程相同：「管理章程」同时包括业务字典，绑定到项目的字典对参评人可见。

⑧**申诉和提请复核也由 AI 核对**：只列出支持和不支持的材料依据，不判断申诉是否成立。参评人同意前会看到说明，其中写明审核意见和申诉理由也会提供给模型。

⑨**任何文件都完整录入**：系统不判断文件属于哪一种，不拒收，也不提示疑似误传；代码和提示词不列举文件的种类。原文按段保存，可以检索和引用。没有分点的长段落可以由 AI 整理成要点，但只作建议，由管理员决定是否整理并逐条确认；要点注明出处，不取代原文；没有定论或前后不一致的不代为决定。参评人只能看到绑定到项目的内容，整份原文默认只有管理章程的人能看。

**32.131 本人一次选择是否使用 AI 辅助审核，以往的申报参与核对**（2026-12-29，用户裁决；修订 §32.105 ②⑤、§32.113 ①与 §32.130 ⑧）。

①**本人选择一次，适用于全部批次**（询问的范围已由 §32.135 ①修订：每个人都回答）：选择归本人，不归批次。参评人登录后进入系统时询问，放在登录之后、打开所要的页面之前，不论从哪种方式登录。只询问与本人有关的内容：机构已开通，本人参加的批次已启用。只有「同意」和「不同意」两个选项，外观相同，选哪一项都进入系统，不影响申报、审核、计分和申诉。

②**何时再次询问**（增加内容后不同意的处理见 §32.133）：用途、发送的内容、接收方或保存期限增加或改变时，再次询问已经回答过的人，并标出新增的内容；内容减少时不再询问。本人可以随时在「我的」的「协议与授权」中更改。不同意或关闭后，全部批次的提示立即隐藏；再次同意只对此后提交的申报生效（已由 §32.134 ②修订）。说明更新后尚未重新选择的，不再发送新的内容，此前在有效同意下得到的提示继续显示。

③**使用过程中发生变化**（已由 §32.135 ②③修订：只有原来同意的内容失效时弹窗，其余等下一次进入时询问）：在已打开的页面上弹窗询问，回答后才能继续，不跳转、不刷新，正在填写的内容和光标位置保留。正在输入、按键或提交时不弹出。

④**检查重复申报由批次决定**：批次设置中单独开启，默认关闭。开启后，核对一条申报时与本人在本批次的其他申报比对；管理批次的人可以再选择其他批次一并比对。没有选择的批次不参与比对，用途不同的批次可以使用相同的材料，互不影响。文件相同或编号一致的优先比对，其余由检索选出最相近的少数几项，由 AI 判断是同一事项、同一事项的另一阶段或级别，还是同一系列的另一次。提示说明在哪个批次、哪个项目申报过，结果如何，不判断是否违规；能否重复计分由审核要点规定，由审核人决定。

⑤**审核人只看到有权查看的部分**：其他批次的申报按「其他申报」的现行规则显示。

⑥**必须同意的协议与可选功能分开询问**：用户协议等必须同意才能使用的协议另行询问，不与可选功能合并。协议正文确定之前不提供。

**32.132 章程、业务字典和审核台的使用方式**（2026-12-29，用户审阅三轮设计稿后裁决，按[施工顺序](plans/ai-review-suggestions.md#使用方式重新设计)实施；修订 §32.130 ⑨与 §32.121）。

①**文号不同就是不同的章程**：每年发布的新章程作为新的章程导入，旧章程可以标记废止，往年批次继续使用旧章程。同一章程的版本只用于勘误和修订，发布时命名。保存、另存为副本和发布是三个操作。

②**项目引用固定的版本**：章程和业务字典都绑定到具体版本，发布新版不影响任何项目。管理批次的人对比新旧条款后，自行决定更新或保留；管理章程的人只能查看引用情况，不接触批次。每条条款有不变的编号，修改内容后仍能与旧版逐条对应。

③**发布的是正文**：没有条款结构的文件可以由 AI 整理，结果经确认后作为正文，每条注明来自原文的哪一部分；原文件保留，供对照，不被引用。

④**公开范围由项目决定**：默认只公开引用的条款，可以选择公开全文。源文件只有管理章程的人可以下载。

⑤**业务字典的主键**：可以选择任意一列或多列。导入的行与已有的行主键相同时，空白的单元格直接补充，内容不一致的单元格标出，由使用者选择使用导入的内容或保留原有内容，不在导入时询问；全部处理后才能发布。同一份文件中主键相同的行列为重复项。选项按标签输入；一列中不同的值不超过 20 个且平均出现 3 次以上时，自动识别为选项；不同的值超过 200 个的列不能改为选项。

⑥**审核台**：右侧默认显示评审依据。申报人、申诉理由和复核理由作为字段显示在左侧。章程、业务字典和其他申报在中间打开。审核要点始终显示。不属于任何字段的 AI 提示集中显示在计分上方。其他申报默认按相近程度排列。

**32.133 协议增加内容时，已同意的部分继续有效**（2026-12-29；修订 §32.111 ③与 §32.131 ②）。

①**只有新增的部分等待确认**：新增的资料或接收方只用于一项可以没有的功能时，这项功能在确认之前不启用，也不发送相应的资料，已经确认的部分照常使用。没有新增内容就无法进行的，仍然暂停整项能力。机构管理员确认和本人同意都按这一条处理。

②**先由机构确认，再询问本人**：机构尚未确认的内容不向本人询问，也不在协议中出现。机构确认后，再次询问已经回答过的人，并标出新增的内容。

③**本人不同意新增的内容**：此前同意的内容继续有效，新增的功能不启用。本人可以随时在「我的」的「协议与授权」中改为全部同意，或者关闭。

④**服务协议或系统运营方变更时**，全部能力等待机构重新确认。服务的其他条件变化时只暂停助手，在后台处理的能力照常进行。

**32.134 AI 审核建议可以随时启用，核对时显示进度**（2026-12-29，用户裁决；取代 §32.105 ④⑧，修订 §32.105 ②与 §32.131 ②）。

①**批次随时可以启用或停用**，不看填报是否开始。同意归本人，不归批次：中途启用时，已经同意的人直接适用，因此不再需要在填报开始前锁定。

②**三者具备即核对，不分先后**：机构已开通、批次已启用、本人已同意，缺一不可，先后没有关系。启用批次或本人同意时，已经提交、尚未审核的申报一并核对；已经作出审核决定的不再核对。停用或收回同意仍然立即隐藏已有的提示，再次启用或同意时重新核对，不恢复旧提示。

③**显示进度**：审核人打开申报时，正在核对的显示进行到哪一步和完成了多少，得到的提示立即显示，不需要刷新页面。核对期间可以正常审核。

**32.135 AI 审核协议由每个人在进入系统时回答一次，更新有生效日期**（2026-12-29，用户裁决；取代 §32.131 ③，修订 §32.131 ①）。

①**范围**：作为用户协议的补充协议。机构开通 AI 审核建议后，本机构的每一位用户都要回答一次，不与批次、角色和权限挂钩：任何人都可能申报或加入批次。「同意」和「不同意」外观相同，选哪一项都进入系统，不影响使用。

②**时机**：在进入系统时询问，即登录后或重新打开系统时，在所要的页面之前。使用过程中不打断，只有原来同意的内容已经失效时才在页面上弹窗，回答后继续，正在填写的内容保留。

③**协议更新有生效日期**：生效之前按原协议处理，生效之后原协议失效。紧急更换服务商的，更新后立即生效，正在使用的人在当前页面上回答后才能继续。不紧急的，预先定好日期，在每个人下一次进入时询问；到生效时仍未回答的，按立即生效处理。机构管理员同样可以提前确认，到日期自动切换，当天不需要再做任何操作。只增加可以没有的功能时，原有部分不失效（§32.133），下一次进入时询问。

④**只写必要的内容**：标题始终是协议的名称，首次同意和更新时相同，不同的只有生效日期。首次说明用途，更新时只写「我们更新了……的使用协议，将于……生效」，新增的内容在正文中标出，不解释其他情况。机构管理员看到的服务协议按同样的写法。

⑤**必须同意的用户协议**（正文确定之前不提供）：在同一处先行询问，同样写明生效日期。生效后进入系统必须同意，已经打开的页面在保存或提交时也须先同意。

**32.136 公式的确认卡片列出全部示例，标出试算未通过后改动的**（2026-12-30，用户裁决，已实施）。助手新建和发布公式时，卡片列出全部示例及其预期分值，放不下的写明数量；修改公式时列出全部有变化的示例。试算没有通过之后，预期分值被改动的示例和被删去的示例排在最前，写明原来的分值，并提示对照规定核对。这些由系统根据会话记录得出，不依赖助手的说明：试算只能发现公式与示例不符，不能判断是哪一个错了，这要由熟悉规定的人决定。

**32.137 总分相同时可以比较任意一级的分组**（2026-12-30，用户裁决，已实施；修订 §32.119 ⑤）。原来只能比较总表之下的大类，而考核办法可以把大类中的一部分排在前面，例如先比较「学生工作」，再比较包含它的「文体表现」，按大类设置会显示为并列。现在大类和其中任意一级的子分组都可以选择，子分组写明所在的上级分组。已有公示的设置不变；各分组的得分本来就保存在副本中，不需要重新生成。

**32.138 测评批次首页**（2026-12-30，用户审阅设计稿后裁决，已实施；取代 §32.93 ⑩ 中批次列表首卡的做法）。首页只用来看清有哪些批次并进入其中一个，待办的内容由概览说明。

- **内容**：每个批次显示名称、当前阶段、剩余时间、待办事项和未读动态的数量，按钮一律为「进入批次」，不写是什么待办。
- **总览**：最需要处理的一个批次单独放大，底部是它的阶段；其余批次按进行中、草稿、已结束分组列出，不再重复放大的一个。有待办的在前，其次有未读的，再按截止时间，没有截止时间的在后，尚未开始的排在进行中之后。没有进行中的批次时放大最近结束的一个，并写明暂无进行中的批次。
- **其余批次的位置**：不超过 3 个并且窗口足够宽时放在右下角的卡片里，否则在右侧单独成栏；平板和手机上排在下方。数量很多时，各组名称固定在上下边缘，点击可以到达；已结束的超过 6 个时按年份分开，向下滚动继续加载。
- **阶段很多时**合并两端的阶段，点击打开完整的时间安排。
- **搜索**按名称查找全部批次，可以输入几个词，不分先后。
- **列表**：以表格列出同样的内容，另有参评人数，可以按列排序、按状态筛选、分页。批次达到 5 个时提供切换，选择保存在浏览器中，下次沿用。手机上只有总览。
- **进入时的动画**（用户要求）：从首页进入批次，圆环移到概览中自己的位置，返回时移回；从其他页面来到这两页时，圆环从满格走到剩余的时间，各部分依次出现。动画期间可以正常操作，刷新页面时不播放，系统设置了减少动态效果时也不播放。
- **数量的口径**：待办事项与概览列出的条数一致，未读动态与「我的申报」中未读的审核结果一致，已结束的批次没有待办、仍计算未读。由服务端一次算出（`GET /assessment/rounds`、`/rounds/front`、`/rounds/ended`），原来的 `GET /assessment/standing` 取消。

**32.139 项目配置**（2026-12-31，用户审阅多轮设计稿后裁决，已实施；取代 §32.114 ①②⑥、⑦中自动沿用审核流程的部分和 §32.83 中项目编辑页的版式，修订 §32.132 ②④）。

①**查看与配置分开**：左侧是整份考核办法，分组可以逐级展开，项目列在所属的分组之下；右侧显示全部项目、一个分组或一个项目，只供查看。修改在项目自己的配置页中进行，新项目与已有项目使用同样的页面，不做成逐步的向导。点击列表中的一行先列出可以进行的操作，不直接离开列表；从项目和分组可以进入对应的申报记录和统计。

②**配置分为六页**：基本信息、计分方式、字段、审核流程、评审依据和版本记录，次序不限。每页写明当前的配置；没有填完或有误的，在侧栏和所在的位置标出，补齐之后才能保存。选项可以全部取消（例如先取消唯一的录入方式再选择另一种），取消之后写明缺少什么，不阻止操作。

③**公式参数、认定字段和申报字段分别设置**：三者各占一处，依次说明由谁提供。每个参数选择填写固定值或由审核人认定；认定字段可以从申报字段预填，关联时自动添加对应的申报字段。没有关联的认定字段由审核人填写。系统不根据公式推算分值表。

④**审核流程**：审核环节和复核环节各是一份清单，可以在任意两个环节之间插入、调整次序和移除，也可以沿用其他项目的流程。新项目从空白开始，不再自动带入（§32.114 ⑦）。每个环节写明由哪一级单位的什么角色处理，暂无审核人的单位可以逐一列出并前往任命。**只由工作人员行政认定的项目可以不设审核环节**（用户裁决）：认定后直接生效，没有申报需要审核；复核环节仍然必须设置，参评人才能提出申诉。参评人可以申报的项目至少有一个审核环节。

⑤**章程条款、业务字典和审核要点是项目的一部分**（用户裁决）：与项目的其他配置一起保存，不再各自立即生效，新项目不必先保存。每一版都记录当时引用的条款、字典和要点，可以恢复；恢复时允许使用旧版本引用过、现在已不在有效版本中的条款。审核台上修改项目的审核要点，同样成为项目的一个版本。保存时已经不能引用的条款和字典在所在的一行标出，其余修改保留。

⑥**公开范围按项目设置**：每个项目对引用的每份章程分别选择「仅公开引用的条款」或「公开章程原文」，默认为前者，两个选项都写明会公开什么。章程的共享范围中不再有公开原文的开关。

⑦**有新版本时一直提示**：引用的公式、章程或字典有新版本时，在列表和项目中写明是哪一项。章程和字典在窗口中对比名称、发布时间和内容的变化后决定是否更新；选择暂不更新，提示仍然保留，直到更新为止。

⑧**保存**：修改影响已有申报时，服务端先算出影响，在一个窗口中一次询问：修改理由、不再符合填写要求的申报是否退回、正在进行的审核继续原流程还是改用新流程、分值有多少条变化。默认不改变已有的申报。选择的结果随这一版保存，在版本记录中可以查看。没有影响的修改直接保存。

⑨**版本记录**：每一版列出修改的内容、理由、操作人和对已有申报的处理。未保存的修改列在最上面，可以全部放弃；旧版本可以恢复，恢复的内容保存之后才成为新版本。批次另有变更记录，列出谁在何时改了哪个项目或分组。

⑩**预览**：以一名参评人的身份试填并计算得分，查看他的申报由谁审核和复核，以及他能看到的评审依据。使用的是尚未保存的内容，不写入任何数据；页面打开期间，已经填写的内容不因关闭预览或切换页面而丢失。查看项目时默认不打开（用户裁决）；配置审核流程，或者项目按固定分值计分时配置字段，在放得下的窗口中自动打开。

⑪**其他操作**：复制时连同条款、字典和要点一起复制，不复制申报和版本；停用必须填写原因，并写明已通过的申报不再计入成绩；没有发布过的项目才能删除。多个未发布的项目可以一起发布。拖动可以调整次序或移到其他分组，已发布的项目换分组须填写原因。

⑫**手机**：项目配置的首页列出各页和当前的配置，进入其中一页填写；字段一次显示一栏，编辑和选择从下方打开。

**32.140 AI 助手的界面、边写边显示和逐个决定**（2026-12-31，用户审阅多轮设计稿后裁决，已实施；修订 §32.112 ⑥、§32.115 ②⑦，补充 §32.116）。架构见 [AI 网关与助手](architecture/assistant.md)。

①**不占用日常操作的位置**（用户裁决）：入口固定在顶栏最右侧，电脑和手机相同，图标是一颗紫色实心星。不放进手机底栏，不浮在页面内容上，不自动打开。正在处理、有几项待确认和已完成直接显示在入口上；手机上收起期间有了结果，顶部提示一次。没有使用权限的人看不到入口。

②**两种形态都保留**（用户裁决）：「并排」时页面让出位置，「悬浮」时盖在页面一角，可以沿底边拖动。使用者随时切换，系统记住选择；窗口较窄时只有悬浮。手机上从下方升起，下拉一次或点击空白处收起，不停在中间。

③**首屏是问候和当前页面的建议**（用户裁决）：不用大字标明页面名称。每个页面的建议由声明能力的插件登记；打开的是哪一项写在输入框上方，可以移除。

④**页面不为助手写代码**（用户裁决的方向）：所在页面和打开的对象由平台从地址读取；名称和版本由拥有该对象的插件登记一次，在服务端查询并核对使用者的权限；未保存的修改取自离开提醒已有的登记。

⑤**先选条款再提问**：使用者可以从章程库选择条款，随消息一起发送。使用者选择的条款不需要另外开通能力，能够管理批次的人都可以选择。据此起草的项目，评审依据就是这些条款，默认仅公开引用的条款。

⑥**起草项目并入对话，逐个决定**（用户裁决）：项目配置页的「AI 起草」打开一次新的对话，不另做窗口。一张卡片列出全部草案，每个都可以单独加入、不加入，或在页面上核对：左侧是它将来的项目页，旁边是依据的原文，标出草案采用的分值和没有找到出处的分值。修改后再保存的，作为使用者自己新建的项目。处理完一个自动打开下一个。加入的项目仍为未发布。使用者在核对时提出修改要求，新的草案直接显示在同一页上。

⑦**边写边显示**（用户裁决）：正在写的文字、正在查阅的内容、正在起草的项目名称随时显示，不等整条回复写完。画面停在提问处，不追着滚动，下方有新内容时用箭头提示。传输使用 WebSocket，不使用 SSE；连不上时定时读取，内容相同。

⑧**停止后保留已写的内容**（用户裁决）：使用者停止回答，或者回答中途失败时，已经写出的文字留在原处并注明，助手之后也能读到。没有得到回答就失败的，可以重试。

⑨**来源**：注明「用户裁决」的各项依据用户的直接要求，⑤依据用户提出的方式。各项的具体做法、⑥中自动打开下一个和保留使用者修改过的草案，是受托设计，可以另行调整。

**32.141 助手可以读取什么、使用说明和个人空间**（2027-01-01，用户试用后裁决；修订 §32.112 ⑨、§32.113 ①，补充 §32.140）。①至⑥已实施。架构见 [AI 网关与助手](architecture/assistant.md)和[使用说明](architecture/help.md)。

①**使用者能看到的，助手就可以读取**（用户裁决）：「用户能看到的信息就没必要不发给 AI」。不再要求先汇总，也不因为单位人数少而省略。读取仍按使用者本人的权限在服务端判断，助手不增加任何人可以看到的内容。

②**三项例外**：对 AI 处理选择「不同意」的参评人（§32.131），其申报内容和附件不发给助手，姓名、单位、是否参评和分数不受影响（用户裁决）；密码、验证码和密钥在任何情况下都不读取、不询问；使用者可以查询自己的登录记录，其中不含 IP 地址。

③**不交给助手的事**：审核结论、修改分数、发布公示和设置密码。助手可以说明怎样办理，由使用者在页面上完成。

④**解答怎样使用产品**（用户裁决）：使用者可以询问一个页面、设置或指标的含义，或者一件事怎样办。助手按使用说明给出有顺序的步骤，并附上各步所在页面的链接。说明由拥有页面的插件维护，每个页面都要有，其他插件放在页面上的组件也各有说明；没有写到的，助手回答不知道。介绍一个页面时，只说它有什么用、在这里能了解和办成什么，不讲界面怎样排列、能否排序和筛选，也不展开步骤，使用者追问时再说明（用户裁决）。说明按使用者的权限给出（用户裁决）：没有权限的操作不介绍，也不出现在建议里；使用者直接问到时，只说明没有相应的权限，需要时可以联系管理员，不提权限名称、操作步骤和所在页面。

⑤**界面的修订**（用户裁决）：打开页面的按钮改为文字中的链接；对话历史从标题展开，可以搜索，每段对话只有一行名称；首屏只给出与当前页面有关的建议；悬浮的窗口离开边缘，四角都是圆角，可以移动，松开后停靠在左下角或右下角。打开和关闭时不与页面内容重叠。查询有哪些章程时只列名称和状态，不读取内容，已废止和未发布的也在其中。

⑥**对话中的文件计入个人空间**（用户裁决）：使用者随时可以查看用量和文件并删除，删除后立即释放空间、本人不再看到；后台按机构的存储保留三年。每月的上传量另设上限。申报材料和章程等业务文件不计入个人空间。删除对话时，其中的文件一并删除。做法见[额度与个人空间](architecture/allowances.md)。

**32.142 百炼和 TokenHub 直接用于生产，个人信息也可以发送**（2027-01-01，用户裁决：「直接用就得了」；取代 §32.113 ⑥）。

①**不再另设开放条件**：百炼和 TokenHub 的模型批准用于生产，涉及个人信息的能力与其他能力一样，由机构开通后即可使用。不再以影响评估、委托处理约定和推理地域的核实作为代码中的前提。

②**保留的规则**：机构仍逐项开通并确认条款；参评人对 AI 核对申报的选择仍然有效（§32.131），不同意的不发送其申报内容；密码、验证码和密钥不读取；服务协议写明由谁处理、存储在哪里和是否用于训练，内容取自服务商公布的条款。OpenAI 仍只用于开发环境，不发送个人信息和机构内容。

③**服务商的义务由运营方承担**：两家的条款都要求输入内容中的个人信息已取得本人同意（百炼服务协议 6.2.2、TokenHub 服务条款 2.7），这由运营方和机构落实，系统不检查。

④**额度以后由租户管理分配**（用户说明）：AI 功能完成后建设租户管理，由管理员重置或分配各机构的额度。在此之前沿用 `qualy.yml` 中的统一额度。以后还可能按套餐向机构出售存储和 AI 额度，因此现在就把“用了多少”和“允许多少”分开，不预先建立套餐和订单。

**32.143 助手搭建批次和导入章程**（2027-01-01，用户同意的助手规划第四步；补充 §32.112、§32.141）。已实施。

①**新建的批次是草稿**：名称、材料日期、参评单位和人员类别由使用者说明，文件没有写明的先询问。批准卡片后才建立，参评人不可见。

②**阶段只安排名称、顺序和开放的操作，不设时间**：第一次给阶段设置时间，批次就开始运行，因此时间由人在阶段安排页设置。批次开始以后，助手不改阶段。

③**发布项目和开始批次不交给助手**，由人在各自的页面上完成。开始前检查由系统按实际数据得出：参评人、已发布的项目、阶段能否从申报走到审核、时间和审核人是否齐全；它不说明项目是否符合章程。

④**章程从对话导入后仍由人校对和发布**：只有管理章程的人可以导入，发布前不生效，查找条款时也找不到。章程保留自己的一份文件，使用者在个人空间删除原文件不影响章程。

⑤**界面上不提示记录保存多久**（用户裁决）：对话、设置和删除确认中都不出现保存期限和后台保存的说明，只在首次使用时概括说明一次，具体期限写在协议中。理由是反复提醒会让使用者有顾虑。

**32.144 助手查询组织与人员**（2027-01-01，用户同意的助手规划第五步；补充 §32.141）。已实施。

①**供管理人员使用**：具有“查看用户”权限的人可以查询单位、人员、角色和任职情况，以及某人为什么能或不能办理某件事。查到的范围与各页面相同，没有权限的不介绍，看不到的人按查不到回答，并说明只是在本人可以查看的范围内没有找到。

②**解释权限以系统的判断为准**：能否打开页面、权限来自哪个角色和单位，都由授权服务给出，助手不推断。只有具有“查看授权来源”权限的人可以询问他人的权限，涉及的页面必须是询问者自己也能打开的。

③**只查询，不改动**：新建和停用用户、任命和撤销角色仍在各自的页面上办理。不提供他人的邮箱、登录记录和 IP 地址。

④**当前页面上的人员**：在用户页面提问时，助手知道打开的是哪一位的页面，只得到标识，姓名和其他内容由工具按询问者的权限给出。

**32.145 参评人可以使用助手查询本人的申报**（2027-01-01，用户裁决：「我觉得可以使用」；补充 §32.141）。查询功能已实施；向没有角色的参评人开放的方式见 §32.146。

①**只查本人**：申报为什么通过或未通过、计多少分、现在可以做什么、可以申报哪些项目以及需要提交什么。工具没有“查谁”这个参数；管理人员即使能在页面上打开他人的申报，在这里也查不到。不说明由谁审核，即使页面在该阶段显示审核人。

②**不代为填报**（§1）：不填写申报内容，不代写申诉理由，也不从使用者发来的文件中代填。可以解释字段的要求，指出本人写的文字还缺什么。

③**不作预测**：不说申报会不会通过、尚未决定的申报能得多少分，也不评价审核决定是否正确。审核意见没有写明原因的，如实说明。

④**可以做什么以申报列表的判断为准**：申诉进行期间不能修改、重新提交或再次申诉，与页面一致。

⑤**AI 的用量另设每人上限**，默认 30 天 6,000 积分（见 §32.147、§32.149；2027-01-02 前为 1,000），包含在机构的额度以内。一个人用完，不影响其他人和后台任务。每个人的额度相同，不按用户类型区分（用户裁决）。本人在用户中心、管理员在用户侧栏查看用量，只显示比例，不显示金额；具有“管理 AI”权限的人可以重置某个人的用量，重置后从零重新计算，调用记录和机构的用量不变，操作记入审计。

**32.146 AI 助手的使用范围，以及谁不受个人额度限制**（2027-01-01，用户同意）。①**使用范围由机构选择一次**：仅限有权限的角色（默认），或本机构全体用户。参评人查询自己的申报不是组织委托的职责，按 §32.46 不应靠角色取得，也不为用户类型另建权限表。开放只涉及助手本身要求的“使用 AI 助手”权限，另有要求的能力仍由角色决定；每个人能查到的内容仍按本人权限检查。②**每个人的额度相同**，不分用户类型、角色和档次。个别需要多用的人由具有“管理 AI 辅助”权限的人打开“不限个人额度”，此后只受机构总额度限制；名单列在“使用范围”页，可以随时收回。具有“管理 AI 辅助”权限的人本来就能给自己重置，因此不受个人额度限制。③否决：为额度增设权限点（权限决定能不能做，额度决定能用多少），按用户类型设额度，为没有角色的用户另设总量上限。④更改使用范围记入变更记录和审计，逐人的放开与收回记入审计。

**32.147 AI 的用量以积分计算**（2027-01-01，用户裁决：「是否不应该总是用X元来定义花销，而是应该用比如credit、积分这样的单位，避免暴露模型价格，以后换模型也不会出现问题」）。①机构、个人、一次调用、助手的一轮和后台的一项工作，上限一律写积分；服务商的实际费用只留在内部台账，用于核算。②各模型有自己的折算比例，换用价格不同的模型时调整比例，已经分配的额度不变。③数值为受托选择：1 积分按现在的模型约合 0.01 元，机构 30 天 40,000，个人 30 天 1,000，一轮 300；后两项由 §32.149 改为 6,000 和 600。依据见[额度](architecture/allowances.md)。

**32.148 一套部署服务多个机构，只在服务器上管理**（2027-01-01，用户裁决；结构见[机构](architecture/tenancy.md)）。①**只提供命令**：`qualy tenant` 一组命令在服务器上执行，没有页面、接口、平台机构和超级管理员，任何账号都不能查看或管理别的机构。②**按地址区分机构**：`<标识>.<站点地址>`，由通配符解析和证书支持，以后可以增加机构自己的域名。站点地址本身是机构选择页，列出没有隐藏的机构；只有一个机构时也不跳转（受托选择：避免建立第二个机构后入口变样）。用 IP 访问时必须由 `QUALY_TENANT` 写明机构，否则 404。③**没有默认机构**：「系统现在没有默认租户了……别很多地方还在默认某个租户或第一个租户」。所有命令、脚本和测试都要写明机构，并有检查防止重新出现。④**新建的机构默认停用**，`--now` 同时启用，「避免创建错了直接公网了」。⑤**系统账户随机构建立**，邮箱必填，不生成密码，首次启用时给出 72 小时内有效的一次性链接（账号和密码的做法为受托选择）。⑥**只能删除从未使用过的机构**：用过的机构保留公示、审核和申诉记录，业务记录不抹除（§32.47），因此只能停用，不提供绕过的选项。合作终止时的返还与删除等有了真实需求再设计。⑦**额度选项由检查额度的插件登记**，机构插件不写任何一项的名字。⑧机构名称只能用命令修改，机构管理员不能自己修改，因为它显示在公开的选择页上（受托选择）。⑨单独恢复一个机构的备份暂不实现。⑩**机构不能重名**（2027-01-02，用户裁决），停用和隐藏的机构也算在内，不区分大小写。选择页只写机构名称，不写域名。⑪**不存在的机构地址**显示“无法访问此页面”和“返回首页”，不提机构（2027-01-02，用户裁决）。⑫机构只有一种登录方式时，登录页直接显示表单（2027-01-02，用户同意）。

**32.149 对话不因长度而结束，个人额度够建三五个批次**（2027-01-02，用户裁决：「一个月创建三五个批次是很正常的事情，不能说一个批次都创建不起来就没额度了或者是会话长度上限、总是要求跑到新对话」）。①**同一个对话一直可以继续**：内容过长时自动把较早的部分整理成要点，在原对话里接着做，不要求新开对话，取代原来“达到上限时带着任务概览新开会话”的做法。使用者看到的消息不变，整理的位置有一行说明。②**额度**：个人 30 天 6,000 积分，一轮 600，单次调用 400；机构总额 40,000 不变。数值为受托选择，按生产环境创建一个批次约用 1,000 积分推算。③**视图跟随最新的内容**：发送后和写作时跟到末尾，使用者向上翻动即停止，回到末尾即恢复。取代原来“发送之后不跟着滚动”的做法。依据见[AI 网关与助手](architecture/assistant.md) 4.9 和第 7 节。
