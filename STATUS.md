# Qualy 当前状态

更新时间：2026-12-19

本文件只记录当前工作、验证和生产状态。完成过程、终端输出和历史迁移保存在 Git、ADR、`docs/notes` 与 `docs/archive`，不再按会话追加。

## 仓库与产品基线

- 主开发分支：`main`。
- 产品形态：单一代码库、单一产品、单一发布物；仓库根是 composition root。
- 后端：Effect v4（4.2.1）是唯一运行时，API 使用 Effect HttpApi。
- 前端：React Server Components（data mode，已合入 `main` 并在生产运行）、Mantine 和 StyleX；Paraglide 只负责消息编译，运行时由 Qualy 管理文档语言。
- 数据：PostgreSQL、MikroORM 实体、Kysely 查询；中央 SQL migration lineage 位于 `db/migrations`。
- 运行时：Node 由 `mise.toml` 固定（当前 26 LTS），只有 Web 开发服务使用 Bun；类型门禁运行在 tsrs 上。
- 发布：server、runtime sandbox、authoring sandbox 三个不可变镜像；生产采用蓝绿切换。

阅读入口见 [docs/README.md](docs/README.md)，系统结构见[架构概览](docs/architecture/overview.md)，综测规则见[领域入口](docs/domain/README.md)。

## 当前功能范围

- 已完成：批次与阶段时间线、名册、题目配置（证据字段、认定、公式与沙箱）、参评人申报、行政录入、审核工作台与审核链、补件、复查与申诉轮的数据基础、附件交付（本地 / COS / EO）、批次实时通道、审计与遥测。
- 未开始：公示（ScoreRun 冻结、两段式预检、PublicationRow 物化、预告与生效、撤回、S2 取代 S1、申诉锚定 S1）与归档。库中尚无 `score_runs`、`publications` 相关表；设计以 [assessment-design.md](docs/assessment-design.md) §17、§18 为准。
- AI 辅助已完成第一部分：模型网关（结构化生成、调用台账与三级预算、台账保存三年）、机构启用开关与启用须知确认（「组织 › AI 辅助」）、批次「AI 拟题」（章程原文或表格截图 → 题目草稿 → 人工采用为草稿题目，只覆盖固定分值的题目）。规则见 [assessment-design.md](docs/assessment-design.md) §32.102–§32.107，实测见 [Effect AI 笔记](docs/notes/effect-ai.md)。
- 未开始：平台级租户管理界面（数据层已按租户隔离，只缺创建与管理租户的入口）。

## 开发计划

按以下顺序推进，每一步完成后更新本节：

1. **M2 公式生成、试算与修复**（进行中）。已完成：formula 的候选试算门面 `FormulaCandidates`（不落库、不可发布，权限与运行名额按被代表的人计）；assist 的公式候选结构、提示词、修复反馈与逐步判定（`formula-candidate`）；评测 B 工具 `pnpm ai:eval:formulas`，固定契约，确认用例与保留用例分开，三种反馈策略，相同请求共享回答，可离线重放。评测题：课题立项表（生成）、学术竞赛递减（生成，第 1 至第 6 名）、竞赛集体递减步长错误的已有公式（修复）。尚未完成：后台任务（`assist_runs.batch_id` 需放开）与 assist 对 formula 的运行期依赖；新模型调用用途的注册与机构确认范围核对；公式工作台入口与「存为本人公式草稿」。
2. **重做 AI 拟题**：扩大候选表达（固定分、工作人员认定档位或范围、需要公式、组上限、取前 N 项），审核时要核对的事项不算阻断；审核流程必须显式选择，取消按最近同渠道题目沿用；结果进入现有项目编辑器；评测 A 做「只给选段 / 加全文 / 加批次上下文」对照。涉及修订 §32.107②③。
3. **章程最小版本**（视时间）：独立插件，文本与单页图片输入，带稳定块键的修订与发布，从指定依据进入拟题；之后再做 AI 核对提示与参评人选择（§32.105，评测 C 先用合成材料）。
4. **公示与归档**：按 §17、§18 完整实现，不做简化版本。
5. 之后视时间：模板库（套用即复制、不联动）、平台租户管理与机构资料。

## 最近验证的代码状态

- `9d14b478`（`v0.1.0-rc.44` 的源码）：CI 全部通过，见 https://github.com/hprogq/qualy/actions/runs/50447772841 ；正式 release 成功，见 https://github.com/hprogq/qualy/actions/runs/50450574832 。
- CI 按实测耗时把 Node 与浏览器套件各分 4 片，正常 runner 上整次约 5 分钟；本地全量检查约 4.5 分钟，计时与两处已修复的偶发失败见 [tooling.md](docs/notes/tooling.md)。
- `70288a95` 之后的提交（doctor 步骤、AI 网关与修正、机构开关、AI 拟题及相关文档）只在本地、尚未推送，CI 未运行；本地 format、lint、typecheck、lint:types、Node 全量与 Chromium 全量的结果见各提交说明。
- 评测 A 首次实测（2026-12-19，`bailian/qwen4-max`，`tools/ai/samples/terms-items.json` 四条公开条文各一次）：全部解码成功，计分类型正确 3/4，阻断项召回 1/1，引用全部出自原文，单次 6–20 秒；献血条被额外标为阻断未决项而不可直接采用，寝室条被拆成两道固定分值的题。样本量很小，只说明工具可用和明显的倾向，不作为模型结论。
- 评测 B 首次实测（2026-12-20，`bailian/qwen4-max`，`tools/ai/samples/terms-formulas.json` 课题立项表单次）：首轮即编译通过、契约未改动，8 条确认用例与 12 条保留用例全对，未触发修复；三条预期职责经人工核对均归类正确，另外提出一条参与身份认定的说明。模型的 8 条建议用例与确认用例完全相同，没有提供额外信息。单次 10 秒，输入 2,346、输出 1,368 token。只说明这一道简单查表题可行，不作为模型结论。
- 评测 B 第二轮（2026-12-20，提示 `formula-candidate-2`，三道题各重复 3 次）：`bailian/qwen4-max` 九次全部首轮通过（含修复题，单纯复核即改对，无回归），12 次调用约 0.81 元；但两次在规则未写的地方自行加了零分下限（`Math.max(0, …)`），在第 1 至第 6 名范围内不影响结果。`bailian/qwen3.8-flash` 课题立项与修复题全部通过，竞赛生成题三次首轮均因 `as const` 字面量类型赋值出类型错误，两次在编译诊断修复后通过，一次在预算内停在集体递减算错（确认 7/10、保留 17/26），17 次调用约 0.08 元。两种模型都会给出期望值算错的建议用例。各组提示都含确认用例的期望值，所以「复核」组也能自行对照。

后续提交若修改代码，应按[验证指南](docs/development/validation.md)重新选择检查；这里的结果不能替代新改动的验收。

## 生产状态

- 2026-12-19 经 deploy GitHub Actions（run 50452049194，production 环境按用户授权批准）部署 `v0.1.0-rc.44`（revision `9d14b478`，签名 tag），服务颜色为 blue，Web release 为 `r_sMnYrLKdwRKYoHjbBULQHg`。与 rc.43 之间没有新增迁移。数据库容器因健康检查定义变更重建一次（约 3.5 秒）。部署入口备份 `20261219T060405Z`；外部核对 ready、登录页、样式表与 release id 一致；部署后在宿主机手动运行 `doctor` 20 项全部通过。green 保留 `rc.43` 用于回退。
- 生产数据库启用 `pg_stat_statements`（含 `track_planning`），扩展装在 `monitoring` schema，设置写在数据卷的 `postgresql.auto.conf`；查看与开关方式见 `deploy/README.md` 的 Statement statistics。
- EO 站点为个人版，主站和文件域名分别配置五分钟流量封顶，见 [EO 切换记录](docs/notes/edgeone-rollout.md)。
- GitHub token 端点的出站超时以宿主机单域名解析覆盖缓解，覆盖需要维护，见[排查记录](docs/notes/github-oauth-connectivity.md)。
- 演示邮箱域为 `demo.hprogq.cn`；演示基线的复原方式见[演示数据说明](docs/notes/demo-data.md)。

## 已知问题

- E2E 旅程中的会话恢复、审核、补件三条写死了 2026-09-30 本地演示基线的批次 ID、学号和题目结构，在与生产同源的基线上仍在准备数据阶段失败。需要让旅程按稳定属性取数据，或重新生成与旅程一致的基线。
- 本地保留大量已合并或已放弃的 `fix/*`、`work/*`、`spike/*` 分支，清理前需逐个确认。

## 仍需用户确认的业务语义

以下问题现有实现维持保守行为，遇到这些路径时先请用户裁决，不用代码现状反推政策：

- `assessment-design.md` §32.94：人员权限页可见的单位名称范围。
- 只有部分账页读取权的工作人员，页面是否以及如何明确提示"当前列表和统计是部分结果"。
- 管理员是否应看到参评人从未提交的草稿；现有代码和测试允许，但领域设计没有单独裁决。
- 只有 `assessment.review.reopen`、没有重新认定权限的工作人员是否应获得"发起复查"入口。
- 公示实施时需要裁决的 §30 问题，至少包括第 5 条（两次公示 view-peers 的默认策略）。

## 尚无完成证据的运维事项

这些事项需要外部账号、控制台或宿主机权限，仓库不能自行宣布完成：

- 为异地恢复演练配置只读 COS 身份和 GitHub `recovery-drill` 环境变量；运行一次真实恢复演练。
- 在 TMP 配置备份新鲜度与指标缺失告警，并完成外部可用性和磁盘告警。
- 复核生产 COS 身份是否具备对象版本枚举所需权限。
- 处理宿主机记录的 Caddy 重启策略、Docker live-restore / 日志轮转、旧镜像和 journald 空间、异地备份与安全更新重启窗口。
- 按真实运行数据决定 APM / TMP / RUM 的采样和主观性能阈值，避免同一故障多路重复告警。
- 生产证书剩余约 35 天（2026-12-19 doctor 读数），确认自动续期正常。
- 百炼 `qwen4-max` 生产放行前：按本账号实际部署核实推理范围（模型上架记录写「中国内地」，北京地域通则写 2026-10-13 起上线的模型默认「中国弹性区」），核对签约主体与适用条款，确认算力调度的地域范围；生产配置运营方 `QUALY_OPERATOR_NAME` / `QUALY_OPERATOR_CONTACT`。条款核验、生产批准、机构确认与参评人同意分别判断。

## 文档资料待确认

- `docs/terms.md` 没有记录原章程的标题、发布单位、发布日期和许可。当前仅作为业务背景材料保留，补齐来源前不应当作可对外再发布的政策文本。
