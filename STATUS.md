# Qualy 当前状态

更新时间：2026-12-27

本文件只记录当前工作、验证和生产状态。完成过程、终端输出和历史迁移保存在 Git、ADR、`docs/notes` 与 `docs/archive`，不再按会话追加。

## 仓库与产品基线

- 主开发分支：`main`。
- 产品形态：单一代码库、单一产品、单一发布物；仓库根是 composition root。
- 后端：Effect v4（4.2.2）是唯一运行时，API 使用 Effect HttpApi。
- 前端：React Server Components（data mode，已合入 `main` 并在生产运行）、Mantine 和 StyleX；Paraglide 只负责消息编译，运行时由 Qualy 管理文档语言。
- 数据：PostgreSQL、MikroORM 实体、Kysely 查询；中央 SQL migration lineage 位于 `db/migrations`。
- 运行时：Node 由 `mise.toml` 固定（当前 26 LTS），只有 Web 开发服务使用 Bun；类型门禁运行在 tsrs 上。
- 发布：一个不可变镜像，服务、迁移和沙箱用不同的命令启动，见[部署说明](docs/deployment.md) §2；生产采用蓝绿切换。生产现在运行的 rc.44 仍是三个镜像。

阅读入口见 [docs/README.md](docs/README.md)，系统结构见[架构概览](docs/architecture/overview.md)，综测规则见[领域入口](docs/domain/README.md)。

## 当前功能范围

- 批次与阶段时间线、名册、项目配置（申报内容、认定、分值表、公式、试填、版本对比、批量发布，§32.114）、参评人的概览、申报与成绩（待办、期限与未读，§32.120；得分组成与变动）、行政录入、审核工作台与审核链、补件、复查与申诉、成绩、项目和审核的统计（§32.121 ⑤⑥）、附件交付（本地 / COS / EO）、批次实时通道、审计与遥测。
- 公式用 MoonBit 编写，编译成 WebAssembly 在沙箱里计分。语言由插件提供（`packages/plugins/assessment/formula-moonbit`），公式、沙箱和协议不认识任何一种语言，见 [ADR 0015](docs/adr/0015-formula-languages-as-plugins.md) 和[公式运行时](docs/architecture/formula-runtime.md)。更换的理由和前后对比见[实测笔记](docs/notes/formula-engines.md)。旧的 TypeScript 公式链路已经删除，最后的样子保留在标签 `archive/typescript-formulas-2026-12-23`。
- 批次历史与公示（§32.117、§32.119）：批次的每一次变化都有记录，可以还原任意时刻的批次。公示是批次在某一时刻的完整副本，生成后不再改变，可以随时用记录重新核对；开放时间跟随阶段或者单独设置；他人结果、多级名次是否公开由管理员决定，并有逐人预览、首次查看记录和导出。结构见[批次历史与公示](docs/architecture/publication.md)。
- AI 助手（§32.108–§32.116）：停靠侧栏、多个会话、每项变更在卡片上批准（可以只在本次会话内始终允许）、机构按能力开通与条款确认、使用者首次使用时授权。现有两项能力：「公式编写」和「项目编写」。附件只支持文本格式。网关和助手里没有业务内容，由测试检查。底层是模型网关（调用台账、三级预算、台账保存三年），实测见 [Effect AI 笔记](docs/notes/effect-ai.md)，结构见 [AI 网关与助手](docs/architecture/assistant.md)。生产环境还没有部署。
- 未开始：归档时的文件与打印；平台级租户管理界面（数据层已按租户隔离，只缺创建与管理租户的入口）。

## 开发计划

以下几项已经完成，等待同一次发布：AI 底座与业务分开（[ADR 0014](docs/adr/0014-assistant-platform-boundary.md)、§32.112）、拟题与项目页（§32.114、§32.115）、公式更换语言、批次历史与公示（§32.119）、只发布一个镜像。都已推送。

接下来按以下顺序推进，每一步完成后更新本节：

1. **资源库、组织与权限、用户中心的页面**（[方案](docs/plans/administration-pages.md)）：各页均已按用户审阅后的意见重做；施工时作出、设计稿中没有的做法列在方案各节，等待用户过目。
2. **成绩、统计与导出**（[方案](docs/plans/results-and-statistics.md)）：批次的页面已全部改用同一套版面，框架、概览和时间安排也已重做（§32.128），只剩项目配置，设计稿等待用户确认后施工。施工时作出、裁决中没有写明的做法列在方案各节，等待用户过目。
3. **归档与打印**：批次归档时生成可以长期保存的文件，参评人和工作人员可以打印结果。归档时如果从未公示过，提醒管理员。还没有设计。
4. **评审依据第一版**（[方案](docs/plans/scoring-basis.md)，范围已裁决，见 §32.121；尚有问题待用户确认）：审核要点、业务字典和章程绑定到项目，供审核人和 AI 对照，不接入计分。AI 核对提示需要指明依据的是哪一条，所以排在它前面。
5. **AI 审核建议**（§32.105、§32.113）：核心功能，确定要做。参评人同意后，AI 逐项核对材料与申报内容，供审核员参考，不执行审核操作。先用虚构材料开发。
6. 之后视情况：业务字典用于申报表单和计分、查找人员、模板库（套用即复制、不联动）、平台租户管理与机构资料、使用者填写内容的多语言（批次名、阶段名、参数名等，现在只有一种语言）。

## 下次发布要注意的事

- **生产数据库要重建。** 迁移历史已经合并成一份起始迁移（`db/migrations/20261223215703_initial.sql`），旧库不能升级到它。生产数据是演示数据，用户已同意不做兼容；清空生产数据库仍须在发布时单独授权。推送之后，这份迁移按规则不再修改。
- **先更新宿主机上的发布入口。** 旧入口按三个镜像拉取和核对，不认识新的发布物，步骤见[宿主机说明](ops/deploy-host/README.md)。
- 服务协议换为 2026-12-23 版，须与新的批准方式在同一次发布里上线；已经开通 AI 的机构要重新确认一次。「项目编写」需要机构开通，「公式编写」因为增加了发布也要重新确认。
- 之前下载的行政导入模板最好重新下载：列名改用项目自己的字段名称，由申报字段换算得来的认定值不再单独占一列。旧模板含有这种列时会提示列名不符，其余仍可使用。
- 演示基线（`data/demo-baseline`）要用新的结构重新生成。
- 不通过原因和复核事由已改为固定标识（§32.122 ①），接口 `decideReview` 改为接收 `reasonId`。带来的迁移 `20261225061836_review-reason-identity.sql` 会按文字对应已有批次的原因和审核记录，生产数据库重建后没有需要转换的数据。
- 处理期限（§32.120 ①②③）带来迁移 `20261225070605_response-deadlines.sql`，只增加列和约束。新建的批次默认启用期限，已有批次保持关闭。
- 浏览器协议升到第 8 版，发布前打开的页面会要求刷新。审核工作的接口已更换：`/assessment/review/inbox`、`/assessment/review/supplement-requests` 和 `siblings` 由 `/assessment/batches/:batchId/review/*` 和 `/assessment/review/instances/:instanceId/others` 取代；参评名单的 `participant-accounts`、`participant-scores` 等接口由 `/assessment/batches/:batchId/roster/*` 取代；行政认定的 `administrative-entries`、`administrative-records`、`administrative-record-previews` 和导入历史接口由 `/assessment/batches/:batchId/office/*` 取代；逐个设定阶段时间的 `phases/:phaseId/schedule` 由一次提交全部未开始阶段的 `phases/arrangement` 取代；人员权限的 `access/sync`、`staff-options` 和逐人停用、撤销的接口由 `/assessment/batches/:batchId/access/*` 取代，参评名单的 `participant-candidates` 随之删除。
- 公示的设置改为多级名次（§32.119 ⑤），并记录首次查看（§32.123 ②），带来迁移 `20261225214001_publication-settings.sql`，需要维护窗口。它把已有公示和操作记录中的排名设置换成新的写法，并增加首次查看的表。公示的接口随之更换：`/assessment/publications/:publicationId/mine` 的内容改变，`accounts/:participantId` 取消，新增 `units`、`results`、`checks`、`since`、`uncounted`、`ties`、`exports`、`views` 和三个 `preview` 接口。
- 组织变更的处理（§32.124）带来迁移 `20261225193617_access-handling.sql`，需要维护窗口。它把批次已经接受、但角色当时已经不包含的权限登记为已收回，以后组织再次授予时需要重新接受。
- 测试登录带来迁移 `20261227093032_login-trials.sql`，只放宽 `auth_flows` 的两条约束，没有数据变化。
- 重置密码时可以要求下次登录修改，带来迁移 `20261227114407_temporary-credentials.sql`，只增加一列，已有密码不受影响。
- 「AI 辅助」显示每项能力的使用情况，带来迁移 `20261227123533_assistant-abilities-used.sql`，只增加一列。发布前的对话没有记录用到的能力，只计入总次数。
- 新增权限「查看统计」（`assessment.statistics.view`，§32.121 ⑥），没有迁移。机构在角色中授予后，已有批次在人员权限中接受才生效；管理批次的人不需要它。

## 最近验证的代码状态

- `dfbc904dd`（2026-12-27，本地提交，未推送；之后只改过一个测试的等待方式和一处对齐），以下都在本机完成：
  - 类型、lint（含类型感知）、格式和 `tools/tests` 通过；Node 测试 4,610 项、Chromium 2,271 项、WebKit 53 项通过，另有 34 项因环境跳过。Chromium 有一项因固定等待时间在全套并行时失败，改为等待动画结束后通过。
  - 网页构建在体积预算以内，服务端呈现验收 290 项和开发服务器验收通过。
  - 资源库、组织与权限、用户中心的页面按 WCAG 2.1 A 和 AA 检查，电脑和手机、浅色和深色均没有问题。
  - 没有执行：端到端旅程、发布镜像、演示数据重新生成。演示数据的停用、调动已改用批量变更接口，重新生成基线时一并核对。
- `aedb034de`（2026-12-27），以下都在本机完成：
  - 类型、lint（含类型感知）、格式和 `tools/tests` 通过；Node 测试 4,533 项、Chromium 2,253 项通过，其中四项因界面调整修改了断言后单独重跑通过。
  - 网页构建在体积预算以内。编译后的文案改为按所属的包分池，批次概览少加载约 9 KB。
  - 服务端呈现验收 307 项全部通过；开发服务器验收通过。
- `804d418a9`（2026-12-27），以下都在本机完成：
  - 类型、lint、格式、`tools/tests` 通过；Node 测试 4,521 项、Chromium 2,265 项通过，其中少数在全套并行时超时、单独运行通过。
  - 网页构建在体积预算以内，开发服务器验收通过。
  - 服务端呈现验收 309 项全部通过。脚本可以只跑指定的步骤（`node tools/quality/rsc-acceptance.ts <步骤名中的词>`），一步失败不再中断后面的步骤。
- `9d14b478`（`v0.1.0-rc.44` 的源码）：CI 全部通过，见 https://github.com/hprogq/qualy/actions/runs/50447772841 ；正式 release 成功，见 https://github.com/hprogq/qualy/actions/runs/50450574832 。
- `afd8d519a`（2026-12-24，已推送的最后一个提交）：CI 全部通过，见 https://github.com/hprogq/qualy/actions/runs/51607757534 。
- `640e6c518`（2026-12-24，之后只改过文档），以下都在本机完成：
  - 类型、lint、格式和 `tools/tests` 通过；Node 测试 4,174 项、Chromium 2,359 项、WebKit 53 项、纽约时区 16 项通过，另有 28 项因环境跳过。
  - 网页构建在体积预算以内，服务端呈现验收 277 项和开发服务器验收通过；迁移历史与实体一致。
  - 发布镜像（arm64）构建成功并通过体检，在它上面发布烟雾测试通过（首次部署、升级、回退、备份与恢复、公式编译和计分），19 条端到端旅程全部通过。服务器用的 amd64 镜像在 `15524e891` 上构建并通过体检，之后只改过界面文字。
- `c91dc0c1c`（2026-12-26，本地提交，未推送；之后只改过文档），以下都在本机完成：
  - 类型、lint（含类型感知）和格式通过；Node 测试 4,479 项、Chromium 2,204 项、WebKit 53 项通过，另有 28 项因环境跳过。
  - 装配锁、迁移只增不改、迁移与实体一致、网页构建与体积预算、分块、公开内容和 CSP 检查通过；用临时数据库做了一次生产启动。
  - 服务端呈现验收和开发服务器验收通过。
  - 在 `5dff029c8` 上构建发布镜像（arm64），27 条端到端旅程全部通过；2026-12-24 的演示基线在导入时升级到新增的迁移。发布烟雾测试和 amd64 镜像这次没有做，留到发布前。
- 真实模型只在开发环境里用虚构材料试过，拟题的结果见 [Effect AI 笔记](docs/notes/effect-ai.md)。英文界面配中文材料时，卡片上的说明仍常是中文。

后续提交若修改代码，应按[验证指南](docs/development/validation.md)重新选择检查；这里的结果不能替代新改动的验收。

## 生产状态

- 2026-12-19 经 deploy GitHub Actions（run 50452049194，production 环境按用户授权批准）部署 `v0.1.0-rc.44`（revision `9d14b478`，签名 tag），服务颜色为 blue，Web release 为 `r_sMnYrLKdwRKYoHjbBULQHg`。与 rc.43 之间没有新增迁移。数据库容器因健康检查定义变更重建一次（约 3.5 秒）。部署入口备份 `20261219T060405Z`；外部核对 ready、登录页、样式表与 release id 一致；部署后在宿主机手动运行 `doctor` 20 项全部通过。green 保留 `rc.43` 用于回退。
- 生产数据库启用 `pg_stat_statements`（含 `track_planning`），扩展装在 `monitoring` schema，设置写在数据卷的 `postgresql.auto.conf`；查看与开关方式见 `deploy/README.md` 的 Statement statistics。
- EO 站点为个人版，主站和文件域名分别配置五分钟流量封顶，见 [EO 切换记录](docs/notes/edgeone-rollout.md)。
- GitHub token 端点的出站超时以宿主机单域名解析覆盖缓解，覆盖需要维护，见[排查记录](docs/notes/github-oauth-connectivity.md)。
- 演示邮箱域为 `demo.hprogq.cn`；演示基线的复原方式见[演示数据说明](docs/notes/demo-data.md)。

## 已知问题

- 端到端旅程只能在本机跑，还没有进 CI：演示基线不在仓库里。进 CI 之前要先决定基线从哪里来，见[旅程说明](docs/notes/e2e.md)。
- 本地保留大量已合并或已放弃的 `fix/*`、`work/*`、`spike/*` 分支，清理前需逐个确认。

## 仍需用户确认的业务语义

以下问题现有实现维持保守行为，遇到这些路径时先请用户裁决，不用代码现状反推政策：

- `assessment-design.md` §32.94：人员权限页可见的单位名称范围。
- 只有部分账页读取权的工作人员，页面是否以及如何明确提示"当前列表和统计是部分结果"。
- 管理员是否应看到参评人从未提交的草稿；现有代码和测试允许，但领域设计没有单独裁决。
- 只有 `assessment.review.reopen`、没有重新认定权限的工作人员是否应获得"发起复查"入口。
- 阶段只开放部分项目时，申诉是否也只限这些项目。现在填报和提交受限，申诉不受限；建议跟随阶段开放的项目，见[当初的公示方案](docs/archive/designs/publication-plan.md)。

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
