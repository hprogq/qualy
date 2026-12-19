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
- 未开始：AI 辅助（见下文开发计划）；平台级租户管理界面（数据层已按租户隔离，只缺创建与管理租户的入口）。

## 开发计划

按以下顺序推进，每一步完成后更新本节：

1. **AI 辅助底座**：可选的 AI provider 插件（OpenAI 兼容接口，开发可接 OpenAI，生产只接境内模型）、调用记录与费用、租户开关。先对 Effect 4.2.1 的 `effect/ai` 与 `@effect/ai-openai-compat` 做最小运行时探测，结论写入 `docs/notes`。
2. **章程解析与题目草稿**：上传 md / docx / pdf，保留原文位置；按现有 value-schema 与配置证明约束生成题目草稿；公式经沙箱类型检查与试算的有界重试；草稿由管理员对照原文修改后走现有发布流程，AI 不直接发布。
3. **审核建议**：审核员按需生成、按申报修订缓存、逐字段给出结论与章程及附件引用，仅供参考；审核决定不引用 AI 输出。
4. **公示与归档**：按 §17、§18 完整实现，不做简化版本。
5. 之后视时间：章程原文侧栏与问答、参评人提交前自检、题目 / 题组 / 阶段模板库、平台租户管理。

已确认的 AI 产品边界（实施时写入领域文档）：

- AI 不自动通过或驳回申报，也不给出"预估通过率"。可选的自动初审以后再评估，即使做也默认关闭、由租户按需启用。
- 生产只使用境内模型；开发环境接 OpenAI 时只使用演示数据，不使用真实参评人材料。
- 租户关闭 AI 后立即停止新调用，已生成的建议隐藏并在 30 天后清除，另提供立即清除；已由人发布的题目配置不受影响。
- 模板库"套用 = 复制、不联动"，有余力时再做。

## 最近验证的代码状态

- `9d14b478`（`v0.1.0-rc.44` 的源码）：CI 全部通过，见 https://github.com/hprogq/qualy/actions/runs/50447772841 ；正式 release 成功，见 https://github.com/hprogq/qualy/actions/runs/50450574832 。
- CI 按实测耗时把 Node 与浏览器套件各分 4 片，正常 runner 上整次约 5 分钟；本地全量检查约 4.5 分钟，计时与两处已修复的偶发失败见 [tooling.md](docs/notes/tooling.md)。
- `70288a95`（deploy 工作流在部署或回滚后运行 doctor，只输出结论）只在本地提交、尚未推送；本地 deploy 测试、typecheck、lint 与格式检查已通过，CI 未运行。

后续提交若修改代码，应按[验证指南](docs/development/validation.md)重新选择检查；这里的结果不能替代新改动的验收。

## 生产状态

- 2026-12-19 经 deploy GitHub Actions（run 50452049194，production 环境按用户授权批准）部署 `v0.1.0-rc.44`（revision `9d14b478`，签名 tag），服务颜色为 blue，Web release 为 `r_sMnYrLKdwRKYoHjbBULQHg`。与 rc.43 之间没有新增迁移。数据库容器因健康检查定义变更重建一次（约 3.5 秒）。部署入口备份 `20261219T060405Z`；外部核对 ready、登录页、样式表与 release id 一致；部署后在宿主机手动运行 `doctor` 20 项全部通过。green 保留 `rc.43` 用于回退。
- 生产数据库启用 `pg_stat_statements`（含 `track_planning`），扩展装在 `monitoring` schema，设置写在数据卷的 `postgresql.auto.conf`；查看与开关方式见 `deploy/README.md` 的 Statement statistics。
- EO 站点为个人版，主站和文件域名分别配置五分钟流量封顶，见 [EO 切换记录](docs/notes/edgeone-rollout.md)。
- GitHub token 端点的出站超时以宿主机单域名解析覆盖缓解，覆盖需要维护，见[排查记录](docs/notes/github-oauth-connectivity.md)。
- 演示邮箱域为 `demo.hprogq.cn`；演示基线的复原方式见[演示数据说明](docs/notes/demo-data.md)。

## 已知问题

- E2E 旅程中的会话恢复、审核、补件三条写死了 2026-09-30 本地演示基线的批次 ID、学号和题目结构，在与生产同源的基线上仍在准备数据阶段失败。需要让旅程按稳定属性取数据，或重新生成与旅程一致的基线。
- [ADR 0012](docs/adr/0012-rsc-data-mode.md) 的状态行仍写"迁移进行中"，而 RSC 已合入并上线；需核对其中发布环境验收项后更新状态。
- 本地保留大量已合并或已放弃的 `fix/*`、`work/*`、`spike/*` 分支，清理前需逐个确认。

## 仍需用户确认的业务语义

以下问题现有实现维持保守行为，遇到这些路径时先请用户裁决，不用代码现状反推政策：

- `assessment-design.md` §32.94：人员权限页可见的单位名称范围。
- 只有部分账页读取权的工作人员，页面是否以及如何明确提示"当前列表和统计是部分结果"。
- 管理员是否应看到参评人从未提交的草稿；现有代码和测试允许，但领域设计没有单独裁决。
- 只有 `assessment.review.reopen`、没有重新认定权限的工作人员是否应获得"发起复查"入口。
- AI 审核建议对参评人材料的授权方式：参评人能否拒绝、由谁决定能否拒绝。
- 公示实施时需要裁决的 §30 问题，至少包括第 5 条（两次公示 view-peers 的默认策略）。

## 尚无完成证据的运维事项

这些事项需要外部账号、控制台或宿主机权限，仓库不能自行宣布完成：

- 为异地恢复演练配置只读 COS 身份和 GitHub `recovery-drill` 环境变量；运行一次真实恢复演练。
- 在 TMP 配置备份新鲜度与指标缺失告警，并完成外部可用性和磁盘告警。
- 复核生产 COS 身份是否具备对象版本枚举所需权限。
- 处理宿主机记录的 Caddy 重启策略、Docker live-restore / 日志轮转、旧镜像和 journald 空间、异地备份与安全更新重启窗口。
- 按真实运行数据决定 APM / TMP / RUM 的采样和主观性能阈值，避免同一故障多路重复告警。
- 生产证书剩余约 35 天（2026-12-19 doctor 读数），确认自动续期正常。

## 文档资料待确认

- `docs/terms.md` 没有记录原章程的标题、发布单位、发布日期和许可。当前仅作为业务背景材料保留，补齐来源前不应当作可对外再发布的政策文本。
