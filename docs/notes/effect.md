# effect(v4)实查笔记

## Schema 对多余对象键的行为(2026-08-31,rc.111)

`Schema.decodeUnknownEffect(schema)(value, options)` 的 `ParseOptions.onExcessProperty`
默认 `"ignore"`(未声明的键**静默剥除**),`"error"` 才失败,另有 `"preserve"`。
依据:repos/effect/packages/effect/src/SchemaAST.ts:445(文档)与 :484(类型),
:2229-2243(实现:仅当 `"error"`/`"preserve"` 时逐键比对 index)。

因此任何「未知键必须 fail closed」的持久化 envelope(如计分方案的 `planShape`,
`scoring/read-plan.ts`)必须显式传 `{ onExcessProperty: 'error' }`,不能依赖默认行为。
该 option 作用于整棵 decode 树的每个 TypeLiteral;`Schema.Unknown` 位置(config、
schema 体)不做对象结构解析,不受影响——恰好实现「envelope 严格、owner 语言自治」。
仓库先例:database/web/storage 的 config loader 已用 `onExcessProperty: 'error'`。

## 空 Struct 对多余键不报错(2026-09-17,rc.115)

`Schema.decodeUnknownEffect(Schema.Struct({}))(value, { onExcessProperty: 'error' })` 对
`{ migrationsFolder: 'x' }` **Success**;同一 option 下 `Schema.Struct({ a: Schema.optional(Schema.String) })`
才 Failure(node -e 实查)。多余键的比对只在 TypeLiteral 的 `fallback` parser 里做
(repos/effect/packages/effect/src/SchemaAST.ts:2905-2925,`onExcessPropertyError` 分支),
一个没有任何 property/index signature 的 TypeLiteral 走的不是这条路,于是「任意对象」都通过。

后果:`decodePluginConfig(Schema.Struct({}), block)` 不能表达「这个插件不读任何清单配置」——
它会把整块静默放行,正是该 helper 要防的失败。database 插件的 `server/config.ts` 因此在 decode 之后
自己检查 `Object.keys(block)` 非空即拒绝并指路。其他想声明「零配置」的插件照此办理,不要依赖空 Struct。

## 4.2.1 → 4.2.2(2026-12-24)

依据是 `repos/effect`(tag `effect@4.2.2`)与 `packages/effect/CHANGELOG.md` 的 4.2.2 一节。没有需要改代码才能通过的变化:

- **`LanguageModel.layerProviderTransformer`**(#11845):在应答解码之前处理提供方的请求与应答,上游明确把
  「解码失败时仍能看到用量」作为用途。模型网关的计费改用它,见 [effect-ai.md](effect-ai.md#网关如何取得解码失败时的用量)。
  源码注释写 `@since 4.3.0`,实际已随 4.2.2 的 npm 包发布。`AiErrorReason` 因此多一个 `RequestRejectedError`,
  只在自己的 transformer 拒绝请求时出现,网关不用它:预算与开通在请求之前检查,有各自的错误类型。
- 与本仓库有关的修正:并发的 `Effect.all`/`Effect.forEach` 在启动途中失败时会等被中断的 fiber 清理完(#12054);
  `HttpApiBuilder` 对单一 payload 保留逐字段的校验错误(#11757);省略可选的对象查询参数不再要求它的字段(#11982)。
- OTLP 导出的异常事件多带错误 `reason` 的标签(`effect.error.reason`,#12199)。它只是类型名;导出内容不含参数值
  仍由 `packages/plugins/infra/database/tests/tracing.test.ts` 检查。

## 4.0.6 → 4.2.1(2026-12-19)

4.0.7、4.1.0 至 4.1.7、4.2.0、4.2.1 一次升级,`@effect/tsgo` 从 0.59.0 同步到 0.78.0。依据是 `repos/effect`
(tag `effect@4.2.1`)与 `packages/effect/CHANGELOG.md` 这一段:

- **`HttpRouter.serve` 总是自建路由器**(#10149):它在 fork 出的 memo map 里以 `fresh: [layer]` 重建
  `HttpRouter.layer`,不再复用外层已建好的。`apps/server/src/runtime.ts` 的 in-process 渲染路径是照着 `serve`
  手写的,同样加上 `fresh: [HttpRouter.layer]`,与 loopback 路径保持同一语义。
- **`@effect/tsgo` 的指令改名**:`effectSucceedWithVoid` 改为 `effectSucceedWithUndefined`,旧名的
  `@effect-diagnostics` 指令会报「directive has no effect」(`packages/contracts/rbac/tests/ports.test.ts`)。
  Effect suggestion 由 629 条变为 632 条,规则分布不变,不影响退出码。
- 其余破坏面本仓库不涉及:`effect/Crypto` 拆成 `effect/crypto/*` 且不再随运行时 `*Services` 提供、`Yaml.parse`
  改为 YAML 1.2 并返回 `Result`、`RpcServer.layerProtocolStdio` 改为函数、`OtlpMetrics` 无单位指标不再带
  `_ratio` 后缀(`git grep` 均无使用)。
- 上面 `fromWeb` 对同名 `Set-Cookie` 只留最后一条的行为在 4.2.1 未变(`HttpServerResponse.ts` 的 `fromWeb`)。
- typecheck、lint、lint:types、全量 Node(3734)、Chromium(2023)与 WebKit(46)通过。首轮 Node 有 16 个
  30 s 超时、Chromium 有 1 个过渡动画轮询超时,都出现在机器满载时;单独重跑与整套重跑均通过。

## rc.118 → 4.0.4(2026-10-15)

4.0.0 正式版发布后连同 4.0.1 至 4.0.4 一次升级,`@effect/tsgo` 同步到 0.52.0。依据是 `repos/effect`
(tag `effect@4.0.4`)与这五个版本的发布说明:

- **HttpApi client 方法变成按 `responseMode` 泛型**(`src/http-api/HttpApiClient.ts` 的 `Client.Method`):
  `decoded-only`(默认)返回解码值,`response-only` 返回原始响应,`decoded-and-response` 返回二者。调用处
  不传参数时类型正确;但从方法类型上推导(`ReturnType`、`infer`)会把模式放宽为三者之一,首次 typecheck
  报 3587 个错误。本产品从不传 `responseMode`,所以在所有浏览器 client 共经的边界
  `packages/web/runtime/src/data/api.ts` 的 `ClientOf` 上把每个方法收窄为只解码的签名(去掉 `responseMode`
  参数,成功通道去掉上游 `Client.Response` 的另两种形状;错误与服务通道上游只在 `response-only` 下收窄,
  原样沿用),不在 47 处调用方各自套辅助类型。`QueryUtils` 去掉 `Client` 约束:泛型 api 的 client 是延迟
  求值的映射类型,约束看不进去,逐方法由 `Bound` 判定。
- **`api-kit/src/error-codes.ts` 用的三个内部导出**仍在(`node -e` 实查 `collectSentinels`、
  `getConstructorDescriptor`、`getErrorSchemas` 均为函数),`tools/tests/error-codes.test.ts` 通过。
- 其余破坏面本仓库不涉及:`Schema.brand`/`fromBrand`、`partition`/`separate` 返回顺序对调、
  `Crypto.randomUUIDv4/v7` 改为函数(`git grep` 均无使用)。`Effect.race` 系列改为中断落败方(5 个文件使用),
  属于修正。
- format、lint、typecheck、lint:types、数据库四项检查、全量 Node、Chromium、WebKit 与构建门禁均通过。

## rc.115 → rc.118(2026-09-30)

实查过的破坏面与本仓库的对应处理,依据是 `repos/effect`(tag `effect@4.0.0-rc.118`)与 changelog:

- **模块路径**:`effect/unstable/*` 整体移到 `effect/*`,旧导出删除;`httpapi` 另改名 `http-api`。
  本仓库 122 个源文件机械替换(`effect/unstable/httpapi` → `effect/http-api`,其余去掉 `unstable/`),
  注释里指向上游源码的路径同步改为 `repos/effect/packages/effect/src/<模块>/…`(上游 `src/unstable/` 已不存在;
  注释里的行号是旧版本的,读时以当前源码为准)。
- **`Scope.close` 只收 `Scope.Closeable`**:13 处测试与 database testkit 把会被关闭的 scope 声明成了
  `Scope.Scope`,值本来就来自 `Scope.make()`,收窄声明即可。
- **`HttpRouter.serve` 用分叉的 MemoMap**(`src/http/HttpRouter.ts` serve;`Layer.CurrentMemoMap.forkOrCreate`,
  `src/Layer.ts` `MemoMapImpl.get` 先查本表再查 parent):外面已建好的 layer 复用,serve 里**首次**建的 layer
  私有。apps/server 的运行时图同时给启动屏障与 serve,只建一次靠的是屏障先建(`server.pipe(Layer.provide(booted))`)。
  `apps/server/tests/runtime-memo.test.ts` 按同一形状计数;把顺序反过来(先建 serve)即建两次、测试失败(实测)。
- **`HttpServer.address`** 变成 `NetAddress.SocketAddress`(`src/net/NetAddress.ts`:`InetAddressV4` /
  `InetAddressV6` 带 `port`,`UnixPathAddress`),不再有 `TcpAddress` 标签。生产代码没有读它。
- 顺带确认(非本次变化):`HttpRouter.add` 的处理函数在**请求时**才从上下文取服务,`Layer.provide` 给路由 layer
  的依赖不进请求上下文,会 `Service not found`;插件的 handler 在构建期取服务并捕获,不受影响。
- 全量 node 套件 403 个文件 3049 条通过,含 effect-source-policy 点名的两条承重测试(OTLP span 改名、
  数据库追踪与事务传播)和冻结 OpenAPI 的全量比对,均未改动。

## rc.118 API 错误装配检查的内部辅助导出(2026-10-01)

- 实查 `node -e "import('effect/SchemaAST').then(m=>console.log(Object.keys(m).filter(x=>/entinel|onstruct/.test(x))))"`
  得到 `collectSentinels`, `getConstructorDescriptor`, `withConstructorDefault`;`effect/http-api/HttpApiEndpoint`
  实际导出 `getErrorSchemas`。前两项与后一项均在源码标 `@internal`,发布的 `.d.ts` 去掉了这些声明。
- 实读 `repos/effect/packages/effect/src/SchemaAST.ts` 的 collectSentinels/getConstructorDescriptor,
  `repos/effect/packages/effect/src/http-api/HttpApiEndpoint.ts` 的 getErrorSchemas:
  HttpApi response encoding 保留 TaggedError 类的 constructor descriptor;middleware 错误也须按 endpoint 收集。
- 适配仅放在 `packages/core/api-kit/src/error-codes.ts` 的装配边界,不把内部 API 暴露给插件。
  `tools/tests/error-codes.test.ts` 真正走 response encoding,断言同一类跨 endpoint 可复用、不同类同码必拒绝,
  同时检查实际 selected assembly。升级 Effect 时必须随这些测试核对内部导出。

## `HttpServerResponse.fromWeb` 对同名 Set-Cookie 只保留最后一条(2026-11-07,4.0.6)

`HttpServerResponse.fromWeb(response)` 把 Web `Response` 的 `Set-Cookie` 用 `headers.getSetCookie()`
逐条取出后交给 `Cookies.fromSetCookie`(repos/effect/packages/effect/src/http/HttpServerResponse.ts:1519),
后者经 `fromIterable` 按 cookie **名字**建记录(repos/effect/packages/effect/src/http/Cookies.ts:206、:191)。
不同名字的多条 `Set-Cookie` 会逐条保留;同一个名字的多条(例如同名、不同 `Path`)只剩最后一条,
其余静默丢失。

实测:`tools/quality/rsc-acceptance.ts` 在 Effect http server 里返回
`probe_a=1; Path=/`、`probe_b=2; Path=/; HttpOnly`、`probe_a=3; Path=/elsewhere` 三条,
浏览器侧只收到 `probe_a=3; Path=/elsewhere` 和 `probe_b=2; Path=/; HttpOnly`。

后果:宿主用 `fromWeb` 挂载服务端渲染 handler 时,handler 不能依赖同名多条 `Set-Cookie`。现在 RSC handler
只转发会话 cookie 的清除指令(`apps/web/src/rsc/session-clearing.ts`),一个请求只出示一个会话 cookie 名,
所以不受影响。如果以后确实需要同名多作用域,宿主要绕过 `fromWeb`,直接写原始头。
