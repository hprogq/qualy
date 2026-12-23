# Qualy 当前状态

更新时间：2026-12-23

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

- 公式 SDK 支持用 `q.decimal.fromString('0.2')` 直接声明固定小数分值。新编译的公式内嵌这项能力，编译产物的字节数和哈希基准已同步更新，已发布的产物保持不变。
- 已完成：批次与阶段时间线、名册、项目配置（申报内容、认定、分值表、公式与沙箱、试填、版本对比、批量发布，§32.114）、参评人申报、行政录入、审核工作台与审核链、补件、复查与申诉轮的数据基础、附件交付（本地 / COS / EO）、批次实时通道、审计与遥测。
- 未开始：公示与归档。库中没有相关的表；规则以 [assessment-design.md](docs/assessment-design.md) §32.117 为准，做法见[公示方案](docs/plans/publication.md)。
- AI 助手（[assessment-design.md](docs/assessment-design.md) §32.108–§32.116）：停靠侧栏、多个会话、每项变更在卡片上批准（可以只在本次会话内始终允许）、机构按能力开通与条款确认、使用者首次使用时授权。现有两项能力：「公式编写」（查找、读取、试算、新建、修改、发布）和「项目编写」（按规则文件新建分组与项目、修改项目、对照规则检查整个批次，修改可以在项目页核对）。附件只支持文本格式。网关和助手里没有业务内容，由测试检查。生产环境还没有部署。底层是模型网关（调用台账、三级预算、台账保存三年），实测见 [Effect AI 笔记](docs/notes/effect-ai.md)。旧的 AI 拟题和公式候选链路已经删除，只保留数据表和到期清理。结构见 [AI 网关与助手](docs/architecture/assistant.md)。
- 未开始：平台级租户管理界面（数据层已按租户隔离，只缺创建与管理租户的入口）。

## 开发计划

按以下顺序推进，每一步完成后更新本节：

1. **AI 底座与业务分开**（[ADR 0014](docs/adr/0014-assistant-platform-boundary.md)、[现行说明](docs/architecture/assistant.md)、§32.112）：已完成并推送，尚未发布。发布时注意两点：服务协议换为 2026-12-23 版，须与新的批准方式在同一次发布里上线；已经开通 AI 的机构需要重新确认一次。
2. **拟题**（§32.115，项目页见 §32.114）：已完成并推送，尚未发布。发布时注意两点：「项目编写」要由机构开通，「公式编写」因为增加了发布要重新确认；之前下载的导入模板要重新下载，认定值的列名改用项目自己的名称。
3. **公示与归档**（§32.117、[施工方案](docs/plans/publication.md)）：规则已经裁决。公示写明数据截止时间，内容按那一刻的状态计算，过去、现在、以后都可以选；不冻结批次，不锁定规则，做成独立插件。下一步先出设计稿，施工从综测核心记录每一次变化开始。
4. **AI 审核建议**（§32.105、§32.113）：核心功能，确定要做。参评人同意后，AI 逐项核对材料与申报内容，供审核员参考，不执行审核操作。先用虚构材料开发。
5. 之后视情况：查找人员、评分依据扩充（多条依据、业务目录、章程库，[思路](docs/plans/scoring-basis.md)尚未裁决，建议排在第 3、4 步之间）、模板库（套用即复制、不联动）、平台租户管理与机构资料。

## 最近验证的代码状态

- `9d14b478`（`v0.1.0-rc.44` 的源码）：CI 全部通过，见 https://github.com/hprogq/qualy/actions/runs/50447772841 ；正式 release 成功，见 https://github.com/hprogq/qualy/actions/runs/50450574832 。
- CI 按实测耗时把 Node 与浏览器套件各分 4 片，正常 runner 上整次约 5 分钟；本地全量检查约 4.5 分钟，计时与两处已修复的偶发失败见 [tooling.md](docs/notes/tooling.md)。
- `d896579e1`（2026-12-23）：CI 全部通过，见 https://github.com/hprogq/qualy/actions/runs/51153099587 。包含 AI 网关、能力条款与统一助手。真实模型只在开发环境里试用过，没有系统评测，也没有部署。
- `fa0231e8a`（2026-12-23）：包含 AI 底座与业务分开、旧生成链路退役、项目配置页重做、拟题和试用后的调整，没有新增迁移。CI 见 https://github.com/hprogq/qualy/actions/runs/51362596657 ：浏览器第 3 片没有通过，其余任务通过，包括镜像构建。没有通过的一项是项目配置页的一个小缺陷：从链接直接打开某一部分时，左侧标出的可能是另一部分。`185bd62aa` 已经修正，尚未推送。同时发现并修正了 Safari 里的一个问题：滚动区域一打开就要滚到某处时会被拉回顶部（`374326818`）。本地重跑 Chromium 2307 项、WebKit 53 项，全部通过。`b093880fa` 在本地跑过：Node 测试 4206 项、Chromium 2301 项、WebKit 50 项、时区 16 项全部通过；format、lint、typecheck、lint:types、构建及构建后的四项检查、生产启动、强制 CSP 也通过。迁移与结构一致性、开发模式联调在 `04d2514cf` 上通过，之后没有改过数据库。没有跑的是 E2E 旅程。
- 真实模型只在开发环境里用虚构材料试过，拟题的结果见 [Effect AI 笔记](docs/notes/effect-ai.md)。英文界面配中文材料时，卡片上的说明仍常是中文。
- 本地把 Node 套件分三片同时跑时，`database/tests/assembly.test.ts` 有两项会因负载超时，沙箱的软超时用例也失败过一次；逐片运行都通过。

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
- 阶段只开放部分项目时，申诉是否也只限这些项目。现在填报和提交受限，申诉不受限；建议跟随阶段开放的项目，见[公示方案](docs/plans/publication.md)。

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
