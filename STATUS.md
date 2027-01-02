# Qualy 当前状态

更新时间：2027-01-02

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

- 批次与阶段时间线、名册、项目配置（列表与分组、计分方式、字段、审核流程、评审依据、版本记录、试填、批量发布，§32.139）、参评人的概览、申报与成绩（待办、期限与未读，§32.120；得分组成与变动）、行政录入、审核工作台与审核链、补件、复查与申诉、成绩、项目和审核的统计（§32.121 ⑤⑥）、附件交付（本地 / COS / EO）、批次实时通道、审计与遥测。
- 公式用 MoonBit 编写，编译成 WebAssembly 在沙箱里计分。语言由插件提供（`packages/plugins/assessment/formula-moonbit`），公式、沙箱和协议不认识任何一种语言，见 [ADR 0015](docs/adr/0015-formula-languages-as-plugins.md) 和[公式运行时](docs/architecture/formula-runtime.md)。更换的理由和前后对比见[实测笔记](docs/notes/formula-engines.md)。旧的 TypeScript 公式链路已经删除，最后的样子保留在标签 `archive/typescript-formulas-2026-12-23`。
- 批次历史与公示（§32.117、§32.119）：批次的每一次变化都有记录，可以还原任意时刻的批次。公示是批次在某一时刻的完整副本，生成后不再改变，可以随时用记录重新核对；开放时间跟随阶段或者单独设置；他人结果、多级名次是否公开由管理员决定，并有逐人预览、首次查看记录和导出。结构见[批次历史与公示](docs/architecture/publication.md)。
- AI 助手（§32.108–§32.116、§32.140、§32.141、§32.143 至 §32.145）：入口在顶栏，并排或悬浮显示，手机上从下方升起；多个会话、每项变更在卡片上批准（可以只在本次会话内始终允许）、机构按能力开通与条款确认、使用者首次使用时授权。现有九项能力：「我的申报」「组织与人员」「批次搭建」「公式编写」「项目编写」「章程查阅」「批次查询」「公示查询」和「账号查询」；百炼和 TokenHub 已批准用于生产，可以处理个人信息（§32.142）。查询的结果以卡片显示，数据由系统填写。写的字、查阅的内容和起草的项目边写边显示，停止后保留已写的部分；查阅章程的回答注明可以点开的出处。使用者可以询问每个页面、设置和指标怎样使用，助手按[使用说明](docs/architecture/help.md)给出步骤和链接。可以先选章程条款再提问；起草的多个项目逐个决定，每个都能在它将来的页面上与依据对照。可以附上 PDF、图片、Word、Excel、PPT 和文本，长文件按需读取；文件计入个人空间，在用户中心管理（[额度与个人空间](docs/architecture/allowances.md)）。网关和助手里没有业务内容，由测试检查。底层是模型网关（调用台账、三级预算、台账保存三年），实测见 [Effect AI 笔记](docs/notes/effect-ai.md)，结构见 [AI 网关与助手](docs/architecture/assistant.md)。生产环境还没有部署。
- AI 审核建议（§32.105、§32.113、§32.130 至 §32.135）：提交申报后自动核对填写内容与材料，审核台给出提示、原文位置和建议值，不作决定；批次启用并且本人同意才处理，两者都可以随时更改；每个人进入系统时选择一次，协议更新写明生效日期，可以预先公布（[协议与授权](docs/architecture/agreements.md)）。结构见[架构文档](docs/architecture/review-advice.md)，评测用 `pnpm ai:review`。
- 评审依据（§32.130）：批次和项目的审核要点、章程库、业务字典。章程从文件自动切分成条款，校对发布后由项目引用；字典供审核时查对名称。没有开通 AI 时同样可用，结构见[章程库与业务字典](docs/architecture/regulations.md)。
- 一套部署可以服务多个机构（§32.148）：每个机构有自己的地址，站点地址是机构选择页，不存在的地址显示 404 页面；机构在服务器上用 `qualy tenant` 一组命令新建、启用、停用、设置额度和删除，没有页面和接口。AI 的用量以积分计算（§32.147）。见[机构](docs/architecture/tenancy.md)。
- 未开始：归档时的文件与打印。

## 开发计划

以下几项已经完成，等待同一次发布：AI 底座与业务分开（[ADR 0014](docs/adr/0014-assistant-platform-boundary.md)、§32.112）、拟题与项目页（§32.114、§32.115）、公式更换语言、批次历史与公示（§32.119）、只发布一个镜像。都已推送。

接下来按以下顺序推进，每一步完成后更新本节。前四项都已推送，等待同一次发布：

1. **资源库、组织与权限、用户中心的页面**（[方案](docs/plans/administration-pages.md)）：各页均已按用户审阅后的意见重做；施工时作出、设计稿中没有的做法列在方案各节，等待用户过目。
2. **成绩、统计与导出**（[方案](docs/plans/results-and-statistics.md)）：批次的页面已全部改用同一套版面，框架、概览、时间安排（§32.128）和项目配置（§32.139）也已重做。施工时作出、裁决中没有写明的做法列在方案各节，等待用户过目。
3. **AI 审核建议与评审依据**（[方案](docs/plans/ai-review-suggestions.md)）：第一版和重新设计的使用方式都已完成，七步全部结束（本人同意与重复申报、审核台、业务字典、章程切分与校对、版本与引用、AI 整理、列表与导入）。等待用户过目；没有做的几项和需要确认的做法列在方案最后一节。
4. **登录页、测评批次首页、项目配置和 AI 助手面板的重新设计**：四项都已按选定的设计稿完成（§32.138、§32.139、§32.140），AI 助手等待用户过目。施工时作出、裁决中没有写明的做法见 §32.140 ⑨。系统不提供自行注册，账号由管理员新建或导入。
5. **归档与打印**：批次归档时生成可以长期保存的文件，参评人和工作人员可以打印结果。归档时如果从未公示过，提醒管理员。还没有设计。
6. 之后视情况：联网查询、旧 Office 格式、核对记录的查看页面、演示数据中的章程和字典、业务字典用于申报表单和计分、查找人员、模板库（套用即复制、不联动）、机构自己的域名、按套餐分配额度、使用者填写内容的多语言（批次名、阶段名、参数名等，现在只有一种语言）。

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
- 后台任务和 AI 网关的步骤带来迁移 `20261228055027_background-tasks.sql`（新表）和 `20261228060256_model-call-steps.sql`（增加一列）；AI 审核建议带来 `20261228064730_claim-checks.sql`（五张新表）。沙箱现在还负责打开上传的文件，内存默认值从 1 GB 改为 1.5 GB（`QUALY_SANDBOX_MEMORY`），发布前确认宿主机有余量。
- 评审依据带来迁移 `20261228081138_review-points.sql`、`20261228090407_charters.sql`、`20261228101246_dictionaries.sql`、`20261228103209_clause-names.sql` 和 `20261228190139_edition-numbers.sql`，都只增加表、列或放宽约束。重新设计的使用方式带来 `20261228235234_agreements.sql` 至 `20261229110606_dictionary-sources.sql` 共八条，均为 `expand`，不需要维护窗口。章程检索使用 `vector` 扩展，由迁移创建，数据库镜像已带。本机开发数据库如果不是 `pgvector` 镜像，需要更换。
- 条款、字典和审核要点改为随项目保存，带来迁移 `20261231033937_question-parts.sql`，只增加列。各项目原来引用的内容不变，原来在章程上公开原文的设置不再起作用，项目默认仅公开引用的条款，需要公开原文的在项目中选择。随后的 `20261231111625_unused-columns.sql` 删除因此不再使用的三列，需要维护窗口。
- AI 助手回答期间使用第二条实时通道 `/api/assistant/conversations/:id/words`（WebSocket，子协议 `qualy.words.1`），没有迁移和新的配置。发布后按[实时通道的验收项](docs/notes/live-websocket.md)在 EO 后面核对一次：升级成功、文字连续出现、回答结束后连接关闭。连不上时自动改为轮询，功能不受影响。
- 新增权限「管理章程」（`assessment.charter.manage`），同时包括业务字典，机构在角色中授予后生效。
- 助手的文件和个人空间带来迁移 `20270101060950_personal-space.sql`、`20270101064820_handed-in-files.sql`、`20270101082755_person-resets.sql` 和 `20270101092733_ai-range.sql`（均为 `expand`，新增三张表、几列和索引）。部署前在控制台确认存储桶没有按时间删除 `attachments/` 的生命周期规则。
- 使用 AI 审核建议要在部署的 `.env` 写入 TokenHub 的密钥，生产服务器出网 5 Mbps，建议同时设置 `QUALY_LLM_BACKGROUND_UPLOAD_MBPS=2`。生产环境可以直接使用，不需要 `QUALY_LLM_MADE_UP_DATA`（§32.142）；服务协议附表新增 TokenHub 的条款，用到它的能力需要机构重新确认一次。
- 新增权限「查看统计」（`assessment.statistics.view`，§32.121 ⑥），没有迁移。机构在角色中授予后，已有批次在人员权限中接受才生效；管理批次的人不需要它。

- **机构按地址区分（§32.148）。** 发布前在控制台完成：域名解析增加 `*.qualy.hprogq.cn`；EdgeOne 增加同名的加速域名，规则与主站相同，并申请通配符证书；源站 Caddy 换成带通配符的站点地址和证书；存储桶的跨域来源增加 `https://*.qualy.hprogq.cn`；第三方登录登记机构地址的回调；前端监控的来源列表加入机构地址。说明见[反向代理](ops/reverse-proxy/README.md)的“机构地址”。
- 边缘函数要随发布更新（`pnpm qualy cos edge-build`），旧函数不允许机构地址读取文件。`APP_ORIGIN` 不变。
- `.env` 中删除 `QUALY_DEFAULT_TENANT`；`QUALY_DEMO_ACCOUNTS` 每一项增加 `tenant`；导入演示基线要写明 `QUALY_DEMO_TENANT`。现有的机构标识是 `default`，用 `deploy/qualy.sh tenant set default --slug dlufl` 改名；重新生成的演示基线已经是 `dlufl`。
- 积分、额度和机构带来迁移 `20270101112409_credits.sql`、`20270101113354_allowances.sql`、`20270101115407_listed-institutions.sql`、`20270101115956_first-password.sql` 和 `20270101120512_tenancy.sql`（均为 `expand`，只增加表、列或放宽约束）。
- 机构不能重名，带来迁移 `20270102034507_tenant-names.sql`，只增加一条唯一约束，需要维护窗口。已经有重名机构的数据库要先用 `tenant set <标识> --name …` 改名，否则迁移会停下。

## 最近验证的代码状态

- `af7f65f31`（2027-01-02，没有推送；之后只删除了两处未使用的代码，并重新检查了类型、lint、外壳测试和构建），以下都在本机完成：
  - 类型、lint（含类型感知）和格式通过。Node 测试约 5,400 项、Chromium 测试 2,783 项和 WebKit 测试 87 项通过，另有 30 项因环境跳过；其中 Chromium 有 3 项在并行运行时等待点击超时，单独运行通过，Node 有 1 项因测试自身的偶发问题失败，已修正。
  - 迁移只增不改、迁移与实体一致、网页构建与体积预算、分块、公开内容和 CSP 检查通过，服务端呈现验收 458 项一次通过。
  - 主线程占用、点击反馈和样式重算在改动前后各测一次，并用两个构建比较了 26 个页面、三种宽度下的外壳布局，见[性能记录](docs/notes/web-performance.md)。
  - 没有执行：发布镜像的构建与部署演练、端到端旅程、开发服务器验收，以及下一条中没有执行的各项。
- `bc338a762`（2027-01-01，随后推送；之后只改过文档），以下都在本机完成：
  - 类型、lint（含类型感知）和格式通过；Node 测试 5,430 项、Chromium 2,771 项、WebKit 87 项、纽约时区两个文件通过，另有 36 项因环境跳过。整组运行时有一项只等待固定的几毫秒而偶发失败，已改为按顺序等待。
  - 装配锁、迁移只增不改、迁移与实体一致、网页构建与体积预算、分块、公开内容和 CSP 检查通过；用临时数据库按 CI 的步骤做了一次生产启动。
  - 服务端呈现验收 452 项和开发服务器验收通过。验收新增机构选择页、机构地址和会话只在自己的地址有效。
  - 发布镜像（arm64）构建成功并通过体检，在它上面部署演练全部通过：没有机构时启动、用 `deploy/qualy.sh` 新建和启用机构、升级、回退、备份与恢复；端到端旅程 28 条全部通过，以 https 访问机构自己的地址。
  - 没有执行：amd64 镜像、演示数据重新生成、手机真机，以及通配符域名、证书和边缘函数在真实环境中的核对。
- `9d14b478`（`v0.1.0-rc.44` 的源码）：CI 全部通过，见 https://github.com/hprogq/qualy/actions/runs/50447772841 ；正式 release 成功，见 https://github.com/hprogq/qualy/actions/runs/50450574832 。
- 真实模型在开发环境里用虚构材料评测过（`pnpm ai:talks`、`pnpm ai:review`），结果见 [AI 网关与助手](docs/architecture/assistant.md#12-怎样算写对了)和 [Effect AI 笔记](docs/notes/effect-ai.md)。英文界面配中文材料时，卡片上的说明仍常是中文。

后续提交若修改代码，应按[验证指南](docs/development/validation.md)重新选择检查；这里的结果不能替代新改动的验收。

## 生产状态

- 2026-12-19 经 deploy GitHub Actions（run 50452049194，production 环境按用户授权批准）部署 `v0.1.0-rc.44`（revision `9d14b478`，签名 tag），服务颜色为 blue，Web release 为 `r_sMnYrLKdwRKYoHjbBULQHg`。与 rc.43 之间没有新增迁移。数据库容器因健康检查定义变更重建一次（约 3.5 秒）。部署入口备份 `20261219T060405Z`；外部核对 ready、登录页、样式表与 release id 一致；部署后在宿主机手动运行 `doctor` 20 项全部通过。green 保留 `rc.43` 用于回退。
- 生产数据库启用 `pg_stat_statements`（含 `track_planning`），扩展装在 `monitoring` schema，设置写在数据卷的 `postgresql.auto.conf`；查看与开关方式见 `deploy/README.md` 的 Statement statistics。
- EO 站点为个人版，主站和文件域名分别配置五分钟流量封顶，见 [EO 切换记录](docs/notes/edgeone-rollout.md)。
- GitHub token 端点的出站超时以宿主机单域名解析覆盖缓解，覆盖需要维护，见[排查记录](docs/notes/github-oauth-connectivity.md)。
- 演示邮箱域为 `demo.hprogq.cn`；演示基线的复原方式见[演示数据说明](docs/notes/demo-data.md)。

## 已知问题

- 线上版本（`v0.1.0-rc.44`）的页面打开超过五分钟后，如果登录失效或换了用户，不会出现重新登录的窗口，页面只会一直报错；根据代码判断，没有在线上复现。已在 `694e726fe` 修复，随下次发布生效，在此之前刷新页面即可恢复。
- 线上版本里，一个弹窗打开过并关闭之后，再从侧栏中打开它，会被侧栏遮住，看不到也关不掉；两层窗口都开着时按一次 Esc 会全部关闭。已在 `3e1cd1ca5` 修复，随下次发布生效，在此之前刷新页面即可恢复。
- 线上版本里，页面自身的脚本没有取到时（例如信号中断），页面停在服务端画好的样子，看上去正常，按什么都没有反应，也没有提示。已在 `51708d248` 修复，随下次发布生效，在此之前刷新页面即可恢复。
- 电脑版右上角的用户菜单里放着外观和语言两个选择控件，而读屏软件按「菜单」读它，菜单里不应有这类控件。功能不受影响，线上版本也是如此；改法是把它换成普通弹出面板。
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
- 百炼 `qwen4-max` 生产放行前：按本账号实际部署核实推理范围（模型上架记录写「中国内地」，北京地域通则写 2026-10-13 起上线的模型默认「中国弹性区」），核对签约主体与适用条款，确认算力调度的地域范围；生产配置运营方 `QUALY_OPERATOR_ID` / `QUALY_OPERATOR_NAME` / `QUALY_OPERATOR_CONTACT`。条款核验、生产批准、机构确认与参评人同意分别判断。

## 文档资料待确认

- `docs/terms.md` 没有记录原章程的标题、发布单位、发布日期和许可。当前仅作为业务背景材料保留，补齐来源前不应当作可对外再发布的政策文本。
