# Browser Public Surface(最小披露政策)

设计来源 `docs/archive/designs/browser-plugin-refactor.md` §2.2 / §39 / §112 / §117。本文记录**当前仓库真实成立**的形状和守卫它的测试，不作为后续阶段计划。

## 一句话

> Browser 知道产品语义,Server 知道装配语义。

浏览器需要什么才能完成产品行为,就给什么;「这个页面由哪个包实现」「这套装配启用了哪些插件」
不在其中。

## 这不是安全机制

身份认证、授权、租户隔离、资源授权、限流、Origin/CSRF 检查、输入校验、审计**全部仍在服务端**,
一条都不许换成「浏览器看不见就不会做」。最小披露只回答另一个问题:在安全边界已经成立的前提下,
公开面上还留着多少没人需要的实现信息。

同理,它也不限制运维诊断。服务端日志照常写插件 id、provider、module、trace id、装配哈希;
限制的只是 **public wire、public HTML、public assets、browser console** 四处。

## 浏览器可以知道

```text
当前用户能访问哪些页面、页面路径与产品 ID
某次请求失败了,以及稳定的公开错误码
某个页面组件崩溃了
当前运行的是哪个 opaque release
X-Qualy-Request-Id(与服务端日志对账的唯一把手)
完成上传或上报所必需的公开/临时数据
```

这已经足够从「浏览器出事」走到「RUM → release → source map → requestId → 服务端日志 → trace」。

## 浏览器不应该知道

```text
哪个 npm package 实现了某个页面
本次装配安装/启用了哪些插件,依赖图长什么样
layout 由谁提供
某个组件对应哪个源码文件
被停用插件有什么功能
readiness 失败的是哪个基础设施
服务端内部的 capability / provider 名
resolutionHash、数据库/模块/源码实现细节
```

## 当前各公开面的形状

| 公开面                           | 现在的形状                                                                                                       | 守卫                                                                                                   |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `GET /api/app/manifest`          | 只有产品身份:page id / path / layout contract / slot key + item id                                               | ui-registry effect-manifest.test「names product surfaces and never what implements them」(三种 viewer) |
| `GET /api/auth/login-methods`    | `{code, type, name, mode}`,renderer 按 `type` 找                                                                 | effect-sign-in.test / effect-api.test                                                                  |
| `GET /__qualy/release`           | `{schema: 2, releaseId}`                                                                                         | release-contract.test / release-vite.test / effect-web.test / apps/web release.browser.test / smoke    |
| `GET /__qualy/pages`             | 导航通向的页面,每行一页:地址、权限摘要、Flight、要读取的接口名与参数、`/assets/` 哈希文件名;只答读者能打开的页面 | contracts/ui pages-ahead.test、web/rsc ahead.test、rsc-acceptance「the pages ahead」                   |
| `GET /health/ready` 失败         | `{_tag: "NotReady"}`,503                                                                                         | apps/server/tests/effect-shell.test「readiness with a probe that fails」                               |
| `/api/docs`、`/api/openapi.json` | 生产默认 404(`QUALY_API_DOCS=public` 才开)                                                                       | apps/server/tests/api-docs.test + smoke                                                                |
| API 错误                         | `{_tag, 公开字段}`,诊断只进 header 与日志                                                                        | tools/tests/error-codes.test、effect-error-shape.test                                                  |
| 409 拒绝(协议/装配/release)      | header 说哪一种,body 只有 `_tag`;不含协议窗口、不含任何 hash                                                     | apps/server/tests/serve-middleware.test、smoke 的旧 tab 矩阵                                           |
| 浏览器 console / RUM 上报        | surface 地址(`page:assessment/review`),不含模块路径                                                              | apps/web/tests/rum.browser.test「the seams the runtime reports at」                                    |
| `GET /api/app/observability`     | `{schema: 2, config}`——是否上报与上报设置;**不说 provider 是谁**                                                 | rum provider.test「what the browser is told」、rum.browser.test、smoke                                 |
| public 文件名                    | `e-/c-/w-/a-` + 内容哈希,不含任何源文件名                                                                        | check-public-web                                                                                       |
| public HTML                      | 只有产品描述,不宣告架构                                                                                          | check-public-web                                                                                       |
| SourceMap、surface→模块映射      | 生成 → 留在构建产物 → **不进 release store**                                                                     | check-staged-web、release-store.test                                                                   |

## 进入系统时先经过的页面

清单中的 `first` 是一个页面标识，表示这位读者有事项需要先答复。新打开的页面由服务器转到该页，并带上原来的地址；已经打开的页面不受影响。登记的方法和使用中的处理见[协议与授权](agreements.md)。

## 浏览器按 surface 寻址

这是本轮最关键的一处结构改动。浏览器拿到的是**产品身份**,解析出的是渲染器:

```text
manifest: { id: "assessment/batches", path, layout: "workspace-shell/v1" }
browser:  pageComponents["assessment/batches"]      → import(...) → 组件
```

四个地址空间各一张表(page id / layout contract / slot key + item id / login driver type),
由 collector 从描述器直接生成并逐个查重(build 拒绝重复认领,不依赖 server 先启动)。
`ClientComponentRef`(`./client/X.tsx`)仍在,但**只活在构建期**。
它由包导出子路径和导出名组成,导出名默认为 `default`;几个 surface 可以指向同一模块的不同导出
(`Ui.react('./client/shells', 'AppShell')`),collector 为它们生成同一个动态 import,打包器只看到一个入口。
默认布局插件用这种方式让四个应用布局共用一个模块,它们本来就总在启动时一起加载。
布局声明还可以列出它渲染的槽位(`Ui.layout({ ..., slots: [token, ...] })`),collector 生成 `layoutSlots` 表,
`RuntimeLoader` 在 manifest 到达时对当前页面所用布局的这些槽位、取 manifest 里该用户可见的条目开始预取,不等待它们。

页面声明可以写明两件事,manifest 随页面下发:

- `object: { type, param }`:它是关于哪个对象的,`param` 是路径里的参数名。一个页面列出许多对象、在同一页里打开其中一个时,
  对象由查询参数指出,写作 `object: { type, param, in: 'query' }`;地址里没有这个参数,就没有打开任何一个。
- `within: { type, param }`:它是哪个对象的一部分。例如批次的概览是关于批次的,阶段安排、参评名单、项目配置都属于批次。

导航分组可以写明 `home`:一个应用在手机上的首页,是哪个页面。manifest 只在读者至少能打开其下一个页面时下发它,内容是地址;
首页自己的可见性因此只要求登录,页面里列出的仍然只有读者有权打开的那些。

每种对象由拥有它的插件用 `Ui.object` 登记一次:叫什么种类、用什么图标,以及按读者的权限查出某一个的名称。页面旁边需要称呼它的(例如助手)
经 `UiObjects` 服务查询,不由页面转告;没有登记的种类由 `tools/tests/ai-platform.test.ts` 拦下。

每个页面怎样使用由同一个插件用 `Ui.help` 声明([使用说明](help.md)),新增页面没有说明时由 `tools/tests/help.test.ts` 拦下。

因此服务端首屏和浏览器都能只凭地址得知当前打开的对象和它所在的位置(`useOpenPage`、`useOpenObject`),指向某个对象的链接也按 `object`
找到页面(`ObjectLink`)。页面属于另一个对象时,链接必须同时给出那个对象(`within`),不能用读者当前所在的位置代替,否则会指向别处。
没有对应页面、用户看不到该页面或缺少这一项时不成为链接。页面旁边的界面(例如助手)不需要页面在水合后再登记一次自己是谁。

以前 manifest 发的是 `componentKey(pluginId, ref)` 派生的 `<插件>/<源文件名>`——
`assessment/ReviewPage`、`auth-local/LoginMethod`——那是把包布局和源码文件名变成了公开协议,
而且两个插件同名组件会无谓相撞。`componentKey()` 已删除。

诊断同步改成 surface:console 打 `page:assessment/review failed`,RUM 上报
`{surface: {kind, id}}`,缺组件的诊断码从 `component-missing` 改为 `surface-missing`。

这是一次 **client protocol 破坏性变更**(1 → 2):manifest 是每个页面都读的文档,服务端无法同时
服务两种形状,所以旧 tab 在第一个 API 请求上收到 409 并被要求刷新——那正是这套机制存在的理由。

### 私有的另一半

surface 不再说出实现,但实现不能因此消失,否则 `surface-missing` 和「这个页面落在哪个 chunk」
都无从回答。构建把答案写在 `apps/web/dist/.qualy-browser-surfaces.json`:

```json
{
  "page:assessment/review": {
    "owner": "@qualy/plugin-assessment",
    "module": "./client/review/ReviewPage",
    "export": "default",
    "chunk": "assets/c-CMxgAsb62.js"
  }
}
```

`module` 是**包的导出子路径**,不是文件路径(D4 起);`chunk` 是构建把它放进了哪个输出文件——
`check-chunks` 读这一项,因为公开文件名已经不再说出模块叫什么。

规则与 sourcemap 完全相同:随构建产物归档,**不进 release store、不服务**;
`check-staged-web` 递归扫描 store 并拒绝任何 `PRIVATE_BUILD_FILES`。

## 受保护附件的内容地址

业务插件通过类型化读取上下文关联附件、业务记录和表示形式。原生资源请求使用同源
`/api/contents/:attachmentId`，查询参数携带上下文键、该上下文的小型 JSON 参数、固定的文档身份标识与用途。
每次请求先用 Cookie 验证当前会话，再比较文档身份，并由指定插件核实当前业务权限和附件引用关系。
身份标识可以在浏览器构造，仅用于拦截旧页面在账号切换后无意发起的读取。

服务器由原文件生成的内容（例如章程每页的图片）也是附件：由 `Storage.keep` 写入，标记 `made`，保存、绑定和读取与上传的文件
完全相同，只是不计入任何人的上传额度，仍计入机构总量。业务插件自己记录它属于哪个文件，并用自己的读取上下文决定谁可以看。

业务数据可以批量携带附件元数据。读取时，本地后端由内容端点流式返回；需要远端交付的后端由端点返回
`302`，每次签发一个短期地址。重定向标记 `private, no-store`。
EdgeOne 文件域凭证沿用约 60 秒有效期，签发后的交付仍遵循该凭证的有效期及容差。

## 两个发布标识,一公一私

```text
QUALY_RELEASE_ID      公开、不透明的 release 身份
QUALY_BUILD_REVISION  私有,这次构建对应的 commit / 构建号
```

不给 `QUALY_RELEASE_ID` 时,production build 自己铸一个 `r_` + 22 位 base64url(16 字节随机):
**没有时钟、没有顺序、没有 revision**,浏览器唯一能对它做的事是比较相等。

私有映射写在两处,都不对外服务:

```text
apps/web/dist/.qualy-web-build.json        构建产物旁(安装器读,不进 release store)
<store>/releases/<id>/.qualy-release.json  安装后(dotfile,静态服务对 /. 一律 404)
```

因此「r_xxx 是哪个 commit」有答案,而答案不在浏览器手里。部署侧若自己命名 release,
同样应当给不透明值,并把 commit 放进 `QUALY_BUILD_REVISION`。

## 报告端口属于平台,不属于插件

浏览器侧的上报词汇——`captureException` / `captureDiagnostic` / `setObservedPage`——在
`@qualy/browser-observability`(`packages/web/observability/`)。调用它的是组件边界、路由观察器
和组合根,这些都是平台;平台 import 一个可选插件,那个插件就不再可选。插件那边只剩「哪个 provider」:
`@qualy/plugin-rum` 持有注册表与 `startBrowserRum`,vendor 代码全在 `@qualy/plugin-rum-tencent`。

这条现在由门禁守:`tools/tests/plugin-isolation.test.ts` 的「the platform depends on no plugin
implementation」逐文件扫 `packages/web` / `packages/core` / `packages/contracts` / `packages/testkit`
的 import 与 package.json 依赖。`@qualy/plugin-kit`(写插件用的 kit)与 capability facade
(`@qualy/plugin-x/plugin`)不算;**剩下的边逐条具名**,而现在**一条都不剩**——
Phase F 把 `@qualy/app-contract` 与 `@qualy/auth-contract/session` 分出去之后,两条具名例外都删了。

**浏览器不知道 provider 是谁**:`/api/app/observability` 只答「上报吗、用什么设置」
(schema 2)。构建只带 active 选集的浏览器代码,所以问的那个页面手上就只有一个 provider;
浏览器侧注册表因此是**单槽**,不是按名字查表。provider 的 public config 由服务端**逐字段投影**
(`publicConfigOf`),不是 spread——server config 与 browser public config 是两份契约,
即使今天字段恰好一样。

清单是**逐边**而不是逐包:按包豁免会让任何 platform 文件 import 该插件的任意子路径都静默通过,
而清单看上去仍然「只有一条例外」。第三条用例把两条边的字面量钉死,所以清单只会变短。

## 旧 tab 兼容不向浏览器泄露 assembly

active-only 构建之后,「这个页面还能不能跟这台服务端说话」多了一问:它是不是同一套插件装配构建出来的。
判断整个发生在服务端——页面每个请求已经带 `X-Qualy-Web-Release`,服务端拿它去 store 里查那个
release 自己的 metadata,和本进程的 `resolutionHash` 比。**浏览器两个 hash 都看不到,也不知道
「装配」这个概念**;它只收到 409 和一个词:`protocol` / `assembly` / `release`,三者在界面上是同
一句「需要刷新页面」,区别只进 RUM 诊断。

详见 docs/architecture/web-release.md 的「服务端兼容检查」。

## 公开文件名不说出源文件

```text
assets/e-[hash].js          入口
assets/c-[hash].js          chunk
assets/w-[hash].js          worker
assets/a-[hash][extname]    样式表、字体与其他资源
```

默认命名是模块 basename,于是生产部署一直在服务 `BatchSettingsPage-<hash>.js`——
打开 Network 面板就是一份屏幕目录。§23 只要求处理 JS;样式表与 worker 一并改了,
因为 `FormulaCodeEditor-<hash>.css` 和 `editor.worker-<hash>.js` 说的是同一件事。
`check-public-web` 拿私有 surface map 里的模块名逐个去比被服务的文件名,守住这条。

## 已知仍未收口(各自属于后续阶段)

- **`PluginModuleRef` 还没抽成 `@qualy/plugin-kit` 的共享原语**(§59):
  package-export ABI 已经成立,但 `ClientComponentRef.module` 与 `BrowserModules` 各自用普通
  `string` 加各自的校验。归 SDK 化那一轮。

## 明确不做

不靠加密 manifest、API 路径哈希、整体 JS 混淆、隐藏 HTTP status、删 requestId、停 SourceMap
上传来实现「最小披露」。这些要么没有真实安全收益,要么直接破坏可观测性与可维护性。
Gate 的目标不是「攻击者看不懂 JS」,而是「我们没有主动发布不必要的实现元数据」。
