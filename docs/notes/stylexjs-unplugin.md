# @stylexjs/unplugin 实查记录

版本:0.19.2(catalog)。UI 平台迁移(docs/archive/designs/primereact-ui-migration.md)M0 接入时实查;
0.19.1、0.19.2 升级时分别按下面「0.19.1 复核」「0.19.2 复核」重新核对了 patch。

## 行为确认(以安装产物为准)

- Vite 适配器从 `@stylexjs/unplugin/vite` 取 default export;选项类型 `UserOptions = StyleXOptions & {...}`,
  所以 `dev` / `runtimeInjection` 来自 babel-plugin 选项,`useCSSLayers` / `devMode` 是 unplugin 自己的。
- `treeshakeCompensation` 在 vite/rollup/rolldown 下**默认已开**(`lib/es/core.mjs`),不必显式设置。
- `@stylex;` CSS 入口标记只属于 PostCSS 插件路径(Next.js);unplugin 路径完全不识别它——
  production build 在 `generateBundle` 里把聚合 CSS 直接追加进 bundle 已有的第一个 CSS asset
  (可用 `cssInjectionTarget` 指定),没有 CSS asset 才落 `assets/stylex.css` 兜底。app.css 无需任何标记。
- dev(`devMode: 'full'`,默认):`transformIndexHtml` 自动注入 `/@id/virtual:stylex:runtime` 脚本与
  `/virtual:stylex.css` 链接;runtime 脚本 fetch CSS 端点并注入 `<style>`,监听 `stylex:css-update` 热更。
  vitest browser 页面不经 index.html,测试需自行 `import('virtual:stylex:runtime')`
  (见 apps/web/tests/stylex-probe.browser.test.tsx)。
- 插件自动发现依赖 `@stylexjs/stylex` 的已装包并把它们从 `optimizeDeps` 排除,workspace symlink 源码
  因此走正常 transform,monorepo 下无需 `externalPackages`。

## 上游缺陷与本仓库 patch

`lib/{es/,}vite.js` 的 `configureServer` 每 150ms 轮询共享 CSS 版本号推送热更事件,timer 只在
`server.httpServer` 的 `close` 事件里清除,且**未 `unref`**。vitest browser 场景该事件不触发,
timer 压住事件循环:每次 `pnpm test:browser` 结束都挂 10 秒后被 vitest 强制关闭并打
"close timed out / something prevents the main process from exiting" 告警(已实测:去掉插件即干净退出)。

patch(当时为 `patches/@stylexjs__unplugin@0.19.1.patch`,pnpm 的版本化命名)在 setInterval 后补一行
`interval.unref?.()`,两个构建产物(esm/cjs)各一处。0.19.2 上游已修(PR #1846),这一组已从 patch 移除,
见「0.19.2 复核」。

同一份 patch 的第二组 hunk(2026-09-13,断点常量接入时实查):`defineConsts` 的消费方编译成
`var(--<constKey>){…}` 占位规则,由 `processStylexRules` 在**聚合**时用常量模块自己的规则
(`constKey` / `constVal`)替换成真正的 `@media …`。production build 在 `generateBundle` 里一次性
聚合全部模块,没问题;dev(含 vitest browser)在**每个模块 transform 之后**都重新生成整张样式表,
消费方常常先于常量模块被 transform,此时占位规则解析不到,lightningcss 对 `var(--x){…}` 报
`Invalid empty selector`,整张表 500,Vite 错误遮罩盖住页面——浏览器套件里表现为对话框"找不到"、
点击超时,一整批用例连锁失败(已实测:去掉常量导入即恢复)。

hunk 给 `processCollectedRulesToCSS` 加了 `unresolvedConstants: 'skip' | 'throw'`(缺省 `throw`),
`collectCss(mode)` 透传:**只有 dev 的 CSS 端点**(`vite.mjs` / `vite.js` 里 `DEV_CSS_PATH` 那条
middleware)传 `'skip'`,引用了尚未收集的常量的规则暂时排除,常量模块到达后下一次聚合自然补上;
`generateBundle` / `writeBundle`(vite 与 rollup 适配器)走缺省 `'throw'`——build 期还有常量没解析到
就抛错点名 `--<key>`,而不是让一条 `@media` 规则在线上悄悄消失、门禁却全绿。esm/cjs 各一处。
护栏:`tools/tests/stylex-unplugin-patch.test.ts` 直接往共享规则表里放一条引用不存在常量的规则,
断言 build 语义抛错、dev 语义跳过、定义到齐后写出真正的 at-rule。

2026-12-31 补上嵌套的情形。一条规则可以站在两个常量里面(手机断点之内再按页面自身的宽度排布),原先只看开头第一个:
外层已收集、内层未收集时照样写出去,仍是 `Invalid empty selector`。本机整套浏览器用例因此有两轮从某个文件起全部点击超时。
现在凡是占着 at-rule 位置的 `var(--key){` 都要有定义,缺一个就排除(dev)或抛错(build)。

这是绕上游缺陷的临时方案,不是最终修法:它靠 `/var\(--([^)]+)\)\s*\{/g` 从**生成结果字符串**猜"这是一条
未解析的常量引用"——只看 `ltr`、`known` 只说明定义规则出现过、
rule metadata 结构一变就失效;而且 dev 下的"跳过"会把真正的解析 bug 也暂时变成"CSS 消失"。
上游正确的修法应在规则收集 / 依赖层:transform 时记下"规则 A 依赖常量 X",X 未到就标 pending,
定义 X 的模块 transform 后解析 pending 规则再重生成样式表,而不是事后解析字符串。
移除条件:上游在依赖层处理常量的收集顺序(或改为 transform 期内联)并升级到含修复的版本。

## 0.19.1 复核(2026-09-18 升级时,以发布产物为准)

`npm pack` 取 0.19.0 与 0.19.1 的实际发布内容逐文件 diff,**整个版本只改了一件事**:新增
`INDEX_CSS_RE` / `STYLE_CSS_RE` 两个正则(`/(^|\/)index(-[\w-]{8,})?\.css$/i` 与 style 同款),
把「带 hash 的 index-<hash>.css / style-<hash>.css 也算入口样式表」推广到 vite / rollup /
esbuild / webpack 四个适配器。lib 全树共 58 行增删,`vite.d.ts` 与 `core.d.ts` 一字未改。

据此逐项核对两组 patch:

- **常量组仍需保留**。0.19.1 的 `processCollectedRulesToCSS` 与 0.19.0 逐字相同,全树 `grep constKey`
  零命中——上游没有在任何层处理常量收集顺序。撤销条件不变。
- **timer 组仍需保留**。`lib/vite.js` 的 `setInterval(..., 150)` 仍只在 `httpServer` 的 `close` 里
  `clearInterval`,全树 `grep unref` 零命中。撤销条件不变。
- 新 patch 是同样 10 个 hunk 在 0.19.1 源码上重做(`pnpm patch` 生成),没有保留任何已进上游的内容——
  因为一个都没进上游。

**`cssInjectionTarget` 仍然必须保留**,而且 0.19.1 的新正则救不了本仓库:产物样式表叫
`assets/s-<hash>.css`,既不匹配 `index(-hash)?.css` 也不匹配 `style(-hash)?.css`,仍然落到
「bundle 里第一个 CSS asset」的兜底。实测(升级后去掉该选项跑一次 production build):
1508 条 StyleX 原子规则**全部**进了 lazy 表 `a-<hash>.css`,shell 表 `s-<hash>.css` 里一条都没有——
即外壳裸奔。装回该选项后落点正确(shell 1508 / lazy 0)。

**ESM/CJS 类型 workaround 仍然必须保留**。包没有 `type: module`,`exports['./vite']` 的
`types` 仍是同一份 CJS 风味 `vite.d.ts`,而 `import` 指向真正的 `lib/es/vite.mjs`。实测把
`apps/web/vite.config.ts` 改回 `import stylexUnplugin from '@stylexjs/unplugin/vite'` 后
`pnpm typecheck` 报 `TS2349: This expression is not callable`,所以保留 `import * as` + cast。

## 条件键的实查边界(2026-08-28,编译产物验证)

`stylex.create` 的条件键支持范围比想象宽,但结论一律以**编译出的 CSS** 为准,不以文档为准。

- **`:has()` 可用**。`':has(> svg)'`、`':has([data-slot="alert-action"])'` 都正常编译,选择器形如
  `.x888gsh:has( > svg){grid-template-columns:auto 1fr}`(注意 `(` 后有一个空格,写 grep 时会踩)。
  自定义属性也可以按 `:has()` 分支取值,于是「父元素知道、子元素问不到」的情形有了不引入 JS 的解法:
  父元素条件性地写 `--q-alert-title-column`,子元素读它。alert 的图标栅格与 table 的复选框列
  就是这样从 theme.css 迁进组件的。
- **`null` 不是「解除」而是「不生成这条声明」**。`maxWidth: { default: '20rem', [WIDE]: null }` 在宽屏
  下仍然是 20rem——因为宽屏分支根本没有声明,默认那条继续生效。要在某个条件下取消上限,必须显式
  写 `'none'`。(alert-dialog 的窄屏上限踩过:宽屏本该 448,实测 320。)
- 已确认的其他条件键:同元素属性选择器、`:not()`、伪元素读宿主状态、`@media`。**取值相同的条件会被
  合并成一条规则**,所以源码顺序不构成优先级,互斥判据要写成互斥的。

判断一条规则能不能进组件,只有一个标准:**它作用的元素是不是这个组件自己渲染的**。
`:has()` 把「自身盒子里有什么」变成可问的,但后代选择器仍然不可表达——
`[data-slot='alert'] > svg` 这类指向调用方所写元素的规则,只能留在 theme.css。

## 开发 CSS 重复聚合与请求并发(2026-10-02)

实读 0.19.1 已安装的 `lib/es/core.mjs`、`vite.mjs`、`consts.mjs` 与对应 CJS:
CSS middleware 每次请求都重新合并全部规则、processStylexRules、Lightning CSS;
运行时每条 css-update 消息都立即 fetch,没有并发限制,多个响应还可能逆序覆盖样式。
路由首次加载的一批组件会持续增长 shared.version,同时触发多次 CSS 更新。

现有版本化补丁增加两项开发态优化:

- `collectCss({ unresolvedConstants: 'skip' })` 按 shared.version 缓存结果。
  transform 增删规则已有 version 增量;buildStart 清缓存。启用 devPersistToDisk 时不缓存,
  因为磁盘可能被另一进程改写。生产严格收集始终重算,不复用跳过常量的开发结果。
- Vite 虚拟运行时合并60ms内的更新信号,只允许一个请求在途;在途收到更新则在结束后取最新表。
  dispose 清定时器并阻止未完成响应重新写入样式;vite:afterUpdate保留180ms等待。
  不改轮询频率,不预加载全部业务页,不改变生产 CSS 落点。

测量边界:8,000条合成原子规则,修改前每次聚合约13–32ms;修改后首次生成后七次读取
均小于1ms。实际浏览器请求还包含服务端编译排队,不能等同于纯CSS聚合耗时。
探针没有真实业务后端或用户会话,不能把它写成真人路由点击提速百分比。
回归 `tools/tests/stylex-unplugin-patch.test.ts` 覆盖版本复用/增删/常量到达/生产严格路径,
以及突发更新、单请求在途、最终样式与dispose。移除条件:上游具备等效版本缓存与请求合并后升级。

## 客户端导航首次进入页面的样式空窗（2026-12-18）

用户在开发环境录了一份 Chrome trace（批次设置、权限、成绩、题目、阶段、术语库等页面依次首次进入）。之前的首绘探测只覆盖整页文档请求，这份 trace 是客户端导航，看到了此前没有采到的现象：

- 每次首次进入，页面模块到达、React 提交并完成布局后，`/virtual:stylex.css?t=…` 才重新请求；样式表到达后紧接着一次全量重排（dirty 与 total 相同，例如 650/650、1688/1688）。
- 页面内容布局到全量重排之间相隔 75–293 ms，期间合成器出了 9–35 帧，即用户看到的"布局跳动"。
- 样式表随首次访问逐步变大（124 KB → 142 KB），说明新页面的规则确实是后补的；已经访问过的公式库页没有重新请求，也没有重排。
- 延迟来自更新链路本身：服务端每 150 ms 轮询一次规则版本再推送，运行时再合并 60 ms，然后才取表。前端改动后开发服务重启，规则池只剩已转换过的模块，于是"部分页面第一次进入"必然命中这段空窗。

补丁新增三项（esm/cjs 各一处）：

- CSS 端点回写 `X-Stylex-Version`，即聚合时的规则版本。
- 运行时记录已应用版本，并在 `globalThis.__stylexDevSheet.ready(version)` 上提供等待：版本已覆盖则立即返回；否则立刻取表（不经 60 ms 合并），直到应用的表版本不低于该值。取表失败、运行时被 dispose 或 1.5 s 超时都会放行，样式端点出问题时不会卡住页面。
- 开发服务器上 client 环境的模块转换后若带有规则，在末尾追加 `await __stylexReady(<转换时的版本>)`（来自新虚拟模块 `virtual:stylex:ready`）。模块到达浏览器前已经转换完成，其规则必然在此后的表中；依赖它的路由要等模块求值结束才渲染，所以第一帧就带样式。服务端环境和生产构建不追加。运行时尚未启动时（本仓库在水合后的 effect 里才加载它，见 `apps/web/src/rsc/html-document.tsx`），`__stylexReady` 直接返回，首个文档仍由页面自己的 stylesheet link 负责。

验证：`tools/tests/stylex-unplugin-patch.test.ts` 覆盖等待、旧版本表不放行、失败/超时/dispose 放行、无版本头视为最新、client 与 server 环境的转换差异和端点版本头；`apps/web/tests/stylex-probe.browser.test.tsx` 在真实 Chromium 与 Vite 开发服务器上，先装好运行时，再动态导入一个只在此处使用的带样式模块，导入完成的同一时刻读取计算样式。旧补丁下该用例两次运行中一次得到 `rgb(0, 0, 0)`（规则未到），新补丁下两次都通过。旧补丁那次通过，说明该探针对旧行为不是每次都能抓到。

代价：开发环境下所有带规则的浏览器模块都变成含顶层 await 的异步模块，首次进入新页面会多等一次取表（trace 中单次 11–197 ms），换来不再先画无样式的一帧。移除条件：上游提供等效的"模块求值前样式就绪"机制，或开发态改为随模块注入样式。

## 0.19.2 复核(2026-12-19 升级时,以发布产物为准)

`npm pack` 取 0.19.1 与 0.19.2 的 unplugin、stylex、babel-plugin 发布内容逐文件 diff,并对照 0.19.2 release notes。
unplugin 本身只有四处变化:定时器 `unref`(#1846)、`@stylexjs/stylex` 之外的 `importSources` 不再挤掉内置来源
(#1849)、模块去掉 StyleX 引用后清掉其已收集规则(#2016)、运行时接管样式时改为禁用 `link.sheet` 而不改
`<link>` 属性(#1892)。据此逐项核对:

- **timer 组移除**。上游与本仓库补的是同一行,patch 已不含 `unref`。
- **常量组仍需保留**。`processCollectedRulesToCSS` 与 0.19.1 相同,开发态收集顺序仍未在依赖层处理;
  babel-plugin 的 #1872(常量值按原文插入)与 #1989(常量 at-rule 的排序)不改变「消费方先于常量模块」的问题。
- **开发 CSS 缓存与请求合并仍需保留**。上游运行时仍是每条更新消息立即取表,无并发限制。
- **模块求值前等待样式就绪仍需保留**。上游没有等效机制。
- **`cssInjectionTarget` 与 ESM/CJS 类型写法仍需保留**。`INDEX_CSS_RE` / `STYLE_CSS_RE` 与 `exports` 均未变。

新 patch(`patches/@stylexjs__unplugin@0.19.2.patch`)由旧 patch 在 0.19.2 上重放得到:除 `unref` 所在块外全部直接套上,
该块里的 `virtual:stylex:ready` 解析与加载两处手工补回。`tools/tests/stylex-unplugin-patch.test.ts` 9 项、
`apps/web/tests/stylex-probe.browser.test.tsx` 2 项通过。

产物对照:升级前后各做一次 `build:rsc`,6 个 CSS 产物(1 个 shell、5 个 lazy)逐字节相同,文件名哈希一致。
release notes 中可能改变层叠的两项(#1752 自定义属性规则进入 `@layer`、#1989 常量 at-rule 排序)在本仓库样式上
没有产生差异。

## 生产构建里的 StyleX 耗时(2026-12-19)

`pnpm build` 的五个阶段(plugin-rsc:扫描 rsc、扫描 ssr、构建 rsc、构建 client、构建 ssr)都过 StyleX 的 transform。
CI 上 `[2/5]` 扫描阶段 12.8 s,其中 StyleX 8.7 s;本机(M2 Max)同一阶段 6.2 s,StyleX 4.5 s。

- **扫描阶段不编译**:plugin-rsc 在两个扫描构建里用 `rsc:scan-strip`(enforce post)把每个模块削成只剩 import,
  StyleX 的输出整份丢弃,规则也会在之后真正写出的构建里重新收集。`apps/web/vite.rsc.config.ts` 的包装层按
  `getPluginApi(config)?.manager.isScanBuild`(plugin-rsc 导出的 experimental API,`isScanBuild` 是 manager 的公开字段)
  在扫描期直接返回。
- **构建期原生过滤**:transform 对每个 JS 模块都从 Rust 侧调进 JS(客户端构建 10654 次)。构建时给 hook 加
  `filter.code`(`['"](?:@stylexjs/)?stylex['"]`,是插件自身 import 判定的超集),由 bundler 先筛,只剩 356 次。
  dev 不加:刚删掉 StyleX import 的模块仍要进插件,规则才会撤下(上游 #2016)。
- 实测(本机,各两次取均值):`pnpm build` 26.4 s → 跳过扫描 21.9 s → 再加过滤 20.3 s;`[2/5]` 6.2 → 1.7 s。
  客户端阶段 StyleX 4.4 → 4.1 s:剩下的是那 356 个文件自身的 Babel(每个约 12 ms),过滤省下的只是跨界调用。
- 产物对照:改动前后各构建一次,`dist-rsc` 840 个文件把代码块哈希与 release id(每次构建随机生成)归一后逐字节相同。
- 没做的:client 与 ssr 两个写出构建对同一批客户端组件各跑一遍 Babel,按 (id, code) 缓存能再省约 3 s,但命中时
  跳过插件 handler 就绕过了它的规则收集,正确性要靠插件内部的全局规则表在构建间不清空,不值得为这几秒依赖它。
