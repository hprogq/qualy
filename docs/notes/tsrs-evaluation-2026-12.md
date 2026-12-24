# tsrs 复评(2026-12-19)

测量在本地分支 `spike/tsrs-check` 上做(起点 `e2c3ace6`,不推送)。上一轮评估见分支 `spike/ci-cost` 的
`docs/notes/tsrs-local-evaluation.md`(2026-10-22)。

**结论:这一轮的两个阻塞都解除了,值得在正式门禁上换装。** 同日已换装,见文末「换装」。
`@effect/tsgo` 0.78 给 tsrs 打了 Effect 补丁,Effect 诊断进入 tsrs 本身,不必再靠 oxlint 另跑一轮补;
类型感知 lint 也能跑在同一个 tsrs 上。上轮多出的 5 条 lint 错误,已在 main 上随 oxlint 1.98 的规则一并修掉。

## 环境

Apple M2 Max、macOS arm64,Node 26.15.1,pnpm 12.30.1。基线是现行的 TS 7.0.2(由 `@effect/tsgo` 打补丁)与
oxlint-tsgolint 7.0.2009;候选是 `effect-tsgo tsrs`(`7.1.1-rc+effect-tsgo.0.78.0`,即 tsrs 7.1.0-rc.3)与
`effect-tsgo --tsrs-lint oxlint`。两边都把 `@effect/tsgo` 升到 0.78.0,Effect 规则版本一致。
`typecheck.ts` 与 `check-client-components.ts` 只加了 `QUALY_TSC` 和缓存目录两个环境变量,工程发现、并发、组件检查不变。

## 正确性

- 全仓类型检查:两边退出 0,按「文件、行、列、级别、代码」去重的诊断集合完全相同(305 条,含 Effect suggestion)。
- 探针(根工程,临时文件,事后删除):普通类型错误、`floatingEffect`、`promiseInEffectSuccess` 两边都拒绝;
  `floatingEffect:off` 指令与正常 Effect 程序两边都通过。失败时 tsc 退出 1、tsrs 退出 2,门禁只看非零。
- 类型感知 lint:干净的仓库两边都退出 0;一份故意违反 9 条规则的探针,两边报出同样的 10 处错误、同样退出 1
  (`no-floating-promises`、`no-misused-promises` ×2、`no-unnecessary-type-assertion`、`restrict-template-expressions`、
  `return-await`、`await-thenable`、`require-array-sort-compare`、`switch-exhaustiveness-check`、`unicorn/no-unnecessary-await`)。
- `@effect/tsgo` 0.59 → 0.78 只需改一处:`effectSucceedWithVoid` 改名为 `effectSucceedWithUndefined`,旧名的指令会报
  「directive has no effect」并让检查失败(`packages/contracts/rbac/tests/ports.test.ts`)。

## 耗时(三轮中位数,交替顺序)

完整 `typecheck.ts`(43 个工程加组件引用检查),括号内为 `time -l` 的最大常驻内存:

| 场景         |              tsc |             tsrs |
| ------------ | ---------------: | ---------------: |
| 冷缓存       | 43.9 s(4.41 GiB) | 11.4 s(0.98 GiB) |
| 无修改       |  6.2 s(0.76 GiB) |  6.7 s(0.30 GiB) |
| 改客户端实现 | 10.6 s(1.45 GiB) |  7.1 s(0.43 GiB) |
| 改共享契约   | 30.4 s(3.23 GiB) |  8.2 s(0.67 GiB) |

类型感知 lint(oxlint 1.97,不含消息生成):tsgolint 24.1 s(约 5.2–6.1 GiB),tsrs 5.1 s(1.18 GiB)。

无修改时 tsrs 略慢,应是每个工程都经 `effect-tsgo` 的 node 启动器再起二进制,43 次的固定开销;其余场景都明显更快。
两项合计,冷缓存约 68 s → 16.5 s,改共享契约约 54 s → 13 s。CI 上 typecheck 194 s、lint:types 80 s 的比例
推不出确切秒数,没有在 Linux runner 上测。

## 换装前的阻塞与处理

- `@effect/tsgo` 0.78 只支持 oxlint 1.96/1.97 与 tsrs 7.1.0-rc.1/rc.3;main 已在 oxlint 1.98。上游 0.78.1–0.78.3
  已加入 1.98 支持,但 2026-12-18 的发布任务失败,npm 上仍只有 0.78.0。换装时把 oxlint 退回 1.97
  (失去 1.98 新增的 `no-meaningless-void-operator`,现有代码已按它清理过)。
- tsrs 仍是 7.1 rc,补丁版二进制由 `@effect/tsgo` 按平台分发(darwin-arm64 约 106 MB),不支持 musl;CI 是 glibc 不受影响。
- 组件检查在编译器起不来时返回空列表、当作通过,这是上轮记下的旧缺陷,已在换装前修掉(`c9e73f05`)。
- 编辑器语言服务、公式编译器(TS6 API)、沙箱里的 tsc 都不在本次范围,不随之改动。

## Vite+

没有试装。收益几乎都来自 tsrs,而 tsrs 不经 Vite+ 也能直接用;`vp check` 仍没有前置钩子,
消息生成和组件引用检查还得留在它外面,迁移等于多一层入口却不少一个脚本。

## 换装(2026-12-19)

- `tools/quality/type-engine.ts` 固定 tsrs 版本(`7.1.0-rc.3`)与 `effect-tsgo` 启动器。`typecheck.ts` 与组件检查用
  `effect-tsgo tsrs@<版本>`,`pnpm lint:types` 经 `tools/quality/lint-types.ts` 跑
  `effect-tsgo --tsrs-lint=<版本> oxlint --type-aware`。版本写死而不是交给 `@effect/tsgo` 挑最新,升级依赖时编译器
  不会悄悄变;升 `@effect/tsgo` 时同步核对它支持的 tsrs 与 oxlint。
- `oxlint-tsgolint` 移除,oxlint 固定在 1.97.0。编辑器(`js/ts.tsdk`)、公式编译器与沙箱仍用 `prepare` 打补丁的
  TS 7.0.2 tsc。
- 构建信息改放 `qualy-typecheck-tsrs`、`qualy-components-tsrs`,不与 tsc 写下的混用。
- 换装后实测(Effect 4.2.1):冷缓存 typecheck 14.2 s、峰值 1.0 GiB;lint:types 5.9 s、1.2 GiB。Effect
  suggestion 仍为 632 条。探针:类型错误与 `floatingEffect` 让 typecheck 退出非零;`no-floating-promises` 与
  `require-array-sort-compare` 让 lint:types 退出 1;改名一个被引用的导出,组件检查报出该引用。
- 等 `@effect/tsgo` 支持 oxlint 1.98 的版本上 npm 后,把 oxlint 升回最新,并评估 tsrs 新 rc 与 TS 7.1.2。

## 升级(2026-12-24)

- TypeScript 7.1.2、`@effect/tsgo` 0.79.0、tsrs 7.1.0(正式版)、oxlint 1.98.0。`@effect/tsgo` 0.79.0 还不支持
  oxlint 1.99,所以停在 1.98。全仓零新增诊断;类型错误、`floatingEffect`、`no-floating-promises`、
  `no-misused-promises`、`await-thenable`、`restrict-template-expressions`、`require-array-sort-compare` 的探针仍然失败。
- 冷缓存 typecheck 14.2 s → 8.8 s,无修改 4.7 s,峰值 1.0 GiB;lint:types 5.9 s → 2.5 s。typecheck 的一部分来自
  组件检查改用 TypeScript 7.1 的接口(3.6 s → 0.4 s)。
- `typescript6` 移除:它最后的用处是解析源码的一个门禁测试,`typescript/ast` 已经够用。
- 试过让一个编译器进程依次检查「每个插件单独编译」的 35 个程序:12.4 s,比现在的多进程加增量缓存(9.5 s)慢,没有改。
