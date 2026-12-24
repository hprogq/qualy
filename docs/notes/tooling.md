# 工具链审计裁决(2026-08-02)

一次外部审计建议把 scripts/ 重构为 @qualy/tooling 包(qualy CLI + AssemblyGraph +
CodegenRegistry + Vite adapter),并把迁移执行下沉到 database 插件。按 CLAUDE 元规则
(复杂度必须由已发生的问题证明其存在,外部评审意见按此过滤)与 P1 时间盒逐项裁决如下。

## 后续改判:@qualy/tsconfig 建了(2026-09-14)

原判是「不建共享 tsconfig 包」,AGENTS.md 里那条还指向本文的缓建表——但表里其实没有这一行,
引用一直是悬空的。改判的依据是数出来的:浏览器侧 19 份 tsconfig 里,

```json
"types": [], "lib": ["ES2023", "DOM", "DOM.Iterable"], "jsx": "react-jsx"
```

这三行逐字重复 15 次,每份还各自背一串 `../../../../../../tsconfig.base.json`。
它不是「几行重复」,是**一条仓库级规则(浏览器代码不许看见 Node 全局)靠复制粘贴维持**:
新插件少写一行 `types: []`,Node 的全局类型就静悄悄漏进浏览器程序,而没有任何门禁会说话。

`packages/build/tsconfig` 现在owns三份:`base.json`(原根 base 原样搬过来)、
`browser.json`、`vite-browser.json`。根 `tsconfig.base.json` 变成一行转发,所以服务端那些
`extends: ../../tsconfig.base.json` 一个字都不用改。

顺带记一条实测:`tsc --showConfig` **不打印 `compilerOptions.plugins`**,所以不能用它确认
Effect 语言服务还在;确认的办法是跑 tools/tests/effect-diagnostics.test.ts,它编译一个故意写错的
fixture 并要求诊断出现。

## 现在采纳(有真实事故/摩擦支撑)

- **迁移执行下沉 database 插件**:此前 `pnpm dev` 前置 db:migrate,但直接
  `node main.ts` 的启动路径(生产冒烟实际发生过)会绕过迁移;迁移脚本与插件各建一个
  Pool、各知一份 URL,职责割裂。现在 `runMigrations()` 归
  `@qualy/plugin-database/migrator`(零 cordis 依赖),Service.init 按
  `migrations: 'apply' | 'off'` 执行**已提交**迁移,依赖 db 的插件在迁移完成后才激活;
  `pnpm db:migrate` 是同一实现的薄适配器,留给部署 Job(mode off 时)与手动使用。
  **单实例串行执行条件下**可安全重复调用(台账检查仅数十毫秒,hmr 重载重跑无害,
  不做进程级 once-guard);rc4 migrator 无 advisory lock,多副本并发启动会竞争 DDL,
  届时必须 mode off + 独立迁移 Job,或按回顾表触发 advisory lock。
  migrationsFolder 相对路径按装配清单目录(ctx.baseUrl)解析,启动与 cwd 无关,
  仓库装配在 qualy.yml 显式声明 `../../db/migrations`。
- **codegen 自动化**:手动 `pnpm gen` 是踩过的 footgun(fresh clone CI 曾因 typecheck
  前置缺 gen 断链)。dev/typecheck/test 现在前置 gen(build 原本就有 --all),
  plugin:add 收尾自动 regen;写前比对使无变更时零写入,重复执行代价 ~1-2s。
  CI 的独立 gen 步骤随之删除(typecheck 自带)。

## 缓建(记录触发条件,条件未发生前禁止预防性重建)

| 机制                                               | 触发条件                                                                                                                                                                   |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| @qualy/tooling 包(qualy bin/CLI)                   | 第四类 codegen 能力落地(如 rbac.permissions 权限码生成)、插件出现私有 codegen 需求、或 CLI 需在本仓库之外使用                                                              |
| AssemblyGraph / CodegenRegistry(贡献-任务双层模型) | 同上——审计自己的实施顺序也把 registry 排在第四条真实能力之后                                                                                                               |
| Vite adapter / plugins.gen 虚拟模块                | 物理 gen 文件造成真实构建摩擦(如 watch 竞态、fresh clone 解析失败复发)                                                                                                     |
| gen watcher(dev 期间自动重生成)                    | 第一次要求不重启 dev 进程热启用「启动时 disabled 且贡献 contract/client」的插件;届时先评估更简单的 dev 用 gen --all(shipped 超集 + manifest 决定可见性),不一定需要 watcher |
| 迁移 mode 'verify'(校验不执行)                     | 应用容器无 DDL 权限的生产部署真实出现                                                                                                                                      |
| 插件自带 migration 序列                            | 出现需要独立发版的外部插件生态(需要版本 DAG/拓扑排序/多 ledger,见审计第七节)                                                                                               |

## 永久禁令(审计与既有纪律一致)

- 应用运行时进程禁止执行 drizzle-kit generate、禁止写 .gen.ts(生产容器可能只读;
  rename 歧义无法无人值守;生成物必须经审查提交)。
- codegen 不进 cordis core(contract/组件/schema 是 Qualy 应用约定,不是框架概念)。
- 不按 active 集合动态增删数据库对象(停用不改变 schema 聚合,不变式测试守护)。
- 共享输出文件单一 owner:插件声明贡献,聚合器拥有 contracts.gen/plugins.gen。

## 发布不满一天的版本(2026-12-24)

pnpm 默认不装发布不满 24 小时的版本,用来避开刚被投毒的包。但直接运行 `pnpm install` 时,它会把 catalog 里写明的
新版本自动加进 `pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude`,不提示就放行。这段豁免不要提交:等满一天后它就
没有用处;确实急着升级,先核对来源再在本地临时保留。核对方法是读
`https://registry.npmjs.org/-/npm/v1/attestations/<包>@<版本>`,确认由官方仓库的对应提交构建,并且其中的 sha512
与锁文件一致。

## TypeScript 7(2026-08-11 换装,已实测)

`pnpm typecheck` 从 ~34s 降到 ~9s(12 个 program 全量,root program 单独由 9.5s 降到 2.4s),
12 个 program 的类型判定与 6.0.3 完全一致(逐个跑过,零差异)。换装的代价与解法:

- **原生 `tsc` 没有 JS 编译器 API**。包里只剩 `lib/version.cjs` 与 `typescript/unstable/*`,
  `createProgram` / `createCompilerHost` 不复存在。唯一的消费方是组件引用检查器
  (tools/quality/check-client-components.ts),改成:把断言文件写进插件自己的
  `src/client/`(client tsconfig 的 include 本来就覆盖它)→ 跑一次 `tsc -p <client>`
  → 只读回落在该文件上的诊断 → finally 删除。文件名进 .gitignore,只有被 kill 的运行会留下。
  **2026-12-24 起不再需要**:TypeScript 7.1 有了正式接口(`typescript/sync`、`typescript/ast`、
  `typescript/fs`),断言文件只放在编译器的内存里,一个进程问完所有插件,3.6 秒降到 0.4 秒。
- **Effect 语言服务换成 `@effect/tsgo`**(tsgo 超集,内嵌固定版本 tsgo + Effect LS)。
  `prepare` 由 `effect-language-service patch` 换成 `effect-tsgo patch --typescript --no-oxlint`,
  换的是 `@typescript/typescript-<平台>` 里的原生二进制,`tsc --version` 显示
  `7.0.2+effect-tsgo.<版本>`。tsconfig 里的插件名不变。
  0.47.0(2026-09-30,随 Effect rc.118):oxlint 集成改为显式 `--oxlint` 才选中,`--no-oxlint` 不再存在;
  而帮助里写着「已弃用、按包版本选替换」的 `--force` 却是必填,不带就 `Missing required flag: --force`
  (带或不带 `--no-oxlint` 都一样,实测)。`prepare` 因此是 `effect-tsgo patch --typescript --force`。
- **注释抑制的写法变了**:规则名不带 `effect/` 前缀,且 `-next-line` 是字面下一行。
  旧写法静默失效(实测:带前缀的 `effect/floatingEffect:off` 完全不生效,不报错也不抑制)。
  仓库里三处抑制:两处改成不需要抑制的写法(负面类型断言改为正面类型断言;
  `Effect.fail<unknown>` 让失败通道说实话),一处改用新语法。
- **诊断变严了**:新版规则集在旧代码上找出 1 个 error + 1 个 warning(都是真的),
  外加 51 条 suggestion。suggestion 经 `includeSuggestionsInTsc: false` 挡在 tsc 输出之外——
  它们是编辑器建议,不是门禁判定。
- **版本天花板是上游发布**:`@effect/tsgo` 的平台二进制包按版本单独发布,
  wrapper 声明了 optionalDependencies 不等于二进制已上传(0.36.4 发布当天,
  各平台包 404 了约两小时)。升级前先确认 `@effect/tsgo-<平台>@<版本>` 真的能装上。

## 测试与类型检查提速(2026-08-11,逐条实测)

`pnpm test` 15.8s → **8.9s**,`pnpm typecheck` 8.5s → **3.6s**(热)。三个改动,按收益排序:

1. **测试跑在一个不做持久化的独立 Postgres 上**(`fsync=off`、`synchronous_commit=off`、
   `full_page_writes=off`):一次全量 15.8s → 10.5s,测试 CPU 时间 155s → 72s。
   一次运行要建、删约 150 个数据库,那些操作**无论 synchronous_commit 怎么设都要刷数据文件**
   ——实测只关 synchronous_commit 收益为零(15.9s),收益全部来自 fsync。
   但不 fsync 的集群崩溃后可能起不来(不是丢最近几笔,是起不来),所以它是**另一个容器**
   (compose 的 `postgres-test`,5433,tmpfs 无卷),开发库照旧持久化;
   testkit 认 `QUALY_TEST_DATABASE_URL`,没有就退回 `DATABASE_URL`——少一个容器只是慢,不是坏。
   CI 只有一个库且活不过一个 job,直接在安装后 `alter system` + `pg_reload_conf()`
   (三项都是 sighup 级,service 容器不接 command)。
   **vitest 不读 .env**:这一个变量由 vitest.config.ts 单独挑出来注入,
   整份 .env 灌进测试进程会让装配门禁看见它们本来就不该有的 DATABASE_URL 与清单覆盖(实测三条红)。
2. **tsc 带上 `--incremental` 与各自的 `tsBuildInfoFile`**(写在 node_modules/.cache 下,
   派生物、机器本地、随 install 消失):plugin-isolation 门禁 6.5s → 1.3s,
   `pnpm typecheck` 8.5s → 3.6s。实测注入一个类型错误,热运行照报不误——缓存按文件版本
   失效,不会给出假绿。CI 永远是冷的,不受影响。
3. **仓库遍历统一到 tools/lib/walk.ts**:六个门禁各写了一份 `walk`,规则已经漂移。
   诊断门禁会在 `apps/server/.effect-diagnostics-*` 里写临时 fixture 再删掉,
   有的 walk 在「列出目录」与「读文件」之间撞上删除,以 ENOENT 在无关门禁里偶发红——
   两次。现在只有一条规则:node_modules 与点开头目录不是源码。

4. **前端查询的重试策略写明白**:TanStack 默认失败重试 3 次、退避 1+2+4 秒,而本项目每个区块
   在失败时都会渲染错误与「重试」按钮——那七秒只是把读者本来立刻就能看到的消息藏在转圈后面,
   服务器给的 4xx/领域错误第三次也不会改口。现在只对「没有 `_tag` 的错误」(即连接层失败)
   重试一次。浏览器套件 14.2s → 12.5s,其中一条用例从 7.0s 降到 0.4s。

**排查过的死路**(别再重来):`create database ... template` 本身很便宜(并发 10 个时每个
18ms),`strategy = file_copy` 反而慢 4 倍;`--pool=threads` 无差别;`--no-isolate` 省 CPU
(75s → 52s)但墙钟只快 1.4s,而它把文件间的模块隔离也一起关掉了,不值。
瓶颈从来不是并行度——是**单个最慢文件**决定墙钟(现在是 assembly.test.ts 的 7.2s)。
(当时的结论只对当时的规模成立,2026-12-19 套件涨到 CI 上 Node 与浏览器各约 9 分钟后改判,见「CI 分片」。)
浏览器套件那边 `browser.isolate=false` 与 `browser.fileParallelism` 都不动分毫,
剩下的 12s 基本是 Chromium 启动与四个文件各自经 Vite 加载整张模块图。

## workspace 依赖环:确有其事,判为不修(2026-08-30)

pnpm 安装时警告两组 cyclic workspace dependencies。实查(Tarjan SCC,全仓两张图):

- **dependencies + devDependencies 图**:两个强连通分量——{assessment, assessment-evidence}
  与 {audit, auth, auth-local, org, rbac, ui-registry, web-runtime}。
- **纯 dependencies(生产)图**:一个分量 {auth, org, ui-registry, web-runtime},
  即 pnpm 没说全——生产图本身就有环,不只是测试装配的 dev 边。

逐边核对,**全部是活边且各有领域理由**:auth ↔ org(站位不变量判定单源在 auth 的
placementLegal、org 改类型前要问 usersBlockingOrgType;反向是 auth 的实体闭包并入
org 的 Tenant——AGENTS.md 明文的跨插件取表方式);auth ↔ ui-registry(manifest 是按
principal 的授权投影,要 session-contract;auth 用 Ui.page 声明页面);web-runtime ↔
ui-registry(统一 API runtime 拉 manifest 契约;页面组件用 useApi)。这是「双核心
互相纠缠」的架构形状,不是失误。

**为什么不修**:本仓库的运行模型里这个环没有可观察代价——workspace 是符号链接,
不需要安装拓扑序;所有包零 build/prepare 脚本(strip-types 直跑),pnpm 警告所指的
「生命周期脚本顺序不定」落在空集上;模块级(叶子子路径互指)并不构成运行时 TDZ 环,
从未炸过;typecheck 是逐工程 tsc --noEmit,无 project-references 拓扑要求。断环需要
把 session-contract 从 auth 挪进独立契约包一类的手术,而没有任何已发生的问题为它背书
——按数据层冻结规则的元规则,不做预防性建设。

**触发条件**(出现任一即必须先断环再做那件事):①引入 per-package 增量构建编排
(turbo/nx/project references build);②把任一 workspace 包发布到 npm;③生产源码
真实出现循环 import 的 TDZ 报错。

## Oxc:oxfmt 与 oxlint(2026-09-24 接入,逐条实测)

**为什么接**:CI 有 typecheck、测试与几十个架构门禁,但没有格式检查,也没有通用 lint;源码里散着约 35 条 `eslint-disable` 注释,没有执行器,是死文本。oxlint 补的正是中间这层(React hooks 依赖、可疑写法、未用代码),不替代任何既有门禁。不引 ESLint(慢,且 typescript-eslint 依赖本仓库已没有的 JS 编译器 API);不换 Biome(另一套类型推断,现有 disable 注释要全改写)。

**oxfmt 取代 Prettier**:`oxfmt --migrate=prettier` 生成的配置与原 `.prettierrc`/`.prettierignore` 一致,并带上 `sortPackageJson: false`。首轮重排约 300 个文件(Prettier 本身积累的漂移 + 长联合类型改前导 `|` 的风格差异),单独一个 commit 并登记进 `.git-blame-ignore-revs`。实测:`directory-import/src/server/service.ts` 的链式调用从 Prettier 形态出发要两轮才收敛,之后稳定;当时导入的 Aegis 与 oRPC 整份上游手册沿用 Prettier 的 Markdown 打印逻辑且不幂等，因此未纳入格式化，后来也已从当前文档树删除。**Prettier 仍在 catalog**:`apps/sandbox-authoring` 的公式编辑器语言服务在运行时用它格式化文档,不是遗留。

**公式 SDK 照常格式化**:`packages/core/formula/src` 与 `packages/core/value-schema/src` 的源码被原样打包进每个公式产物,首轮重排让 `formula-compiler` 的 golden 失败(产物少 14 字节)。起初把这两处排除在格式化之外,随后改判:已发布版本存的是各自的产物字节,沙箱只对存下的产物校验哈希,`runtime-compatibility.ts` 也刻意不比对工具链来源,所以 SDK 字节变化只影响「同一源码重新编译得到同一产物」这一点;golden 的规则本就是「有意修改 SDK 或工具链的 commit 里重算,并在 STATUS 写明原因」。纯类型层面的改动(删断言、删未用 import)不进产物,golden 不动。

**oxlint 配置的取舍**(`categories.correctness = error`,另开的见 `.oxlintrc.json`):

| 规则                                                                  | 处理                                     | 依据                                                                                                                                        |
| --------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `no-unused-vars`                                                      | error,`ignoreRestSiblings`、`_` 前缀忽略 | 首轮 206 条,多为未用 import;`{ [k]: gone, ...rest }` 是剔除键的惯用法                                                                       |
| `react-hooks/exhaustive-deps`                                         | error(仅浏览器侧 override)               | 10 条:5 条是 `?? []` / `?? {}` 每次渲染新建导致 memo 失效,已修;2 条稳定句柄补进依赖;2 条有意,带理由抑制                                     |
| `react-hooks/rules-of-hooks`                                          | error,仅浏览器侧                         | 放到服务端会把 Layer / sink 的 `.use` 误报成 hook                                                                                           |
| `unicorn/no-useless-spread`                                           | off                                      | 5 条里 4 条是遍历时修改集合前必须的复制                                                                                                     |
| `vitest/valid-title` 等                                               | off                                      | 看不懂 `it(check.name, check.run)` 契约套件与 `expect(v, message)`                                                                          |
| `require-yield`                                                       | off                                      | `Effect.gen` / `Effect.fn` 不 yield 是正常写法,Effect 诊断另管                                                                              |
| `no-irregular-whitespace`                                             | error,跳过注释                           | 注释里引用界面上真实的全角空格                                                                                                              |
| `typescript/switch-exhaustiveness-check`                              | error,`default` 算穷举                   | 12 条全部带有意的 `default`                                                                                                                 |
| `typescript/require-array-sort-compare`                               | error,忽略字符串数组                     | 其余改成与默认序等价的比较器(`database` 的 `dependsOn` 进 lock,顺序不能变)                                                                  |
| `typescript/no-floating-promises`                                     | error,测试也开                           | 479 条测试里 `render()`/`mount()`/`page.viewport()`/`unmount()` 未 await,是实际竞态,已全部 await;源码 14 处是有意不等的缓存失效,写成 `void` |
| `typescript/no-unnecessary-type-assertion`                            | error                                    | 首轮自动修复 379 条,其中 5 条是误报(防字面量放宽、断言成更宽类型),自动修复后 typecheck 失败,已恢复并带理由抑制                              |
| `typescript/unbound-method`、`no-base-to-string`、`no-misused-spread` | off                                      | 分别是方法语法声明的接口、有意的 `String(unknown)`、按码点计数的展开                                                                        |

**两条路径**:`pnpm lint` 不看类型(约 0.5 秒);`pnpm lint:types` 开类型感知规则(原为 tsgolint,本机 16 秒、峰值约 4.7 GB;2026-12-19 起跑在 tsrs 上,约 6 秒、1.2 GB,见 [tsrs 复评](tsrs-evaluation-2026-12.md)),失效 disable 注释只在这一路报——类型感知规则的抑制注释在快路径上必然显得「失效」。CI 新增 `static` job(无数据库,与其他 job 并行):`format:check → lint → typecheck → lint:types`,`typecheck` 从主 job 挪到这里。

## 覆盖率:V8 + Codecov,只展示不门禁(2026-09-30 接入)

- **口径**:分母写死在 `tools/quality/coverage-scope.ts`——`apps/*/src` 与各正式包 `src` 下全部 ts/tsx,只排除类型声明与
  testkit。显式 include 让没有任何测试加载的文件以 0% 出现,而不是从报告里消失。数字的含义是「node 与 Chromium 套件触达了
  多少」,不是「测了多少」:以子进程或容器运行的代码(smoke 启动的 server、两个沙箱)留在分母里、基本不计数,V8 只看得见测试进程。
- **命令**:`pnpm test:coverage`(报告在 `coverage/node`)、`pnpm test:browser:coverage`(`coverage/browser`,只有 Chromium;
  WebKit 不是 V8,不测)。浏览器配置的 root 是 apps/web,include 必须是绝对路径:写 `../../packages/...` 实测只统计到 5 个文件。
  lcov 以仓库根为 `projectRoot`,两份报告对同一文件给出同一路径。
- **CI**:就在 ci.yml 原有的那一次测试里收集——`node` 各分片跑 `pnpm test:coverage --shard`、`browser` 各分片跑
  `pnpm test:browser:coverage --shard`,各自上传,由 Codecov 按提交合并,不另跑一遍(分片见下方「CI 分片」)。起初写成独立的 `coverage.yml`(main 的 ci 成功后经 `workflow_run` 把两套测试整个重跑),同一天撤掉:
  为多一份数据付出一整次重跑,而开着覆盖率的全量在本机与不开时结果一致,插桩不构成门禁风险。上传 `continue-on-error`,
  Codecov 收不下(服务故障、fork 来的 PR 拿不到 OIDC)只记 warning,不影响 `release-eligible`;不设阈值。上传走 OIDC(job 级
  `id-token: write`),不存任何 Codecov token;`codecov.yml` 让状态只作参考、不发 PR 评论。
- **首次测量**(2026-09-30,本机,Effect rc.118):按文件取两份较高者合并(真实并集的下界)行 78.0%、分支 72.3%,
  1121 个文件、48,488 行、47 个文件完全未触达;服务端与共享 78.3% / 74.7%,前端 81.4% / 72.6%,以进程运行的宿主 26.6%。
  开覆盖率的代价:node 套件 120 → 147 s,浏览器套件 231 → 243 s。
- **以后再议**:PR 上给 informational 的 patch 覆盖率(需要 PR 也跑覆盖率);阈值只考虑「不明显倒退」,不写死百分比。

## 镜像漏洞扫描:Trivy,只报告(2026-09-30)

- ci.yml 的 `image` 在三个发布镜像构建完后各扫一次(`aquasecurity/trivy-action`,按提交 SHA 固定到 v0.36.0 的 `ed142fd0…`:
  tag 能被挪动,这个 action 的 tag 今年被篡改过),只要**有修复版本的 HIGH / CRITICAL**,SARIF 以 `trivy-<镜像>` 分类传进代码扫描
  (仓库 Security 页)。扫描与上传都 `continue-on-error`、`exit-code: 0`:发现项由人分诊,不让 CI 变红;扫描器或上传故障也不。
  第一轮看过发现项再定策略(例如「CRITICAL 且有修复」才拦),在那之前不进 `release-eligible`。
- 第一轮(run 36636245348,`ff0721c00`)的高危与严重,待用户分诊:server 镜像的 fast-xml-parser 4.5.0(CVE-2026-25896 严重,
  -26278 / -33036 高危)——cos-js-sdk-v5 的依赖,浏览器上传驱动的,随插件依赖装进镜像但服务端不执行,与 Dependabot 那几条同源、上游仍固定;
  两个沙箱镜像的 alpine OpenSSL 3.5.7-r0(CVE-2026-14456,libssl3 / libcrypto3)——要换基础镜像 digest(release-inputs 门禁要求各处一致);
  authoring 沙箱的 brace-expansion 5.0.7(CVE-2026-14257,ReDoS)。两个沙箱都无网络。首轮 SARIF 忘了 `limit-severities-for-sarif`,
  中低危也进了代码扫描,已补上。
- **分诊(2026-09-30,用户授权代为裁决)**:
  - **修掉的**:npm、npx、corepack、yarn 随 node 基础镜像而来,只在构建阶段用,三个最终镜像都删掉(tar、ip-address、brace-expansion、
    undici 那几条都在 npm 自己的依赖树里);`check-release-image.ts` 断言 server 镜像里没有它们。
  - **Node 24.21.0**:它的两个基础镜像修掉了 alpine OpenSSL 与 bookworm PCRE2(本地 Trivy 实扫)。第一次升级时 release smoke 在
    「被拒的升级」之后第一次 fetch 必定失败(`UND_ERR_SOCKET` `other side closed`),先退回过一次(`a96ac2d41`)。复现与归因:
    24.21.0 内置的 undici 7.29.1 把空闲 keep-alive 连接的校验从 `setTimeout(0)` 改到 `setImmediate`,改变了时序;上游早有
    「fetch may try to use a closed connection」这个未关闭的竞态。smoke 的写法正好给它造了触发条件——请求之间用 `spawnSync`
    跑部署脚本,事件循环被阻塞的几秒里服务端(`Keep-Alive: timeout=5`)关掉了池里的空闲连接,循环一恢复就在它上面发请求。
    最小复现(对着本机部署:三次 fetch 读完 body → `spawnSync('sleep', ['7'])` → 再 fetch,20 轮):24.20.0 失败 0 次,24.21.0 失败 8 次;
    **不读完 body 反而只失败 1/10**(没读完的连接不回池,下一次只好新建)。所以不是「只看状态码」本身出错,而是池里的空闲连接跨过了阻塞。
    修法在 harness(`release-smoke.ts` 的 `probe`):每个请求用 `node:http` 的 `agent: false` 独占一条连接、读完 body,smoke 只检验部署,
    不再经过任何连接池;同一复现改用它后 24.21.0 为 0/20,整套 smoke 在 24.21.0 客户端下通过,于是重新升级。
    服务端:auth 的对外请求(CAS / GitHub / OIDC,`outbound.ts`)每次新建 undici `Agent`、读完即关,不经全局连接池;仍用全局 `fetch`
    的只有 Turnstile 校验、两处远程导入这类,正常运行时事件循环不会阻塞到跨过对端空闲超时,不改,也不加通用重试。
  - **原先有期限地接受、现已随升级修掉**:沙箱 alpine 的 OpenSSL(CVE-2026-14456,QUIC 内存增长)与 server bookworm 的 PCRE2(三条)——node 用自带的
    OpenSSL 与 V8 正则,系统库只给 apk / grep 这类工具用,沙箱还无网络;随 Node 24.21.0 的基础镜像清掉。
  - **dismiss(won't fix,理由写在告警上)**:authoring 沙箱里 TypeScript 7 原生 tsc 编进去的 Go 标准库十条(tsc 在无网络沙箱里当编译器跑,
    net/http、tls、xml、template、asn1 都不经手外部输入,等 TypeScript 用新 Go 重新构建);server 的 fast-xml-parser 三条(见上一条,
    服务端从不加载 cos-js-sdk-v5,浏览器里用的是它 webpack 内联的那份,1.10.1 已是最新)。
- CodeQL 早已是仓库的默认设置(javascript-typescript 与 actions 两种分析,每次推送都跑),不另写 workflow。

## Node 26(2026-12-19 换装)

26 于 2026-10 进入 LTS,从 24.22.2 换到 26.15.1。版本仍只在 `mise.toml` 写一处,工作流、三个 Dockerfile 的摘要、
`sandbox-uds-gate.ts` 的镜像都跟着改,`release-inputs.test.ts` 保证它们一致。CI 没有改用 mise:`setup-node` 加这条测试已经够,
不为省一次替换在发布流水线里多引入一个第三方 action。

- **corepack 不再随 Node 发布**(25 起)。三个 Dockerfile 原先 `RUN corepack enable`,换镜像后构建直接 `corepack: not found`。
  改为先 `npm install --global corepack@0.37.0` 再 enable,pnpm 版本照旧取 `package.json#packageManager`;
  最终镜像删 npm / corepack 的那一步不变,`check-release-image.ts` 仍断言它们不在。CI 用 `pnpm/action-setup`,不受影响。
- **`@types/node` 26**:`webcrypto.BufferSource` 移到全局 `NodeJS.BufferSource`,且只收非共享的 `ArrayBuffer` 视图,
  EdgeOne 的 WebCrypto 适配把字节工具的返回值标成 `Uint8Array<ArrayBuffer>`;`process.disconnect` 变成可选成员,三处改为 `?.()`。
- 运行时行为没有需要改代码的地方:全量 Node 测试、Chromium 与 WebKit 浏览器测试、沙箱 UDS 门禁都在 26.15.1 上通过;
  本机 linux/arm64 的 `release:build --check` 与整套 `release-smoke`(迁移、蓝绿升级、回滚、备份恢复)也通过。
  在 Apple 芯片上构建 linux/amd64 再 `--check`,docker 会把平台不符的警告混进每条探测的输出,检查成片失败,这是本机的假象,
  要么构建 `--platform linux/arm64`,要么以 CI 的 amd64 结果为准。
  注意本机的 agent shell 不触发 mise 的目录钩子,要用 `mise exec --` 才拿到 `mise.toml` 固定的版本。

## CI 分片(2026-12-19 改判)

8 月的结论「瓶颈不是并行度」是在 Node 套件十几秒时得出的。到 12 月,两套测试在 CI 上已各占一个 4 核 runner 约 9 分钟,
整次 CI 约 14 分钟,主任务里 Node 测试后面还串着构建和发布冒烟。

**测量**(Node 26.15.1、Effect 4.2.1):

| 套件                 | 文件 | 各文件耗时之和 | 墙钟  | 实际并行度 |
| -------------------- | ---- | -------------- | ----- | ---------- |
| Node,CI 带覆盖率     | 486  | 953 s          | 518 s | 约 1.8     |
| Chromium,CI 带覆盖率 | 153  | 1186 s         | 560 s | 约 2.1     |
| Node,本机 12 核      | 489  | 1083 s         | 137 s | 约 7.9     |
| Chromium,本机 12 核  | 153  | —              | 91 s  | —          |

本机 Node 全量 user+sys 共约 857 CPU 秒,CI runner 更慢且只有 4 核,所以 CI 上这两套是 CPU 受限:加 runner 近似线性见效,
单个最慢文件(Node 约 40 s、浏览器约 100 s)离墙钟还远。数据库也不是瓶颈:建库走模板拷贝,一次完整服务栈(ORM、连接池、
通知监听)约 125–150 ms,按约 500 次调用估算只占 assessment 套件 CPU 时间的两三成。

**做法**:

- ci.yml 的 `node` 与 `browser` 各拆成 3 个 matrix 分片,`fail-fast: false`;每个 Node 分片自带 postgres 与 mailpit。
  原 `ci` 任务只留装配锁、迁移门禁、构建与生产启动冒烟,改名 `build`,与测试分片并行。时区复核起初放在浏览器第 1 片,那一片因此最长,后移到 `dev-web`。
  第一轮整次 CI 从约 14 分钟降到 6 分 55 秒。
- **分片怎么切**:Vitest 自带的 `--shard` 按路径哈希等分文件数,本机测得 3 片的 Node 负载为 485/288/310 s。先改按源文件字节数
  贪心装箱,本机模拟 330/408/345 s,但 CI 第一轮实测是 178/173/282 s:启动编译器、沙箱或整套服务的文件(plugin-isolation、
  sandbox-share、socket-protocol、sandbox engine)开销在子进程里,字节数看不出来,恰好落在同一片。现在
  `tools/quality/weighted-shards.ts` 按 `tools/quality/test-weights.json` 里 CI 测得的每文件耗时装箱,再给每个文件加一份固定
  开销(Node 0.8 s、浏览器 1.8 s,由未分片时 CI 汇总行里非用例时间均摊得出;不加时一片会分到 294 个小文件、另两片各 97 个)。
  表里没有的新文件按同一套件「秒/字节」估算,表过期只会变得不均,不会出错。
- **耗时表怎么更新**:每个分片把 Vitest JSON 报告传成 `test-timings-*` artifact(保留 14 天);
  `gh run download <run> -p 'test-timings-*'` 后 `node tools/quality/test-weights.ts <各 test-report.json>` 重写表。
  不必每次提交都更新,明显不均时刷新一次即可。
- **非测试任务**:`dev-web`(Node API 与 Bun 开发渲染器)不需要生产构建,从 `build` 拆成独立任务(原占 `build` 的 141/353 s);
  `image` 只构建、检查与扫描镜像,发布冒烟(117 s)拆到 `release-smoke`,在自己的 runner 上再构建一遍:公开仓库的 runner
  不计费,用一次重复构建换掉关键路径上的扫描(约 56 s)。`image` 的构建脚本只用 node 内置模块,不再 `pnpm install`。
  `tools/release/build-images.ts` 把三个镜像改为同时构建、日志逐行带镜像名(原先主镜像约 140 s 后两个沙箱镜像再串行约 37 s)。
- **第二轮实测**(按 CI 报告重写耗时表之前):整次 6 分 09 秒;Node 分片测试步骤 252/165/246 s,浏览器 228(+26 时区)/157/187 s,
  `build` 207 s、`dev-web` 211 s、`image` 258 s、`release-smoke` 248 s。首版耗时表混用了 CI 日志与本机数据,随后用 CI 的
  `test-timings-*` 报告重写。
- **为什么是 4 片**:每个分片有约 60–90 s 的固定准备(服务容器、Node、pnpm、Chromium),测试部分按片数摊薄,所以片数只该
  加到测试分片不再是最长一条为止。第三轮(CI 报告重写耗时表、时区复核移出、镜像并行构建后)整次 5 分 50 秒:Node 3 片
  302/282/325 s、浏览器 257/273/249 s,已经均衡;`image` 249 s、`build` 226 s、`dev-web` 260 s,`release-smoke` 在 248–331 s
  之间随 runner 浮动(同一份串行构建在两台 runner 上分别是 132 s 与 184 s)。测试分片仍是最常见的最长一条,于是各加到 4 片,
  按测试部分摊薄估算 Node 约 250 s、浏览器约 210 s;再往上加,关键路径就落到镜像两条和 `dev-web` 上,只多烧准备时间。
  任务数 15,加上 CodeQL 也在账户的并发上限之内。`release-smoke` 不再重复 `--check`(`image` 已检查同一份镜像)。
- **Postgres 健康检查**:原先 `interval: 10s`,冒烟里数据库每起一次(首次启动、seed 前后的两次重建、restore)`up --wait` 都要
  等到 10 s 那一拍,四次合计约 30 s。生产服务器 Docker Engine 29.10.1(2026-12-19 查),支持 `start_interval`,于是
  `deploy/compose.yaml`、开发 compose 三个集群、CI 与 release 的 service 统一为启动期每秒探测、`start_period: 60s`、
  之后每 10 s。探测改走 TCP(`-h 127.0.0.1`):镜像首次初始化时先起一个只监听 socket 的临时服务器再重启,走 socket 的探测会
  把临时服务器报成健康;本机用全新集群实测,第一次成功探测落在正式服务器起来之后,`up --wait` 1.7 s 返回。
  代价:compose 把健康检查算进容器配置,改动后下一次 `up` 会重建数据库容器(实测出现 Recreate)。上线后第一次 upgrade.sh
  会在旧颜色服务时重启一次数据库,几秒,与 `query-stats.sh enable` 那次重启同类;之后不再发生。颜色就绪轮询同时由 2 s 改 1 s。
- **镜像层缓存不做**(同日评估):三个 Dockerfile 都先 `COPY . .` 再装依赖,每个提交都会让安装层失效,跨 runner 的缓存
  只能命中基础镜像和 corepack(约 5 s)。要命中安装层得先改成 `pnpm fetch` 只依赖 lockfile,能省主镜像关键路径约 15–20 s;
  但 GHA 缓存要求 docker-container 驱动,三个镜像(约 1.7 GB)得再 `--load` 回本机 docker,`mode=max` 还要导出 2 GB 的
  开发安装层,省下的时间基本被导出与加载抵消,还会挤占 10 GB 的仓库缓存配额。主镜像真正的耗时在 web 构建(CI 上 76.6 s:
  消息编译 7.7 s、vite 五个阶段约 50 s、stage 与检查约 9 s,其中 StyleX transform 在 SSR 分析阶段占 8.7 s),要提速应从
  web 构建本身入手,与 `build` 任务的 `pnpm build` 同一件事。
- 本机不受影响:不带 `--shard` 时分片器不参与。
- **本机全量**(同日,M2 Max 8 性能核 + 4 能效核,逐项顺序跑):format 与 lint 0.5 s、typecheck 6.7 s、lint:types 5.6 s、
  Node 128 s、Chromium 90 s、WebKit 8.6 s、build 28 s,合计约 4 分半。Node 与 Chromium 两套同时跑(各自默认并行度)
  两次墙钟 180 / 177 s,比顺序的 218 s 快约 18%,但第二次有两条按墙钟设上限的 Node 用例超限
  (`deploy-launcher` 的 30 s 超时、`sandbox-share` 的「只耗一个截止时间」4 s 上限),顺序跑时从未出现。CPU 已是瓶颈,
  同时跑只是把空闲填满并挤慢计时敏感的用例,`test:all` 保持顺序。
- **两个只在本机全量里出现的浏览器偶发失败**(同日查清):批次列表高度过渡用例在 `EasedHeight` 的 ResizeObserver
  写下起始高度之前就换上了卡片(失败时读到 inline height 为空、transition 规则已在),从 `auto` 出发不产生过渡,
  测试改为先等测得的高度;`review-deferred` 拦截了窗口上的全部 `fetch`,而 StyleX 开发运行时在别的文件编译出新规则时
  用同一个 `fetch` 拉样式表(`{ cache: 'no-store' }`),被算成第二个离开请求,改为只应答离开请求、其余放行。
  修改前本机 Chromium 全量 4 次有 2 次失败,修改后 4 次全过且无重试。

**测试内的成本**(同日):单个 Node 用例常见 0.3–1 s,不是磁盘 IO。recognition.test.ts 单独跑 11.8 s:测试进程 CPU 约 3.5 s
(其余时间空闲等数据库),Postgres 容器 CPU 3.4 s,31 个用例共发 12177 条语句(每例约 390 条),服务端解析/绑定/执行合计约
2.5 s,剩下是逐条往返的延迟。每次 `run()` 重建服务栈要同步一遍权限目录(每次约 55 条语句),assessment 的公共 harness 改为
每个临时库保留一个运行时后,该文件降到 7.5 s;全量 Node 墙钟 137 → 132.5 s、CPU 857 → 830 s,收益主要在单文件里的等待,
全量时那部分本来就被其他文件重叠了。其余约 20 个文件各自写了同样的按次重建,收益同理有限,未改。
