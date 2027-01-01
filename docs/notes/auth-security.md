# 认证安全备忘

## 载体选型(2026-08-02 定案)

Cookie + 不透明 session token(库存 sha256),不用 JWT/localStorage:

- 单进程同源部署(vite middleware 与 API 共端口),无跨域需求,JWT 的无状态优势用不上;
- 「logout/禁用即失效」是验收硬指标,纯 JWT 结构性做不到(黑名单=变相服务端状态);
- localStorage 可被任意 XSS 脚本读走,HttpOnly Cookie 免疫此类窃取;
- CSRF:见下节「请求来源校验」——SameSite=Lax 只区分站点,不区分同站兄弟子域,
  那一格由 Fetch Metadata 守卫显式补上;不加 token、不签名、不装 CORS。

## 请求来源校验(2026-09-13 定案)

跨站 CSRF 已被三层彼此独立的机制挡住:

1. `qualy_session` 是 HttpOnly + SameSite=Lax + Path=/(生产 Secure),跨站的 POST/PUT/PATCH/DELETE 不带 Cookie;
2. 全部写操作走非安全方法,71 个 GET 都是读,登出是 `DELETE /auth/session`;`tools/tests/effect-api-parity.test.ts` 断言 OpenAPI 里没有任何 GET 声明 requestBody;
3. HttpApi 的 `decodePayload` 按 Content-Type 选解码器,JSON 端点收到表单编码直接 415;服务端没装 `HttpMiddleware.cors`,跨域 fetch 的 `application/json` 过不了预检。公式编辑器的 WebSocket 握手校验 `Origin` 与公开 host;本地存储 `PUT /api/storage/local/uploads/:reservationId` 认 reservation 不认 session。

**唯一的缺口是同站不同源**:SameSite 不区分 `qualy-dev.example.edu` 与 `records.example.edu`,也不区分将来学校域名下的任何兄弟子域,兄弟子域发出的请求带着 Cookie。这一格现在只靠「JSON + 无 CORS + 无副作用 GET」挡着,任何一条将来松动(multipart 端点、有副作用的 GET、某天加上的 CORS)就漏。

**守卫**(`@qualy/api-kit/origin` 的 `requestOriginGuard`,serve 中间件链最内层,`apps/server/src/serve-middleware.ts`):

1. `GET` / `HEAD` / `OPTIONS` 放行。
2. 否则读 `sec-fetch-site`:`same-origin` / `none` 放行;`same-site`、`cross-site` 与其他任何值拒绝——`same-site` 必须拒,那正是兄弟子域。
3. 没有 `sec-fetch-site`(Safari ≤ 16.3、非浏览器客户端)读 `origin`:有则解析,协议必须 http/https 且 host 等于公开 host,否则拒绝;没有 `origin` 放行——curl、CLI、node 测试、undici 走这里,它们没有受害者的 Cookie,不构成 CSRF。

拒绝 = 403,响应体经 `RequestOriginRefused` schema 编码(`{"_tag":"REQUEST_ORIGIN_REFUSED","message":"…"}`),与 HttpApi 编出的错误同形,不进路由、不碰数据库;日志一条 Warn,只含 method / path / secFetchSite / origin / host。公开 host 与 `clientAddressOf` 同一哲学(`publicHostOf`):对端是受信任代理才读 `x-forwarded-host`(第一段),否则用 `Host`;它同时挂在 `RequestContext.publicHost` 上,公式 WebSocket 握手的同源判定读的就是它,判定函数 `originMatchesHost` 只有一份。无状态,前端零改动;浏览器发出的请求天然 `same-origin`。

**明确不做及理由**:

- RSA / HMAC 签名请求头:签名解决的是篡改与重放,不是浏览器自动附带凭据;密钥若在前端 JS 里,能跑 XSS 的人一样能签。
- HTML 级 / 双提交 CSRF token:服务端渲染表单的方案,本项目是 SPA + JSON;双提交在兄弟子域场景下反而更弱,兄弟子域能给父域种 Cookie。
- CORS 中间件:现在没有跨域需求,`HttpMiddleware.cors` 装上就是打开一个面。
- `__Host-` Cookie 前缀:同日落地,见「Cookie 名」——不是两套 security 声明,而是去掉 security、按配置的名字读。

**auth-cas / auth-oidc 落地时的硬要求**:回调必须用绑定 Cookie 的 `state` 防登录 CSRF(攻击者把自己的回调 URL 交给受害者打开,受害者会登进攻击者的账号);`state` 随机、单次、与发起登录的浏览器绑定。

## Session

- 原始 token = 32 字节 CSPRNG(base64url 43 字符),仅存在于 Cookie;
- 库存 sha256(token) hex 64 位(sessions.token_hash char(64) unique);
- Cookie:HttpOnly + SameSite=Lax + Path=/,无 Domain;生产(`secureCookies`,即 `NODE_ENV === 'production'`)加 Secure 且名字带 `__Host-` 前缀——见下节「Cookie 名」;
- TTL 默认 7 天(sessionTtlSeconds),Cookie maxAge 与之对齐;这是绝对上限;
- **空闲上限**(2026-09-27,外部审计 P2-1):`QUALY_SESSION_IDLE_SECONDS`,默认 7200(2 小时),`0` 关闭,小于 600 拒启。
  从 `coalesce(last_used_at, created_at)` 算,由库的 `now()` 判定;超过即与过期同样处理(删行、回 SESSION_EXPIRED)。
  机房、共用电脑上关掉浏览器而会话还在,是这条要挡的;
- last_used_at 节流 300s 才写(`TOUCH_INTERVAL_MS`),所以空闲判定有 5 分钟松弛:1 小时 55 分前记下的使用仍有效,2 小时 05 分前的一定过期;
- **公用设备会话**(2026-09-29,用户裁决):登录页三处(入口首页、表单页、更多方式)都有「在公用设备上使用」(小字「30 分钟无操作后自动退出登录」,手机上是「30 分钟无操作后退出」;2026-09-30 由「这是公用电脑」改名,手机上看到的也是它),答案写进页面自己的
  cookie(生产 HTTPS 为 host-bound `__Host-qualy_sign_in_device=shared`,本地 HTTP 为 `qualy_sign_in_device=shared`;
  `@qualy/auth-contract/device`,半年,记在这台浏览器上,下一个人也看到已勾选)。HTTPS 解析优先 `__Host-` 值;
  旧名重复时向 `shared` 失效安全,避免兄弟域预植的 Domain cookie 把公用设备降级为持久个人会话。
  **每个会话自己知道自己的模式**:`sessions.device` 与 `auth_flows.device`(`personal` | `shared`,迁移
  `20260929144138_session-device`,expand)。公用会话空闲 30 分钟、绝对 8 小时(不超过普通会话的绝对期限),两者都在服务端判定;
  固定常量(`SHARED_DEVICE_IDLE_SECONDS` / `SHARED_DEVICE_TTL_SECONDS`)而非部署变量,因为这是登录页对勾选者的承诺;部署把普通空闲
  设成 0 也不影响公用会话。会话 Cookie 不带 Max-Age(浏览器会话级),但**安全性不建立在「关浏览器即登出」上**:浏览器的会话恢复
  可能把它带回来,真正生效的是服务端的 30 分钟与 8 小时。
  **来源只有一个判定处**(`server/sign-in-device.ts`):表单登录读本次请求的 cookie;跳转登录在 `startFlow` 时读发起请求的 cookie
  写进流程行,回调时 `consumeFlow` 把流程行的值记到本次请求上,`completeLogin` 只用它——回调请求携带的 cookie、地址参数一概不信
  (测试以「发起时普通、回调时塞 shared」钉住)。四个驱动都不知道这件事。邮箱密码表单在公用电脑上不记住任何人的邮箱。
- **只有读者自己的请求算使用**(2026-09-30 由「后台请求带标记」反转为正向证明):浏览器在标签页可见、且读者一分钟内按过键、
  点按、触摸或滚动时发出的请求带 `x-qualy-activity: 1`(`@qualy/api-kit` 的 `QUALY_ACTIVITY_HEADER`,由 web-runtime 的 transport
  逐个请求判定),服务端只在见到它时改 last_used_at;其余请求照常服务、不算使用。原先是反过来的——后台请求带 `x-qualy-background: 1`,
  没带就算使用——而外站的链接、图片、顶层跳转发来的普通 GET 同样不带任何头,SameSite=Lax 下带着 cookie 到达,每一次都替一个
  没人在用的会话续上空闲计时(拿不到数据、改不了东西,但破坏了「两小时没人用就过期」);同站兄弟域用 fetch 也只能发不带头的请求,
  加自定义头就要预检,本服务不应答 CORS。发布时仍开着的旧版标签页不发这个头,在它们重新载入之前不会续期;
- **业务 GET/HEAD 不改领域状态**(2026-09-30 写明):来源守卫只检查不安全方法,一个误写成 GET 的业务写操作会被外站链接直接触发,
  这条不变量由代码评审守。唯一的例外是外部认证协议的导航 GET——CAS / GitHub / OIDC 的 `start` 与 `callback`:`start` 生成随机
  state 写流程行、种 `__Host-` 流程 cookie、跳转到身份提供方,`callback` 原子地消费流程(只能一次)并建立会话;它们不靠通用的
  CSRF 防护,而靠协议自己的关联证明——URL 里的 state 必须与本浏览器的流程 cookie 对应(别人的回调链接进不了你的会话),
  GitHub 加 PKCE,OIDC 加 PKCE 与 nonce,绑定流程另绑原会话。
- **不安全请求只接受 `Sec-Fetch-Site: same-origin`**(2026-09-30 收紧):`none`(从浏览器自己的地址栏、书签发起)也拒绝——本应用
  的写操作从不这样发出;没有 Fetch Metadata 的旧浏览器按 Origin 与**完整 origin**(协议、主机、端口)比较,协议按与主机同一套
  可信代理策略解析(只信可信代理写的 `x-forwarded-proto`),`http://` 同主机不再算同源;公式编辑器的 WebSocket 握手用同一比较。
  不加传统 CSRF token 与请求签名:Fetch Metadata + Origin 回退 + JSON 请求体 + 无 CORS + `__Host-` cookie 已是完整的防护,
  token 的生命周期、会话轮换与各种豁免只会增加面积而不解决 GET 的问题。
- 校验链:session 存在 → 未过期且未超过空闲上限(否则删行,回 SESSION_EXPIRED)→ user.enabled
  → user_type.enabled → tenant.enabled 且未过 expires_at;
- allowLocalLogin 只在登录入口检查,不参与已有 session 校验(撤销手段=禁用 user/type/tenant)。

## Cookie 名(2026-09-13 定案)

| 项         | `secureCookies = true`(生产)                                                                                              | `secureCookies = false`(开发、测试) |
| ---------- | ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| 名字       | `__Host-qualy_session`                                                                                                    | `qualy_session`                     |
| 属性       | `HttpOnly; Secure; SameSite=Lax; Path=/`,无 Domain                                                                        | `HttpOnly; SameSite=Lax; Path=/`    |
| 服务端读取 | 只读 `__Host-qualy_session`;请求里的 `qualy_session` 一律忽略                                                             | 只读 `qualy_session`                |
| 登录成功   | 设新 Cookie,**并附带一次** `qualy_session=; Max-Age=0; Path=/` 清旧名(改名后的一次性卫生;父域投掷的清不掉也无妨,不再读它) | 设 Cookie                           |
| 登出、无效 | 服务端撤销该会话，不发送 Cookie 清除头                                                                                    | 同左                                |

退出、过期、闲置或请求发现账户不可用时，删除对应服务端会话使令牌失效；用户停用操作本身也会撤销该用户的全部会话。租户目前没有停用的应用入口，数据库在租户 `enabled` 改为 false 时同事务撤销其全部会话；会话插入同时锁定租户状态，使并发中的旧版登录无法绕过停用。租户自然到期并非数据库写入，不触发这条停用规则；请求发现过期后会撤销其对应会话。浏览器仍持有不可用的 HttpOnly Cookie，直到其原有有效期结束、共享设备会话关闭或下一次登录覆盖。响应不能按浏览器届时持有的值条件删除 Cookie，因此不从这些响应清除同名 Cookie，以免迟到响应覆盖另一标签页的新会话。服务端渲染不转发 API 读取的 Cookie，包括旧版服务端返回的清除头。

威胁:SameSite 只区分站不区分源。兄弟子域(`records.example.edu` 对 `qualy-dev.example.edu`,学校域名下任何一个被 XSS 的系统对生产 Qualy)可以给父域种一个名叫 `qualy_session` 的 Cookie,浏览器会随请求一起发给 Qualy:塞进攻击者自己的合法 session 就是登录 CSRF 的 Cookie 版(受害者把材料提交进攻击者账号);塞一个垃圾值则服务端清 Cookie 只能清自己 host 的那个,该用户永久打不开 Qualy。`__Host-` 的浏览器语义正是堵这两条:必须 Secure、Path=/、无 Domain,任何子域都无法为父域创建同名 Cookie。

**一个进程永远只认一个名字,而且不能靠两套 `security` 声明做到**(已核对 rc.111 源码,别再提议):`HttpApiBuilder.makeSecurityMiddleware` 对 `security` 记录里的每一项按声明顺序 `decode` 再调该项的 middleware,成功即返回、失败才试下一项(`HttpApiBuilder.ts:873-`);`securityDecode` 对 cookie 型 apiKey 缺 Cookie **不失败**,给出空凭据(`:492-505`)。于是同时声明两个名字,生产里被投掷的旧名仍会在某一轮被读到;而 `Viewer` 永不失败,第一项拿到空凭据就以匿名成功返回,第二项永远不会被尝试。再加上 `HttpApiSecurity.apiKey` 的 key 是静态的,而 `session-contract.ts` 被每个插件的 `api.ts` 引入、进浏览器包,名字不能在契约模块里按环境算。所以 `Authenticated` / `Viewer` 现在**不带 `security` 声明**(`provides` 与 `error` 不变;builder 对无 security 的 middleware 直接把 service 当 `(handler, options) => Effect` 调用,`HttpApiBuilder.ts:860-863`),名字由 `AuthConfig.sessionCookieName`(`sessionCookieNameFor(secureCookies)`,`server/session-cookie.ts`)决定,layer 里用 `request.cookies[name]` 按名读取,写入经同一模块的 `setSessionCookie` / `clearSessionCookie`(`HttpEffect.appendPreResponseHandler` + `HttpServerResponse.setCookie`)。`request.cookies` 对同名多值取**第一个**出现的(`Cookies.ts:946`,`Object.hasOwn`),浏览器按路径长度再按创建时间排序,只可能影响开发态的裸名。

代价:OpenAPI 文档里不再有 cookie 安全方案(浏览器客户端不依赖它,Cookie 由浏览器自动携带;`effect-api-parity` 比较的是同一份运行时聚合,自然通过)。

发版注意:升级当天所有已登录用户会被登出一次(Cookie 改名);生产必须是 HTTPS(`__Host-` 要求 Secure,http 下浏览器直接丢弃,登录会「无声失败」);反向代理终结 TLS 后以 http 转给后端时,`secureCookies` 仍按 `NODE_ENV` 判定,与代理协议无关。以生产入口跑的工具(`tools/quality/formula-production-smoke.ts`、`tools/benchmarks/support/dataset.ts` 与基准驱动、`tools/brand/record.ts`)不假定自己打的是哪个入口:从登录响应的 Set-Cookie 里取服务端实际设置的名字(`sessionCookieNames` 二选一),之后连自己种进库的 session 也按这个名字回发。录制工具不能用 Playwright `addCookies` 种 `__Host-` Cookie(协议要求给出 domain,前缀禁止),只能让浏览器自己在本源页面上调登录接口、由服务端 Set-Cookie 落盘;Chromium 把回环地址视为安全上下文,`http://127.0.0.1` 上照样保留 Secure Cookie。校验时用不带 URL 的 `context.cookies()`:带 URL 的过滤只豁免 `localhost` 主机名,会把 127.0.0.1 上的 Secure Cookie 滤掉。

## 响应头(2026-09-13 定案)

应用此前不设任何安全头(开发代理加的 `Vary: Origin` / `connection: close` 生产没有)。补的东西分三个面,各自的落点不同,因为写响应的人不同:

**1. `/api` 与 `/health` 的 Effect 响应**——`apps/server/src/response-headers.ts`,serve 链里紧挨来源校验外侧(`serveMiddleware` = requestContext → accessLog → httpMetrics → routeSpanNames → **responseHeaders** → originGuard),所以 403 拒绝也带这些头。按「尚无时设」补四个头(`Headers.has` 查已有再 `setHeaders`,rc.111 的 `setHeader` 是覆盖语义,`HttpServerResponse.ts:525-544`):

| 头                             | 值                                | 备注                                                                                |
| ------------------------------ | --------------------------------- | ----------------------------------------------------------------------------------- |
| `Cache-Control`                | `no-store`                        | 已有的不覆盖;`text/event-stream` 改 `no-cache`(`no-store` 会让部分浏览器不肯挂住流) |
| `X-Content-Type-Options`       | `nosniff`                         | 附件下载已自带,不重复                                                               |
| `Cross-Origin-Resource-Policy` | `same-origin`                     | no-cors 嵌入也读不到                                                                |
| `Referrer-Policy`              | `strict-origin-when-cross-origin` |                                                                                     |

排除:`upgrade: websocket` 的请求与 101 响应不碰(批次实时通道的握手响应就是升级本身)。**只限这两个前缀**:壳与哈希资源由 sirv 经 `fromConnect` 直接写 Node 响应,Effect 侧拿到的是一个空 200,改它的头到不了浏览器;前缀限定让两边永不相遇。

**2. HTML 壳与静态资源**——`packages/plugins/infra/web/src/server/index.ts` 的 sirv `setHeaders`,唯一能给这些字节设头的地方。所有响应 `X-Content-Type-Options: nosniff` + `Referrer-Policy: strict-origin-when-cross-origin`;发布目录(壳、图标及其压缩副本)的每个响应另加 `X-Frame-Options: DENY`(点击劫持)与 `Cross-Origin-Opener-Policy: same-origin`(仓库里没有 `window.open`,隔离零成本),`Cache-Control: no-cache` 保留——不按请求路径猜是不是页面:SPA 回退对 `/portal.`、`/foo.bar/` 这类带「扩展名」的路径也会返回壳,按路径判断曾让它们不带任何文档头;哈希资源保留 `immutable`,不加文档类头。开发态 Vite 不设这些头。

**3. 边缘(反向代理)**——不是应用代码,参考配置在 `ops/reverse-proxy/`(`Caddyfile` 优先,`nginx.conf` 同义):终结 TLS;`Strict-Transport-Security: max-age=31536000; includeSubDomains`(不加 `preload`,那是整个可注册域的单向门);原样转发 `Host` 并写 `X-Forwarded-For/Proto/Host`,应用侧 `QUALY_TRUSTED_PROXIES` 填代理地址——来源校验与客户端地址都只信受信任代理发来的这几个头;`/api` 下 WebSocket 升级放行;SSE 禁用响应缓冲(nginx `proxy_buffering off`,Caddy `flush_interval -1`);上游 keep-alive 打开。

不加:`X-XSS-Protection`(已废弃且曾引入漏洞)、`Expect-CT`、HPKP、`Permissions-Policy`(暂无需要)。生产 smoke(`tools/quality/smoke-production.ts`)断言壳带 DENY / same-origin / nosniff / referrer、`/api/app/manifest` 为 `no-store` + nosniff、哈希资源仍 `immutable` 且无 `X-Frame-Options`。

### Content-Security-Policy(2026-09-13,先 Report-Only)

壳响应(仅壳,哈希资源不带)多两个头:`Content-Security-Policy-Report-Only: <策略>` 与 `Reporting-Endpoints: csp="/csp-reports"`。`QUALY_CSP_MODE=enforce` 时头名换成 `Content-Security-Policy`,其余不变——**切换是部署设置,不改代码**;缺省 `report`。开发态(Vite)不设:HMR 与运行时样式注入和 CSP 天然冲突,CSP 是生产壳的控制。

策略(无人贡献时的全文):

```text
default-src 'self'; script-src 'self' 'sha256-pKAg+of2SxxrkLJX27pRnCgcyN5Ud1dmuOwx7/FCaS4='; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-src 'self' blob:; worker-src 'self'; media-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; report-to csp; report-uri /csp-reports
```

逐条理由:

- (2026-11-08 起文档由服务端绘制,内联脚本按每个文档自己的 nonce 放行,策略里不再有下面所说的 hash,见 ADR 0012。)`script-src` 不放 `'unsafe-inline'`。壳唯一的内联脚本是 `index.html` 里的 boot 脚本(首帧前跑的主题判定 + 20 秒后应用仍未接管时给出刷新链接的 watchdog),用其**精确字节**的 sha256(base64)放行。hash 是 `packages/plugins/infra/web/src/server/shell-policy.ts` 里的常量而不是启动时对产物现算——脚本一改,hash 必须跟着改,这是有意的:改壳脚本就是改策略。`tools/tests/index-html.test.ts` 守「常量 = 当前 `apps/web/index.html` 内联脚本的 digest」,client-dist 存在时再守「产物脚本字节 = 源文件」。2026-09-13 实查:Vite 对非 module 内联脚本原样保留,产物与源文件逐字节相同,所以对源文件算。
- `style-src 'self' 'unsafe-inline'`,**不加 hash**:Monaco 运行时向页面注入 `<style>`,两个内联 `<style>` 也靠它;CSP3 规定 style-src 里一旦出现 hash/nonce,`'unsafe-inline'` 被忽略,Monaco 会被拦。
- `img-src` 的 `data:` / `blob:`:react-photo-view 与附件预览用到;Report-Only 阶段验证后可收紧。
- `frame-src 'self' blob:`:规格写的是 `'self'`,实查 `DocumentLightbox` 是把附件字节经 API 取回、自己定类型做成 Blob 再 `<iframe src={blob:…}>`,blob: URL 不在 `'self'` 之内,少了它第一个预览就会报违例(强制时被拦)。
- `worker-src 'self'`:Monaco 的 `?worker` 在生产构建里是独立文件。专用 worker 只受自己脚本文件的响应头约束,不继承页面的策略
  (2026-12-24 在 Chromium、Firefox、WebKit 实测);`/assets/*` 不带策略头,所以公式的编译器和程序可以在 worker 里用 WebAssembly,
  页面的 `script-src` 不需要为此放宽。
- `connect-src 'self'` 按 CSP3 同时覆盖同源 `ws(s):`,批次实时通道用到它。
- `media-src 'self'` 是固定行里多出来的一条:`default-src` 本已覆盖,写出来是让贡献有地方追加。
- `frame-ancestors` 在 Report-Only 下被浏览器忽略,第一步的 `X-Frame-Options: DENY` 顶着;切强制时它生效。
- 不放 `report-sample`:报告可能带页面内容,日志不收。

**贡献契约**(`@qualy/api-kit/shell-policy`):`connect-src` 必须含 COS 直传域名,它来自 storage-cos 的配置(`region`、`bucket`),所以策略是插件贡献、web 插件拼装的。可贡献的指令只有 `connect-src` / `img-src` / `frame-src` / `worker-src` / `font-src` / `media-src`;`script-src` / `style-src` / `base-uri` / `object-src` / `form-action` / `frame-ancestors` / `default-src` 归壳,贡献即拒。来源语法只认 `'self'`、`data:`、`blob:`、`https://host[:port]`、`ws(s)://host[:port]`(不认通配、路径、明文 http、`'none'`)。贡献方在自己 layer 构建期 `ShellPolicy.register({ owner, 'connect-src': [...] })`;storage-cos 读到 `CosStorageConfig` 后注册 `https://<bucket>.cos.<region>.myqcloud.com`(`cosOrigin`)。

**注册表放在宿主基座而不是 web 插件**,这是对规格的一处偏离,理由是装配器的两条规则(`packages/core/plugin-kit/src/assemble.ts:138-146, 165-175`):对没有 provider 的扩展点贡献是 boot 硬失败;`Plugin.layer` 按描述器顺序叠放、只看得见前面插件导出的服务。两条都意味着「web 插件拥有注册表」要求 storage-cos `dependsOn` web——headless 部署一停用 web,storage-cos 就装不起来,而且方向反了(基础设施插件依赖壳)。`Readiness` / `Assembled` 早已是同一形状:宿主在所有插件之下提供注册表(`apps/server/src/runtime.ts` 与 `@qualy/api-kit/headless` 两个档位都提供),插件只管 register,web 插件负责解释。契约没放 `@qualy/ui-contract`:它是进浏览器包的组合原语、零 effect 依赖,一个服务端注册表 tag 不属于它;也没新建 contracts 包:tag 的 provider 就是宿主基座,与 `Assembled` 同一个家。storage-cos 因此多一条对 `@qualy/api-kit` 的依赖,与 plugin-storage 相同。

**冻结**:web 插件在 Assembled 屏障处(boot hook `web/shell-policy`)把注册项拼成一个字符串,**只算一次**;未知指令、非法来源在这里硬失败,错误信息点名贡献方;之后的注册不再计入;壳路由在屏障之后构建、直接读冻结值。

**报告端点** `POST /csp-reports`(web 插件 raw route,`/api` 之外,无鉴权,不进 OpenAPI 也不在 frozen-routes——那张表只冻结 OpenAPI 面):接受 `application/csp-report`(`{"csp-report":{…}}`)与 `application/reports+json`(数组,只取 `type: csp-violation`),其他 Content-Type 415;体上限 64 KiB(声明的 `content-length` 超限或实读超限)413;JSON 解析失败 204 不 500(浏览器噪声通道);正常 204。日志每条一行 Warn,来源 `@qualy/plugin-web`,只取 `document-uri` / `effective-directive`(缺则 `violated-directive`)/ `blocked-uri` / `source-file` / `line-number` / `disposition`,每字段截 512 字符,**不记 `script-sample`**;按 `(effective-directive, blocked-uri, source-file)` 每分钟去重:一分钟内同键只记第一条,后续计数,下一分钟的第一条带上 `suppressed`。来源校验沿用现有守卫:浏览器发报告是 `same-origin`(或无 Sec-Fetch 但 Origin 同源)放行,`cross-site` 403。注意 CSP3 规定同时出现 `report-to` 与 `report-uri` 时浏览器忽略 `report-uri`,走 Reporting API——Chromium 会攒批延迟投递(约一分钟),生产没问题,测试因此用只含 `report-uri` 的头。

**切到强制的条件**:Report-Only 至少跑两周,期间日志里没有来自真实用户路径的违例(测试页面除外),再把 `QUALY_CSP_MODE` 切到 `enforce`;切换不改代码。

## 密码

- Argon2id,参数显式固定:memoryCost 64 MiB、timeCost 3、parallelism 4
  (argon2 包默认值,显式写死防止上游默认漂移);
- 本机耗时实测见下;哈希与校验前一律 NFKC 归一化(全角字符、组合字符在不同输入法下编码不同,归一化后才是同一个密码);
- **密码策略(2026-09-24 定,取代「最小长度 12」)**,依据 NIST SP 800-63B 第 4 版,不采用「8 位 + 四类字符选三」:
  - 长度 15–128,按 NFKC 后的字符数计(不是 UTF-16 单元)。15 是 NIST 对「密码是唯一因素」的下限,Qualy 没有 MFA;不按角色分档。
  - **不设字符种类组合规则**:组合规则只产出 `Password1!` 这类可预测形态,NIST 明确禁止。
  - **不含本人与平台的词**:邮箱 @ 前部分(整体、按 `._+-` 与数字切开的片段)、姓名(中文名转拼音全拼、名、姓 + 名首字母、首字母)、学号、租户名(同样转拼音)、`qualy`;
    长度 ≥ 4 的词出现在密码里(不区分大小写)即不通过。表里没有手机号与生日——用户表不存这两项。
  - **不易被猜到**:zxcvbn-ts(`@zxcvbn-ts/core` + `language-common`)score ≥ 3,上面的词作 `userInputs` 一起交给它;
    另追加一份国内常见密码与拼音姓名小词表(`auth-local/src/strength-words.ts`,取自公开的国内高频密码统计,不是泄露库)。
    score 3 的前提是慢哈希(argon2id)与登录限流都在;实测 `Password2024!!!` 也是 3,这是有意接受的边界。
    **只估计 NFKC 后的前 64 个字符**(2026-09-25 记):估计的开销随长度平方增长,又跑在服务端唯一的线程上;猜测者先试的开头
    不会因为后面接了什么而变安全。所以前 64 个字符弱、后面再强的密码照样不通过,这是有意的口径。
  - 不强制定期更换;允许粘贴与显示密码。
  - 三项判定只有一份(`auth-local/src/strength.ts`),经登录驱动契约的 `binding.prepare` / `binding.assess` 暴露;核心按用户查
    `secretSubjectOf` 交给驱动,设置时的拒绝(`AUTH_BINDING_CREDENTIAL_INVALID` 带 `checks`)与输入时的 checklist 用的是同一份事实。
    输入时的评估接口:`POST /auth/password-resets/assessments`(凭重置 token)、`POST /iam/self/password-assessments`、
    `POST /iam/users/{userId}/auth-bindings/{providerId}/assessments`(与设置密码同一套管理权限),停止输入约 350ms 后调用;
  - 登录输入不做策略校验(服务端),前端登录表单只拦明显不合长度的输入。
- **一次性密码(2026-12-27,用户裁决)**:管理员设置或重置密码时可以勾选「要求下次登录时修改密码」,默认不勾选。
  - 标记是 `user_auth_bindings.credential_temporary`,随摘要一起写。本人改密、凭邮件链接重置和 `qualy auth set-password` 写入的都不是一次性的。
  - **一次性密码得不到会话**:驱动核对通过后调用 `beginRenewal`,以 `AUTH_CREDENTIAL_RENEWAL_REQUIRED` 带回一张票据;
    `completeLogin` 遇到一次性凭据按缺陷失败,哪个驱动都绕不过去。没有采用「先建立会话,再逐个接口拦截」,那样每个接口都要记得拦。
  - 票据由 secrets 能力密封,写明是哪个绑定、哪份凭据(摘要的摘要),10 分钟内有效,不落库。凭据一换——用票据、管理员再次重置、
    邮件链接——票据就指向不存在的凭据,所以最多用一次。它只在登录页的内存里,不进地址栏。
  - 接口:输入时评估 `POST /auth/credential-renewals/assessments`,设置 `POST /auth/credential-renewals`,两者按人计入 `passwordAssessment`。
    新密码的规则与其他设置密码的地方相同,并且不能与被替换的相同(`AUTH_CREDENTIAL_UNCHANGED`,设置它的人知道它)。
    写入后结束该人全部会话、审计 `auth.binding.write`(actor 为本人),随即经 `completeLogin` 登录。
  - 第一步不写登录记录:密码正确,但还没有人登录。账户不可用时按原因记一次失败,回答与密码错误相同。
  - 只在使用密码登录时要求。以统一身份认证等方式登录的人不受影响,其密码一直保持待修改。
- 登录失败统一 INVALID_CREDENTIALS;未知用户走固定 dummy hash 校验拉平时序;
- 密码、Cookie、raw token 禁止进入日志/错误详情/STATUS/迁移。

## 登录邮箱(2026-09-22 定案,取代「登录名」)

- 本地入口按**用户自己的邮箱**找人(`users.email`,规范化为 trim + 小写,`normalizeEmail` 一份实现);绑定表里不存第二份。
- 登录载荷 `{ email, password }`,只做形状校验(邮箱 1–320、密码 1–128);未知邮箱、没有密码、密码错误一律 `INVALID_CREDENTIALS`,
  每条未命中都跑一次 dummy 校验。旧的「用户名」模型整体删除,不保留兼容回退。

## Argon2id 本机耗时

见 STATUS 会话 3 验收摘录(目标机 = 开发机 Apple Silicon;部署机变更时重测)。

## Provider 模型(2026-08-02 定案,2026-09-22 修订)

两层结构:**协议族 = 驱动插件,登录方式实例 = auth_providers 行**。驱动证明「是谁」,基座负责「创建 Qualy Session」。

- 驱动三个正交声明(`@qualy/auth-contract/login`):
  - `provisioning`:`system-singleton`(平台为每个租户供给一扇、固定地址,租户只能改名、启停、受众、排序,不能新增或删除——local)
    或 `tenant-managed`(租户自行新增,带 `entrance` 字段声明——CAS/OIDC/GitHub 之后都是这种)。
  - `resolution`:`user-field`(按用户自己的字段找人:local 按 email,CAS 按 businessNo)或 `binding-subject`(按用户自己绑定的外部账号的稳定 id)。
  - `binding`:`managed`(管理员可代设的凭据,只存摘要,仅用于 `user-field`)、`self`(只能本人经驱动流程绑定,仅用于 `binding-subject`)或缺省(什么都不存)。
    矛盾组合在注册时拒绝(`driverContradiction`)。旧的 `derived` 取消:它描述的是「怎么找人」而不是「怎么绑定」。
- 驱动不直接查 `users` / `user_auth_bindings`:基座提供 `findUserByField` / `findBindingForUser` / `findBindingBySubject`(只看存活行,受众在基座判定),
  `completeLogin` 是唯一的 Session 写入者,并把入口与绑定记在 `sessions.auth_provider_id / auth_binding_id` 上。
- 同租户可配多个同类型的 tenant-managed 实例;每租户恰好一扇 `is_system` 的 local 入口(`uq_auth_providers_tenant_system_type`)。
- 公开 URL 用 code 不用数据库 ID:`/auth/<type>/<code>/<operation>`;GET /auth/login-methods 只返回「enabled 且驱动已装配」的入口,
  不泄 config/内部 ID。
- `auth_providers.deleted_at` 是墓碑(`chk_auth_providers_deleted_is_disabled`),code 只在存活行中唯一,删除后可复用。
- **停用入口即结束它打开的一切(2026-09-25 裁决 #24,取代原先「停用只拦新登录」)**:`setStatus(disabled)` 在同一锁定事务里
  删掉经该入口建立的全部会话、把它未完成的 auth flow 标记为已消费;**不撤绑定、不删 secret、不动配置**——停用不是删除,
  重新启用即恢复原样。`setAudience` 收窄时,同事务结束被移出受众的用户类型经该入口建立的会话(绑定保留)。两者的审计
  details 带 `endedSessions`。`GET /auth/providers/{id}` 的 `usage` 带总会话数与按用户类型的分组(`sessionsByUserType`),
  确认框据此说出停用或收窄会结束多少会话;数字是打开时的读数,写入以事务里的实际结果为准。
  **进行中的登录不能在停用或收窄之后落地**:驱动的证明要花时间(argon2 排队、OIDC 换 token、CAS 上游验票),入口在
  `resolveProvider` 时读过一次,之后才写会话。`completeLogin` 写会话的事务里先对租户行取 `FOR KEY SHARE`(与结构性写入
  同一加锁顺序:结构性写入先取租户行,登录排在它后面,不会互相等成死锁),再对入口行取 `FOR SHARE` 并复查
  「在用、未删除」,然后按用户**当前**类型复查受众;任一不成立就记一条失败(`provider-unavailable` / `audience-excluded`)、
  不建会话,驱动照常回统一的拒绝。停用或收窄先提交的,登录读到的是提交后的状态;登录先拿到租户行的,停用或收窄等它提交,
  随后的删除会把这条新会话一并结束。

## 绑定(2026-09-21 定,2026-09-22 改为 user_auth_bindings)

`user_identities` 更名 `user_auth_bindings`,`identifier` → `subject`(可空),新增 `display_label`:

| 入口                | 找人方式                      | 绑定里存什么                                     |
| ------------------- | ----------------------------- | ------------------------------------------------ |
| local(邮箱密码)     | `users.email`                 | `subject = null`,`credential_hash` = argon2 摘要 |
| CAS(之后)           | `users.business_no`           | 无绑定                                           |
| GitHub / OIDC(之后) | 绑定的 `subject`(外部稳定 id) | `subject`,`display_label` 只供展示               |

- 写入只有一处:`PUT|DELETE /iam/users/{userId}/auth-bindings/{providerId}`。PUT 只收 `{ secret }`,只对 `managed` 驱动;该人缺驱动按其找人的字段时
  `AUTH_BINDING_USER_FIELD_MISSING { field }`(没有邮箱就设不了密码)。授权、系统账户保护、受众检查、「摘要在事务外算、锁内复核」同前。
- 改写与撤销都结束该用户全部会话;撤销置 `revoked_at`,不删行。改动某人的邮箱时,若其在「按 email 找人」的入口上有存活凭据,同样结束全部会话。
- 审计:`auth.identity.bind` / `auth.identity.revoke` 保留原 code(历史),details 升 version 2(`bindingId`);`auth.user.delete` version 2(`revokedBindings`)。
- 读取:`GET /iam/users/{userId}/entrances` 每行带 `resolution`、`binding`、`bound`;页面据此渲染,不按类型名分支。
  **不从绑定数推导「能否登录」**:按学工号对应的入口根本不存绑定,用户列表与详情因此不再显示账号数。

## 入口密钥与 Provider 生命周期(2026-09-23 定案)

- **密钥归 `@qualy/plugin-secrets`**,不进 `auth_providers.config`:表 `secrets(tenant_id, owner_kind, owner_id, key)` 存 AES-256-GCM 密文
  (12 字节 nonce、16 字节 tag、AAD = `qualy-secret\0v1\0<tenant>\0<ownerKind>\0<ownerId>\0<key>`,`key_version = 1`),
  所以一行密文被挪到别的所有者或别的键上就解不开。接口只经 `Redacted` 交换明文;`seal`/`open` 给「交给别人保管的一次性载荷」用(Phase E 的 auth flow)。
- **主密钥 `QUALY_SECRETS_MASTER_KEY`**:恰好 32 字节的 base64(`openssl rand -base64 32`)。**生产缺失或格式错即拒启**
  (`QUALY_SECRETS_MASTER_KEY must be base64-encoded 32 bytes`),开发回退到源码里写死的 development key 并告警——它保护不了任何东西,
  所以生产显式写这把 key 也拒启。不接受任意口令再哈希:那看起来配好了,强度却是口令的。
- **就绪判定只有一份**(`providerReadiness`):驱动已装配 + 每个 `required` 的非密钥字段有值 + 每个 `required` 的密钥已存。
  详情页、启用、匿名 `login-methods`、`resolveProvider`、恢复通道全部读它。不变量 **enabled ⇒ ready**:会让在用入口变得未就绪的写(清空必填框、清除必填密钥)一律拒绝,
  要改先停用。判定的是本次写入新开的缺口,写入前就有的(见下文「无法解密」)不算在这次写入头上。
- **生命周期**:`POST /auth/providers { type, code, name }` 建一个停用的空壳 → `PATCH` 分多次补齐(缺省保持、显式空串清除;密钥缺省或空串保持,
  非空替换;`DELETE /auth/providers/{id}/secrets/{key}` 是唯一的清除动作)→ 就绪后才能 `PUT .../status` 启用 →
  `DELETE /auth/providers/{id}?version=` 删除(系统入口 `AUTH_PROVIDER_IS_SYSTEM`;删除置墓碑、撤销存活绑定、删该入口的会话、销毁其密钥、审计 `auth.provider.delete`、复核恢复通道)。
- **两个权限(2026-09-25 裁决)**:`auth.provider.manage` 只管排布——名称、主次与顺序、推荐、图标、受众、启停与删除。
  新增入口、改配置字段(服务器地址、Client ID、身份映射等)与写入 / 清除密钥归租户权限 `auth.provider.trust.manage`:
  它决定谁能以谁的身份登录,默认只有 canonical tenant-admin(all-active)持有,别的角色要显式授予。一次保存同时改名称与配置
  就两个都要。两项都在租户锁内、写入事务里复核(用户类型的写入对 `auth.user-type.manage` 同样锁内复核)。
  `GET /auth/providers` 带 `capabilities { canManage, canManageTrust }`,页面据此不渲染用不了的控件。
- **身份命名空间锁**:驱动用 `identityNamespaceKeys` 点名「说明这些账号属于谁」的配置键(CAS 的服务器地址与读人方式、
  OIDC 的 issuer、client 与全部端点、GitHub Enterprise 地址)。
  只要该入口说过话——有过任何绑定(含已撤销),或有过一次成功登录——这些键不可再改(`AUTH_PROVIDER_IDENTITY_NAMESPACE_IN_USE`):
  已存的 subject 会开始指向别家的账号;按用户自己的字段找人的入口(CAS 按业务编号)根本不存绑定,只等绑定就永远不锁,
  换一台服务器就能替已经登录过的人作答。锁住后要换服务器只能新建入口(2026-09-25 裁决)。
  两问都在**租户锁内**、只在本次保存确实改动身份键时问:「有过绑定」照旧(绑定取租户锁);「有过成功登录」走部分索引
  `idx_sign_in_events_provider_success (tenant_id, provider_id) where outcome = 'success'`(迁移
  `20260925110930_sign-in-success-by-provider`),从未有人登录过的入口是一次空查找,不再扫该租户的全部登录历史。
  登录写会话的事务先对租户行取 `FOR KEY SHARE`,所以保存等锁期间写完的登录会被这一问看见;保存先拿到锁的,登录排在它后面。
  (此前为避免锁内全表扫描曾把这一问挪到锁外,等锁的那段时间里第一次登录看不见,该取舍随索引一并撤销。)
- **密钥永不回显**:`GET /auth/providers/{id}` 只说某个密钥「已存/未存」,成功响应与审计 details 里不得出现
  `clientSecret|refreshToken|accessToken|password` 这类字段名,由 `tools/tests/secret-disclosure.test.ts` 守。
- **「无法解密」不等于「未填写」(2026-09-25 裁决 #29)**:密钥存在但 AEAD 打不开(主密钥换了,或行被改过)时,readiness 给出
  `{kind:'secret-unreadable', key}` 缺口——入口不就绪、不出现在匿名登录页、`resolveProvider` 解析不到;详情的 `secrets[].readable`
  为 false,管理端提示「密钥无法解密,需要重新填写」;**原密文保留,不自动清除**,重新填写即覆盖。服务不因此拒启(要给修复留入口);
  启动时 `auth/entrance-secrets` 钩子逐个打开所有入口密钥,每个打不开的记一条 Warn,全部或至少 3 个同时打不开时再记一条 Error,
  提示 `QUALY_SECRETS_MASTER_KEY` 可能与写入时不同。钩子只报告,自身失败也只告警。暂不做主密钥轮换工具。
  这样的入口仍是 `active`,而「在用即就绪」的复核只拒绝**本次写入新开的缺口**(写入前后比较 `missing`):改名称、改与密钥无关的
  配置照常保存,只持有 `auth.provider.manage` 的人也能改名;清除这把密钥会把缺口从「无法解密」变成「未填写」,仍被拒绝。
  重新填写密钥归 `auth.provider.trust.manage`。

## 租户寻址、公开地址与一次性 flow(2026-09-23 定案)

- **匿名租户是解析器**(`AnonymousTenantResolver`):登录页列哪些入口、一个 provider code 指向哪一行、一次证明说的是谁,都问它。
  最初的实现是单租户;2027-01-01 起按地址区分机构(`addressedTenantLayer`,停用、过期或不存在即 `TenantUnavailable`),只换了这一层,
  驱动与 sign-in 都没有改。它读请求上下文里**已解析**的地址(`RequestContext.addressed`),不读原始 Host 头——代理层没算进去之前,Host 不是证据。
  见[机构](../architecture/tenancy.md)。
- **公开地址也是解析器**(`PublicOriginResolver`,`QUALY_PUBLIC_URL`,机构的地址由它加上标识得出):**必须是纯 origin**(绝对 http(s),无路径/查询/片段/凭据;生产必须 https),
  格式错即拒启。开发环境使用[本地前端的默认地址](../deployment.md)。**生产必填,缺失即拒启**(2026-09-25 裁决 #15):
  找回密码、验证邮箱、改邮箱的邮件链接与第三方登录(CAS / GitHub / OIDC)的回跳都用它,所以不设或为空时生产进程在配置阶段就拒绝启动
  (`PUBLIC_URL_REQUIRED`),不再「启动后只告警」。`deploy/.env.example` 把它写成必填项;冒烟与镜像检查给一个不解析的
  `https://qualy.invalid`。**回调地址绝不从请求推导**:
  代理后面请求说什么都行,据此拼出的 callback 是攻击者能指向别处的 callback。
- **Cookie 仍是 host-only**(`__Host-` 前缀),永不设父域 Domain;公开 Auth URL 第一版保持不带租户段。
- **驱动声明 `callback`** 即表示「会把人送走、还要送回来」:该类型的入口未配置公开地址时 readiness 不通过(`{kind:'public-origin'}`),
  因而不能启用;生产启动时若发现这样的入口在用,拒启并点名(开发告警)。`GET /auth/providers/{id}` 的 `callbackUrl` 就是拼好的绝对地址,给管理员填到对方系统里。
- **一次性 flow**(`auth_flows`):32 字节随机 state 只存 sha256;10 分钟有效;purpose = `login | bind | trial`,bind 与 trial 必须钉住发起时的用户与会话
  (`chk_auth_flows_owner`,会话被删即级联删 flow)。`consumeFlow` 在**一个事务内**条件消费(`consumed_at is null and expires_at > now()`),
  然后校验同一入口、bind 与 trial 校验会话仍存活;**规则内的拒绝提交「已烧毁」**并返回 `AuthFlowRejected { reason }`
  (`unknown | expired | consumed | provider-mismatch | session-mismatch`),只有缺陷整体回滚。
  payload(verifier、nonce)经 secrets 的 `seal/open` 封装,AAD 固定为该 flow 自己的身份,挪到另一条 flow 上就打不开。
  入口删除把未消费的 flow 标记为已消费;人被删除时其会话消失,挂在会话上的 flow 随之级联删除。
  返回路径只接受本应用内的路径(`safeReturnPath`),绝对 URL、协议相对 URL 一律丢弃。
- **测试登录**(purpose = `trial`,2026-12-27):管理登录方式的人用自己的账号走完整个流程,入口未启用时也可以。
  - 走的是登录的同一条路:同一个 start / callback 路由、同一套协议校验;只在最后一步不同,由 `concludeTrial` 记下结果,
    **不建立也不改变会话,不写登录记录,不记审计**(没有改变任何配置)。
  - 发起是一次写请求 `POST /auth/providers/{id}/trials`,权限与保存登录方式相同(`auth.provider.manage` 或 `auth.provider.trust.manage`),
    并要求必填配置完整;它与绑定一样先准备一条 flow,`start?intent=trial` 只接受本站发起、由这个浏览器准备过的那一条。
  - 未启用的入口对其他人仍然不可用:`resolveProvider` 只有在带回的 state 属于该入口一条未用过的 trial 时才放行。
  - 驱动报告走到哪一步(`departure | return | proof`)、对方给出的错误代码、对方返回的属性和用来识别用户的值;
    这个人是谁、是否停用、是否在适用范围内由核心回答。登录时这些原因不告诉登录者,测试时要告诉管理员,这是两者唯一的差别。
  - 结果封存在同一条 flow 的 `payload_sealed`(另一个 AAD),最多 40 项属性、每项 200 字;只有发起测试的会话能读,
    一小时后不再可读,行随 flow 一起清理。
  - 驱动声明 `trial` 才能测试;平台自带的邮箱密码没有另一方,不提供。

## 出站、限流、上游凭据与入口字段(2026-09-23 定案)

外部登录驱动(CAS / GitHub / OIDC)站上来之前先铺好的四块地基。驱动不自己做这些事,只调 core。

- **出站只有一个口子**(`AuthOutbound`,契约在 `@qualy/auth-contract/outbound`,实现 `auth/src/server/outbound.ts`):
  驱动不许自己 fetch。生产只许 https;URL 带凭据或 fragment 直接拒;**不跟随重定向**(3xx 原样作为答复返回,
  上游把服务端引到别处就是引到没人检查过的地方);超时默认 10s、响应体上限默认 1 MiB。
  **地址检查与连接是同一次解析**:主机名解析一次、每个候选地址都过检查,然后经 undici `Agent({connect:{lookup}})`
  把连接钉在这些地址上,TLS SNI 与 Host 仍是原主机名——「先解析检查、再普通 fetch」会在第二次解析时被 DNS rebinding 换掉地址。
  一个名字只要有一个地址落在内网,整个名字就算内网。
- **内网是部署的决定,不是租户的**:`QUALY_AUTH_PRIVATE_PROVIDER_ALLOWLIST`(主机名 / 地址 / CIDR,逗号分隔,缺省空;
  条目格式错即拒启)。回环、未指定地址、link-local、云 metadata(169.254.169.254、100.100.100.200、fd00:ec2::254)
  **写进名单也永远连不到**;保留段(组播、文档段、基准测试段)同样拒绝。开发态放行回环(本机的假 CAS / 假 OP),生产永不。
  拒绝原因(`OutboundRefused.reason`)只点名规则,不复述地址。
- **trace 里没有 query**:平台 tracer 在请求入口抓住 request、结束时才写 `url.full`/`url.query`,插件层拦不住;
  所以 api-kit 用 `HttpMiddleware.TracerDisabledWhen` 关掉平台 span,自建 server span(method、`http.route`、不含 query 的
  path、status、继承 traceparent)。`?ticket=`、`?code=`、`?state=` 因此不进任何导出的 span——与访问日志「query 永不入日志」
  同一条规则,不需要按插件维护路径清单。OTLP 钉住测试断言导出的 span 里找不到这些值。
- **限流是 PostgreSQL 里的固定窗口**(`auth_rate_limit_buckets(tenant_id, scope, key_hash)`,一条原子 upsert 计数,
  窗口过期即从 1 重新计)。不引 Redis:进程内计数重启就清零、多进程各数各的。旧桶在计数时顺带清扫(每进程每 100 次一扫,
  每次至多 500 行,闲置超过 24 小时的桶)。计数分两种语义,类型上分开(`HardLimitRule` / `RiskRule`):
  hard 超限答 429 `TOO_MANY_ATTEMPTS { retryAfterSeconds }` + `Retry-After`,多桶同时超限答最长的等待;
  risk 只回答「这一次是否要先过 CAPTCHA」,**永远不产生拒绝**。
- **本地登录的风险模型(2026-09-24 起,docs/archive/designs/captcha-design.md §12–24)**,全部在任何账号查询与 Argon2 之前、admission 时原子计数:
  - 「入口 + 来源地址」hard 300 次 / 5 分钟——资源熔断,不是安全参数;校园 NAT 下一个地址背后是成百上千人,IP 不等于一个人。
  - 「入口 + 来源地址」risk:前 20 次不要求,之后要求 CAPTCHA。
  - 「入口 + 邮箱」risk:前 5 次不要求,之后要求 CAPTCHA;**邮箱永远没有 hard limit**——匿名攻击者只能给某个账号增加
    摩擦,不能让它凭正确密码登不进去。在 admission 时计数(不是等密码错了再记),所以边界上的并发 burst 只有前 5 个
    免于 challenge;邮箱存在与否、有无密码都在同一时刻、同一个桶计数,不泄露账号是否存在。
  - 密码正确 → **先**清掉该邮箱的 risk,**再** `completeLogin`;账号被停用等状态拒绝时 risk 也已清掉,那不是攻击。
    通过 CAPTCHA 不清 risk,一次 proof 只保护一次密码尝试。
  - 读不出来源地址:所有这类请求共用「入口」一个 hard 桶(3000 次 / 5 分钟,整个入口的最后 CPU 熔断,明显宽于单地址),
    risk 从第一次起视为升高;每进程 warn 一次,此后计 metric `qualy.auth.sign_in.unknown_address`——生产里它不是涓流就说明
    代理或转发链配置有问题。
  - 发起重定向(CAS/OIDC/GitHub)按「入口 + 来源地址」hard 300 次 / 5 分钟,不需要 CAPTCHA:Qualy 不校验它们的凭据,这只是防无限写 flow 行。
  - **「来源地址」一律按 network key 计(2026-09-25 裁决 #14)**:IPv4 按 /32(地址本身),IPv6 按 /64
    (`auth/src/server/network.ts` 的 `networkKeyOf`)。一台机器通常就握着一整个 /64、每个请求都能换源地址,按完整地址计数等于
    每换一次就重新拿一份免验证码额度;/64 才是 IPv6 上「一个出口」的宽度。登录的地址 hard / risk、发起重定向、找回密码的地址
    hard / risk 共用这一个键。**只有纯地址规则这样聚合**:含邮箱的键不变,不做「邮箱 + 网段」(那会让同一校园出口后的人互相锁号,
    captcha.md §14 反对的正是它);地址规范化归 auth,captcha 插件不认识地址,只收「这一次要不要挑战」的结论。
  - **入口级风险(同裁决)**:同一入口的错误凭据(查无此人、没有密码、密码不对;账号停用或上游拒绝不算)在固定窗口内累计
    300 次 / 10 分钟,则该窗口剩余时间里这个入口的每一次尝试都先过 CAPTCHA;窗口到点结束,下一窗口从零开始,
    持续攻击也只能让挑战一个窗口一个窗口地出现,不会无限续期(防 CAPTCHA DoS),它只升级验证码、永不拒绝。失败时计数、admission 时只读,
    并发 burst 可以越线几次,那几次仍逐个过地址与邮箱两条规则。分布式轮换(很多 /64 或 IPv4 僵尸网络、每个都在自己的阈值下)
    靠的就是这一条。
  - 以上阈值是起点,待 Argon2 benchmark、校园出口峰值估计与遥测后再冻结。
  - **CAPTCHA**:默认 provider 为 ALTCHA(本地 PoW,`@qualy/plugin-captcha-altcha`,2026-09-24 与能处理 428 的登录页同笔启用);
    没有 provider 的部署风险触发一律放行(启动时 WARN 一次),那样的部署对分布式撞库的防护弱于有 provider 时。
- **找回密码(2026-09-24 起,docs/archive/designs/captcha-design.md §25–30)**与登录是不同模型:它限制的是发给别人的邮件,不是能否登录,所以可以对邮箱设 hard 配额。
  顺序:规范化邮箱 → 「来源地址」(network key)hard 100 次 / 15 分钟 → 地址 risk(前 5 次不要求)+ 邮箱 risk(一小时内第 2 次起要求,与登录一样在
  admission 时原子计数,并发请求只有第一个免 challenge)→ 需要时过 CAPTCHA(purpose `auth/password-reset`,binding 为规范化邮箱)→
  **过了 CAPTCHA 才**计「邮箱」hard 3 封 / 小时(第 4 次 429 且不发信)→ 才查账号。账号存在、不存在、邮箱未验证、没有本地密码走完全相同的前段。
- **reset 链接不再互相作废**:新请求不 retire 旧链接(否则陌生人每隔几分钟请求一次就能让受害者手里的链接永远失效);任一链接真正改密后,
  在同一租户锁内作废其余全部 reset 链接;改邮箱照旧作废发往旧地址的链接。验证邮箱 / 换邮箱的链接仍是新替换旧。
- **其余 hard 限额不变**:本人发送验证 / 换邮箱邮件 5 次 / 小时;本人改密码试当前密码 10 次 / 15 分钟。
- **桶键是 keyed digest**:`Secrets.fingerprint(scope, value)` = HMAC-SHA256,密钥由主密钥经 HKDF 派生
  (info `qualy/secrets/fingerprint/v1`,加密密钥从不兼作 MAC 密钥),scope 参与计算做域分离。表里看不出试过哪些邮箱,
  没有主密钥也无法离线比对猜测。
- **上游凭据归 session**(`session_auth_grants`):`completeLogin({ grants })` 在同一事务里写 session、sign-in event、
  binding touch 与 grant;明文经 `Secrets.seal` 封装,引用为 `(tenant, 'session-grant', sessionId, '<providerId>:<kind>:v1')`,
  挪到别的会话就打不开;会话删除级联删除 grant。**当前没有任何驱动写 grant**:CAS 的 `checkAliveTicket` 这一轮不保存,
  等 SLO / 会话存活检查真的要用时再接。
- **自助绑定只有一个写口**(`bindSubject`):人来自驱动刚消费的 bind flow(core 在锁内复查该 flow 确实由本入口消费、
  钉着同一人同一会话),绝不来自回调参数。同一事务内检查入口在用、人存活且受众接纳、本入口尚无存活绑定、subject 未被他人占用,
  写绑定并审计 `auth.identity.bind`。`completeLogin` 的 `bindingDisplayLabel` 在每次登录时刷新绑定的展示名(GitHub 改名等)。
- **flow payload 可以是工厂**:`startFlow({ payload: (state) => … })`,core 先生成 state 再调工厂、seal、一次 INSERT。
  CAS 要把「签发时带 `?flow=<state>` 的 service 原字符串」存进 payload,回来时逐字校验。
- **入口字段表达力**:`EntranceField` 除 text / url / secret 外有 `choice`(options + 默认值)、`toggle`、`number`
  (min / max / step);`visibleWhen { field, equals }` 只支持同表单内的标量相等,`section: basic | advanced`。
  存储按类型解析(choice 字符串、toggle 布尔、number 数值),未设置即默认值;**不可见字段不参与 required 判定**,
  详情回显含默认值的有效值;驱动可声明 `prepareConfig`,在可见的有效值上校验并派生设置(例如 CAS 按协议档位展开端点),
  core 存在 `config.derived` 下。

## CAS 驱动(2026-09-23 定案)

`@qualy/plugin-auth-cas`:tenant-managed 入口,按 `User.businessNo` 找人,不建绑定、不建号、不改人。

- **配置按协议档位展开**:管理员填服务地址 + 协议(CAS 3.0 缺省 / 2.0 / 1.0 / 自定义)+ 人员编号来源(登录名缺省 / 指定属性,
  可选「没有该属性时改用登录名」)+ 高级里的「每次都要求重新输入密码」(`renew`)。`prepareConfig` 把档位展开成明确端点
  (`loginUrl`、`validateUrl`、请求方式、返回格式、身份规则)存进 `config.derived`,运行时只读展开结果——之后改了档位的默认路径,
  在用的入口不会被悄悄挪走。回调只收 GET(不向服务器要 `method=POST` 的登录)。标准档一律 GET、XML(CAS 1 为文本);「自定义」档可逐个覆盖登录与校验地址、改用 POST 表单、
  指定返回格式(自动 / XML / JSON)。没有 logout 地址:本产品不做 CAS 登出与 SLO,存一个没人读的设置只会误导管理员。
- **身份命名空间键(2026-09-25 裁决)**:`serverUrl`、`protocol`、自定义档的 `loginUrl` / `validateUrl`、`identitySource` /
  `identityAttribute` / `identityFallback`——相信哪台服务器、从它的答复里哪一处读出人员编号。CAS 不存绑定,所以入口有过一次成功登录
  即锁定(见「身份命名空间锁」);`renew`、校验请求方式与返回格式不改变「认谁」,不在其列。
- **service 只写一次**:发起时用 flow 的 payload 工厂把「回调地址 + `?flow=<state>`」写成字符串存进 flow,跳转与校验都用这同一个
  字符串,绝不回调时重新拼。flow 防串线与 CSRF,CAS 自己防 ticket 重放,两件事不重复。
- **只收 ST**:回调里的 ticket 必须是 `ST-` 开头的可打印 ASCII(≤256),PT/TGT 或没有 ticket 一律拒绝且不去问服务器。
  校验地址即使是 `/proxyValidate` 也只是兼容服务器,**不支持 Proxy Ticket 登录,不申请也不保存 PGT**。
- **解析**:响应体 ≤256 KiB、必须是合法 UTF-8;XML 先拒 `<!DOCTYPE` / `<!ENTITY`、预扫描嵌套 ≤32 层、`XMLValidator` 判定良构,
  再交给 fast-xml-parser(`processEntities:false`、不推断类型、`preserveOrder` 保留前缀与重复、`maxNestedTags`);实体只手工解
  五个预定义与数字引用,其余即不可读。解码**认结构不认前缀**:根的 local name 必须是 `serviceResponse`,它唯一的子元素是
  `authenticationSuccess` / `authenticationFailure`,success 下恰好一个非空 `user`、至多一个 `attributes`;属性两种写法都收
  (`<id_number>…</id_number>` 与 `<attribute name value/>`),**名字原样、不折叠大小写,重复值全留**。`auto` 只读这一次答复,
  不拿同一张 ST 换格式重试;JSON 只在管理员明确选择时才请求。这些安全用例在 `auth-cas/tests/protocol.test.ts` 永久保留,
  fast-xml-parser 升级时它们就是 parser contract。
- **失败回到登录页**:`/login?error=<CODE>`(限流再带 `retryAfter`),码只有:`AUTH_METHOD_UNAVAILABLE` / `AUTH_FLOW_REJECTED` /
  `AUTH_PERSON_NOT_FOUND`(契约 `@qualy/auth-contract/sign-in-failure`,各重定向驱动共用,auth 翻译)与 `AUTH_CAS_TICKET_REJECTED` /
  `AUTH_CAS_UPSTREAM_UNAVAILABLE` / `AUTH_CAS_RESPONSE_INVALID`(CAS 自有)。账号停用、不存在与属性缺失对外同一个码,精确原因只进
  sign-in 记录(新增 `external-rejected` / `external-unavailable` / `external-invalid`)。
- **什么都不留**:ticket、服务器答复原文、属性都只活在这次请求的内存里,不写日志、不进 span(query 本来就不进)、不持久化;
  服务器拒绝时日志只记它的错误码。`checkAliveTicket` 之类上游会话凭据本阶段不保存。
- 仓库里的 CAS fixture 全部是合成数据;真实学校的联调按 docs/notes/cas-manual-check.md 人工做,不进 CI。

## GitHub 驱动(2026-09-23 定案)

`@qualy/plugin-auth-github`:**自写的薄 OAuth Web Flow**(不用 openid-client,那只服务 OIDC):授权码 + **强制 PKCE S256** + state
(state 就是 flow 的 state,verifier 封在 flow 的加密 payload 里)→ `POST /login/oauth/access_token`(带 verifier 与签发时的
redirect_uri)→ `GET /user` → `subject = String(user.id)`、展示名 = `user.login`。三个请求全部经 `AuthOutbound`。

- **不要任何 scope**(公开资料就够),`allow_signup=false`;**access token 只用于那一次 `/user`,随即丢弃**,不存 refresh token,
  不进 `session_auth_grants`,不写日志。GitHub Enterprise Server 在高级设置里填地址(`/api/v3/user`),它是身份命名空间
  (`identityNamespaceKeys: ['enterpriseUrl']`),有过绑定后不可再改。
- **登录**:按 subject 找绑定,找到就 `completeLogin`(同时用当前 login 刷新绑定的展示名——GitHub 改名常有);找不到是
  `AUTH_EXTERNAL_ACCOUNT_UNBOUND`,提示先用别的方式登录再到「我的 → 登录与安全」绑定。**绝不按 email 或 login 自动匹配或建号。**
- **绑定**:从「我的 → 登录与安全」先发起受身份声明保护的准备请求，再同源导航到 `start?intent=bind`。
  准备凭证只放在短期 HttpOnly cookie 中，单次消费并绑定入口与会话；正式 flow 也钉住发起人与会话，回来后由 core 的
  `bindSubject` 写入(人来自已消费的 flow,不来自回调参数)。
  失败回到发起页并带码:`AUTH_BINDING_SUBJECT_TAKEN` / `AUTH_BINDING_ALREADY_BOUND` 等。自助入口接口给出 `bindHref`
  (驱动的 `binding.start`,同源路径才收)。
- 其他失败:GitHub 拒绝或用户在授权页取消 → `AUTH_GITHUB_REJECTED`;换 token 或取用户失败 → `AUTH_GITHUB_UNAVAILABLE`;
  state 不认得 → `AUTH_FLOW_REJECTED`。

## OIDC 驱动(2026-09-23 定案)

`@qualy/plugin-auth-oidc`:协议交给 openid-client 6.8.8(discovery、授权码 + PKCE S256、nonce、state、ID Token 的
issuer / audience / 时间校验、UserInfo),**它的每一个请求都经 `customFetch` → `AuthOutbound.asFetch`**(discovery、token、
JWKS、UserInfo 一个都不走默认 fetch;出站端口为此多了一个 Fetch API 形状的入口,与 `fetch` 同一条检查与钉地址路径)。

- **ID Token 验签**:token 端点直接返回的 ID Token 按协议可以只靠 TLS 担保,这里仍用 `enableNonRepudiationChecks`
  对着 JWKS 验签——开发机允许明文 http 时连接担保不了什么,签名不看来路。
- 配置:`issuer`、端点来源(自动发现缺省 / 手动填授权、令牌、JWKS、可选 UserInfo)、`clientId`、`clientSecret`;
  高级:scopes(缺省 `openid profile email`,`openid` 永远在)、客户端认证方式(自动 / Basic / 请求体)、时钟容差(0–300 秒,
  缺省 60)。`identityNamespaceKeys` 为 issuer、clientId(pairwise sub),**以及端点来源与全部端点**
  (discoveryMode、authorizationEndpoint、tokenEndpoint、jwksUri、userinfoEndpoint,2026-09-25 补齐):与 CAS 同一个信任根缺口——
  有绑定之后把 jwksUri 指向自己的密钥集,就能以被锁住的 issuer 名义签出任意 sub、冒充已绑定的账号。scopes、客户端认证方式、
  时钟容差不改变「认谁」,不在其列。GitHub 核对过:全部端点只由 `enterpriseUrl` 推出,它已在锁内;clientId 换成别的 OAuth 应用
  也拿不到别人的账号 id,不锁。
- 配置对象按「入口 id + version」缓存(至多 64 个,失败不缓存),保存设置即换 key 自然失效。
- **subject 只认 `sub`**,绝不用 email / preferred_username;展示名依次取 ID Token 的 preferred_username / name / email,
  都没有才问 UserInfo(`sub` 必须一致,否则不用),UserInfo 失败只丢名字不挡登录;每次登录刷新展示名。
- 失败:校验不过或用户取消 → `AUTH_OIDC_REJECTED`;出站拒绝、网络失败或对方 5xx → `AUTH_OIDC_UNAVAILABLE`。
  登录 / 绑定 / 未绑定的处理与 GitHub 同一套(`bindSubject`、`AUTH_EXTERNAL_ACCOUNT_UNBOUND`,不按 email 匹配、不建号)。
- 不做:OIDC 登出 / 前后通道登出、refresh token、`offline_access`。

## 邮件(2026-09-23 定案)

`@qualy/plugin-mail` 是能力(照 storage 的形状):后端插件用 `Mail.backend({ code })` 声明、在自己的 layer 里注册进 `MailBackends`,
屏障检查「声明的都注册了、默认后端已安装」;其余插件只拿 `Mailer.send({ to, subject, text, html?, replyTo? })`——
**模板与语言归调用方**,能力里没有「发重置邮件」这种方法。核心负责选后端、统一发件人、15 秒超时、统一失败
(`MailUnavailable { reason: rejected | unavailable }`)与指标 `qualy.mail.sent{outcome}`;**日志与 span 只有后端名与结果,
不出现主题、正文、链接或 token**。发件人 `QUALY_MAIL_FROM`(或 qualy.yml 的 `from`)生产必填,拒绝含换行的值。

`@qualy/plugin-mail-smtp`(nodemailer 10)是第一个后端:中继地址、端口、账号密码全部来自部署环境,不进 qualy.yml、
不进租户的 Secrets(那是租户托管入口专用;单一产品只有一个中继,差异是有意的)。TLS 三态 `implicit | starttls | none`,
生产缺省 starttls,`none` 须显式 `QUALY_MAIL_SMTP_ALLOW_PLAINTEXT=1`。启动不连中继。开发与 CI 用 Mailpit
(compose 的 `mailpit` 服务,SMTP 1025,收件箱 http://localhost:8025);契约检查在 `@qualy/plugin-mail/testkit`,
smtp 后端对着 Mailpit 跑同一套,CI 设 `QUALY_REQUIRE_MAILPIT_TESTS=1`,不可达即失败而不是跳过。

## 邮箱验证、密码找回、改邮箱与自助改密码(2026-09-23 定案)

- **一张表** `user_email_challenges(purpose verify | reset | change)`:token 32 字节随机,库里只存 sha256;`target_email` 的语义——
  verify = 签发时的当前邮箱(兑换时 `users.email` 必须仍等于它,否则「发链接后管理员改了邮箱」会把新邮箱误标为已验证)、
  change = 新邮箱、reset = null(库上 `chk_user_email_challenges_target` 约束)。有效期 verify / change 24 小时、reset 1 小时;
  兑换是一条条件 UPDATE(未消费、未过期、同 purpose)即原子消费;同一人同一 purpose 签发新链接时旧的一律作废;
  管理员改邮箱、兑换改邮箱时作废该人全部未用链接。
- **发信不与建链接同事务**:锁内建链接 → 提交 → 发信;发不出去就把该链接标为已用并记日志与指标,绝不 `BEGIN / INSERT / SMTP / COMMIT`。
  链接用 fragment(`/reset-password#token=…`、`/confirm-email#purpose=…&token=…`),token 不进任何服务端访问日志。
  SSR/RSC 延续这一约定：服务端输出不依赖 fragment 的稳定初始状态，水合后才读取 token，并通过既有 API 的请求体检查或核销。页面渲染不消费链接，也不为提前判断页面状态把凭据移入 query；需要在服务端读取的普通筛选参数仍使用 query。
  重置页打开即调 `POST /auth/password-resets/inspections`(token 在请求体,只读不消费),失效的链接当场说明,不等填完两遍新密码;
  读出 token 后用 `history.replaceState` 把 fragment 从地址栏去掉。兑换时照旧在锁内原子消费——打开时有效不代表提交时仍有效。
  邮件文案在服务端 `mail-copy.ts`(中英两份,按请求的 Accept-Language 首选语言选),由 `@qualy/plugin-mail` 发出。
- **找回密码** `POST /auth/password-resets`(匿名):先按来源地址(10 / 15 分钟)与邮箱(3 / 小时)计数,**无论邮箱存在与否同一句回答、同样的耗时**
  ——只对「邮箱已验证、在用、密码入口接纳」的人发信。**计数完成即回答**,查人、锁租户写链接、发信整体在回答之后另起 fiber
  (2026-09-25 起;此前查到人的请求要多走锁、写入与提交,耗时能区分地址有没有主人),后台失败只记日志。兑换 `POST /auth/password-resets/redemptions`
  用驱动的 `binding.prepare` 生成摘要(规则仍是 12–128),写入后**结束该人全部会话**,审计 `auth.identity.bind`(actor 为本人)。
- **自助改密码** `PUT /iam/self/password`:已有密码 → 必须给当前密码(驱动的 `binding.verify` 核对,按人 10 / 15 分钟计数)→
  写新摘要 → **结束其他会话、保留当前**;没有密码 → 邮箱必须已验证(`AUTH_EMAIL_UNVERIFIED`),且当前会话须**近期重新认证**
  (见下节,2026-09-25 起,`AUTH_REAUTHENTICATION_REQUIRED`),按人与改密同一个桶计数后才生成摘要;没有接纳本人的密码入口 →
  `AUTH_PASSWORD_UNAVAILABLE`。托管凭据的驱动因此多声明一个 `verify`。
- **验证邮箱** `POST /iam/self/email-verifications`(已验证则 `sent: false` 不发);**改邮箱** `POST /iam/self/email-changes` 发到**新**邮箱,
  **验证通过才替换** `users.email`(同时标为已验证、审计 `auth.user.update`);新邮箱被人占用 `USER_EMAIL_CONFLICT`;系统账户的邮箱只由 seed
  设定 `SYSTEM_ACCOUNT_PROTECTED`。两者按人每小时至多 5 封。发信失败对自助接口如实说 `AUTH_MAIL_NOT_SENT`。
  发起改邮箱(含从无到有地设置邮箱)要求当前会话**近期重新认证**(2026-09-25 起)。**兑换成功后**(2026-09-25 起):同一事务里结束该人的
  全部会话——链接若在本人的某个会话里打开(兑换接口挂 `Viewer`,读出的是本人),保留那一个;作废其全部未用链接;事务提交后另起 fiber
  给**旧地址**(仅当它曾被验证)发一封不带链接的通知(`mail-copy` 的 `email-changed`),发不出去只记日志,不影响更换本身。本人「退出其他会话 / 退出某个会话」在同一事务里作废待确认的
  改邮箱链接——怀疑会话被盗的人最自然的动作就是这个,预埋的链接不能活过它。这一步**先取租户行锁**,与在锁内签发改邮箱链接的请求串行:
  链接在它之前提交就一并作废,不会在作废之后才提交而漏网。
  **管理员改某人的邮箱**(`PATCH /iam/users/{userId}`)同样通知旧地址(仅当它曾被验证,2026-09-25 起):提交后另起 fiber 发
  `email-changed-by-administrator`,「各设备已退出」一句只在这次修改确实结束了会话时才写。
- **管理员代发验证邮件**(2026-09-26 用户裁决 #6):`POST /iam/users/{userId}/email-verifications`,链接与本人自发的是同一种
  (purpose verify,兑换规则不变),邮件用 `mail-copy` 的 `verify-by-administrator`,写明由管理员请求、末句面向「不认识该组织」的收件人。
  门控是「能管这个人的账号」:节点上的 `auth.user.manage` 加账号门(`requireAccount`),由 auth 的 users 服务以 `accountGuard` 交给
  EmailFlows,在签发链接的同一把租户锁、同一个事务里复核;查不到与够不着一律 `ACCESS_DENIED`。**与本人共用每人每小时 5 封的额度**
  (`mailBySelf` 按被验证人计),谁来要都不会让一个收件箱收到更多。已验证答 `sent: false` 不发信。发信**不记审计**:它不改变任何账号事实,
  滥用由额度承担。系统账户同样可发(不改地址)。**给自己的地址**(管理员在自己的用户详情里点「发送验证邮件」)处理器改走本人流程
  `requestVerification`:邮件按本人自发措辞,不说成「管理员请您确认」(2026-09-27,`email-address.test.ts` 经真实路由守住)。
- **管理员不能手动标记已验证**(同一裁决):`email_verified_at` 的含义是「本人证明过能收到」,它是找回密码、无密码者首次设密码、
  无密码者重新认证三件事的钥匙;把一个填错的地址手动标记为已验证,等于把找回密码的链接交给陌生人,而管理员本来就能直接设置 / 重置密码,
  这个开关没有收益。管理员侧只能看到验证状态、代发链接;更换地址照旧清空验证状态并作废全部未用链接(`users.update`)。
- 界面:`/reset-password`(无 token 时问邮箱,有 token 时设新密码)、`/confirm-email`(打开即兑换,按 token 去重只请求一次)两个 PUBLIC 页;
  本地登录表单的「忘记密码？」;「我的 → 登录与安全」(改 / 设密码、验证邮箱、改邮箱)。

## 近期重新认证(2026-09-25 定,用户裁决 #3)

会话只证明「某人某天登录过」,机房里没退出的电脑也是会话。决定「以后谁能进这个账号」的三件事——**改邮箱(含设置邮箱)、第一次设置本地密码、
新增外部账号绑定**——都要求当前会话在最近 **10 分钟**内重新证明是本人;其余自助操作不受影响,改密码仍只凭当前密码。

- **怎么证明由账号现状决定**(服务端 `GET /iam/self/reauthentication` 给出 `method`,浏览器照此开对话框):
  1. 在接纳本人的密码入口上有存活密码 → 输入当前密码(`PUT /iam/self/reauthentication {method:'password'}`,与改密同一个 `password:user` 桶);
  2. 没有密码、但邮箱已验证 → 向该邮箱发 6 位验证码(`POST /iam/self/reauthentication-codes`,与其他自助邮件同一个 `mail:user` 桶),
     在**发起的那个会话**里填回(`{method:'code'}`,按人 5 次 / 15 分钟,对了即作废,只对发起会话有效);
  3. 两者都没有 → 通过一个「每次都要求重新输入凭据」的入口重新登录(`method: 'sign-in'`,列出这些入口的起点);
  4. 连这样的入口也没有 → `unavailable`,界面提示联系管理员——**做不到可靠重新认证的入口,不允许仅凭会话改关键凭据**。
- **拒绝码**:缺少近期重新认证 `AUTH_REAUTHENTICATION_REQUIRED`;用错方式(有密码却要验证码等)`AUTH_REAUTHENTICATION_METHOD_UNAVAILABLE`;
  验证码错或过期 `AUTH_REAUTHENTICATION_CODE_INVALID`。
- **「重新登录」算不算**:驱动声明 `provesPresence(provider)`——这个入口**能否**证明「人此刻在键盘前」,只决定它会不会被列为
  重新认证的方式(驱动必须声明 `reauthenticate(code)` 起点,普通登录起点不能证明发起账户)。本地密码入口恒为真(刚输入过密码);CAS 只在该入口配置了
  「每次都要求重新输入密码」(`renew`,跳转与校验两处都带)时为真;**OIDC 为真(2026-09-25 裁决 #31)**:重新认证起点
  `?intent=reauthenticate` 让授权请求带 `prompt=login`、`max_age=0`,flow 的密封 payload 记下发起时刻,回调时 ID Token 的
  `auth_time` 不早于发起时刻(减去该入口的时钟容差)才算;对方凭旧会话放行或不给 `auth_time`,返回原会话但不算重新认证
  (记一条 Info)。普通 OIDC 登录不带这两个参数,也不算。GitHub 不声明(OAuth 没有可靠的「重新输入凭据」语义)。
- 外部重新认证将起始账户与会话密封在一次性 flow 中;返回时必须仍是该会话、外部身份必须对应同一账户,事务再次锁定并核验起始会话仍有效。成功时更新该会话的近期认证状态和驱动提供的授予,沿用登录记录,不发送新会话 Cookie,避免迟到的响应覆盖另一标签页的新会话。普通登录保持原有切换账户语义。
- **这一次登录是否证明了在场,由刚完成校验的驱动说**:`completeLogin({ present })`,本地密码恒为 true,CAS 按**校验票据时用的**
  设置里的 `renew` 给出,OIDC 按上面的 `auth_time` 判定;核心只采信这个值,不再事后另读入口配置推断(配置可能在两次读取之间被改)。
  为 true 时在新会话上直接记下重新认证,所以刚用密码登录的人 10 分钟内改邮箱不会被再问一次。
- **状态放在哪**:会话上的一条核心自有授予 `session_auth_grants(kind = 'qualy:reauthenticated')`,`expires_at` 即有效期;待填的验证码是
  `kind = 'qualy:reauthentication-code'`(密封存放,10 分钟)。两者都随会话级联删除——退出、被结束、过期即失效。`qualy:` 前缀归核心,
  驱动交来的授予若用这个前缀,`completeLogin` 按缺陷拒绝。没有新增表或列(复用已有表,不触发数据层冻结规则)。
- **在哪里检查**:改邮箱在租户锁内、计数之前检查;首次设密码在生成摘要之前检查;绑定在 `startFlow` 建 bind flow 时检查(flow 钉住会话,
  10 分钟内回来即可,不在回调时再查)。重新认证本身不写审计:它不改变账号的任何事实,失败次数由限流桶承担。

## 用户中心的自助接口(2026-09-23 定案)

- `/iam/self/*` 只要登录,**不带任何用户 id**:问的永远是 session 的主人,与 `/iam/users/{userId}/*` 的管理接口分权,
  不共享路由也不共享授权(只共享展示组件)。
- `GET /iam/self/entrances` 只列**在用、就绪、受众接纳本人**的入口;凭据永不出现,只说有没有。
- **自助解绑**只针对本人自绑(`binding.mode = 'self'`)的外部账号;密码由管理员管理(`AUTH_BINDING_UNSUPPORTED`),
  系统账户一律 `SYSTEM_ACCOUNT_PROTECTED`。租户锁内先撤销、再按撤销后的状态复核「仍有一条可用登录方式」
  (密码入口要有凭据、按字段找人的入口要本人有该字段、自绑入口要有绑定),没有就 `AUTH_LAST_WAY_IN` 整体回滚——
  想换一种方式的人先绑新的再解旧的。通过被解绑账号登录的会话全部结束;当前会话若在其中,响应 `signedOut`，令牌不再可用。
  审计 `auth.identity.revoke`,actor 为本人。

## 恢复通道(2026-09-22 定案)

- 每个租户的系统账户(`system-account` 类型)永远保有平台 local 入口上的一条可用登录:有邮箱、有存活密码凭据,入口在用且受众接纳系统类型
  (`recoveryChannelIntact`,auth 内唯一实现)。
- Provider 停用 / 改受众在写后同事务复核,不满足即 `RECOVERY_CHANNEL_REQUIRED`;系统账户的绑定撤销、邮箱修改、停用、删除本就 `SYSTEM_ACCOUNT_PROTECTED`。
- rbac 的 `LAST_ADMINISTRATOR` 只数「有效授予 + 用户启用 + 类型启用」的持有人,不再推断能否登录(那取决于各驱动)。
- auth 在 Assembled 屏障注册启动检查:存活租户的恢复通道不完整时告警,点名租户与要跑的命令(`qualy tenant admin <标识>`)。
  原来是生产拒启;有多个机构以后,一个机构不能自救不应当让其他机构也停止服务(2027-01-01,§32.148)。
- 系统账户的管理员授予目前可被撤销(rbac 对它没有特殊保护);恢复通道只保证能登录,是否再保护其权限待裁决。

## 用户删除是终态；邮箱归 User（2026-09-22）

- **删除不可恢复**。`users.deleted_at` 只是墓碑：授予、批次记录、审计事件按 id 引用它，所以行保留；除此之外的一切读取
  （名册、详情、选择器、写入守卫、`UserProvisioning.byBusinessNo`）都当它不存在：读取答 `USER_NOT_FOUND`，
  写入与对不存在、够不着的人一样答 `ACCESS_DENIED`（2026-09-25 起，见「管人边界」）。恢复接口、
  `auth.user.restore` 权限（迁移删除目录与角色勾选）、`USER_NOT_DISABLED` / `USER_DELETED` 均已移除；
  `auth.user.restore` 审计动作保留声明、列入 `audit-actions` 门禁的 `RETIRED`，旧事件仍有名字。
- **业务编号与邮箱只在存活用户中唯一**（`uq_users_tenant_business_no` 保名改谓词，`uq_users_tenant_email_live`），
  删除即释放。同一个人被删除后重新导入就是新的 `user_id`：旧综测、旧授权、旧审计仍指向旧行，历史永远按 id 引用，
  不经编号或邮箱反查人。
- **删除入口** `DELETE /iam/users/{userId}?version=`：在该人节点同时持有 `auth.user.manage` 与 `auth.user.delete`，
  正常或停用状态都可直接删（不再强制先停用）；一个锁定事务内撤销授予、撤销身份、结束会话、置 `deleted_at` 与
  `enabled = false`、写 `auth.user.delete`，最后按提交后的状态复核「至少一个管理员」，不满足则整体回滚。系统账户不可删。
  目录导入的撤销走同一套（`retireUsers`）。
- **邮箱是 User 的属性**，不是某个登录方式的标识：通知收件、邮箱密码登录的登录名、(之后的)找回渠道都引用
  `users.email`，不存第二份。入库统一 trim + 小写（`@qualy/auth-contract/email` 的 `normalizeEmail`，契约层与服务层共用，
  库上有 `chk_users_email_normalized`）。`email_verified_at` 表示「本人证明过能收到」，任何改动都清空它；原样重述不算改动。
  系统账户的邮箱只由 seed 设定，API 修改一律 `SYSTEM_ACCOUNT_PROTECTED`；业务编号同样冻结，且不看当时是否装配了
  按业务编号找人的入口——今天写进去的编号，会在日后启用 CAS 时替它的主人打开系统账户的门。
- 界面不再显示「账号数」：有的登录方式根本不保存绑定（按学工号对应），绑定数推不出「能不能登录」。详情改显示
  「最近登录」（取 `sign_in_events` 最近一次成功，任何登录方式都会写）。

## 管人边界（2026-09-25 裁决）

- 「对人的权限就是对其所在节点的权限」只管**记录**：姓名这类普通资料，在该人节点持有 `auth.user.manage` 即可改。
- **账号**另有一道门。对他人改邮箱、改业务编号、改用户类型（类型决定哪些入口接纳此人）、设置 / 重置 / 撤销登录凭据
  （含代设密码时的强度试算）、停用与重新启用（恢复服务等于交还其全部授予）、调动、删除（含目录导入撤销的逐人退休），
  要求该人**当前每一条有效授予**都是操作者此刻能合法授出的：问的是「假如这条授予不存在，操作者现在能不能把它授给这个人」，
  不是比较权限集合大小。
  - 「有效」= 在效（未撤销、在有效期内），**不论角色此刻是否停用**（2026-09-25 裁决 #32）：已停用角色的授予今天不授予任何东西，
    但角色一旦重新启用就原样恢复，而重新启用角色时不会回头检查谁在停用期间改过持有人的账号——不计入就是一条潜伏的越权路径。
    resource-scoped 授予同样算（它在该资源内就是权力）；已撤销、已过期的授予不算。
  - 逐条走授予路径里「关于授出者」的三问：授予管理权覆盖该锚点与 coverage（`mayAdministerGrantsAt`）、管理员角色只由管理员授撤
    （`mayAdministerRole`）、任命规则（`mayAppointRole`，canonical tenant-admin 豁免）。不问持有资格——那是持有人的事实。
  - 判定只有一份，在 rbac：`Rbac.mayConferHoldings`，与 `grantRole` 共用同一个 `mayConfer`；auth 在租户锁内、写入事务里调用，
    不满足答 `ACCESS_DENIED`。本人的账号不受此限。
- 能力走服务端：`GET /iam/users/{id}` 带 `accountManageable`，`GET /iam/users/{id}/entrances` 的 `manageable` 同一判定；
  详情页据此不显示调动与停用 / 删除，编辑资料锁住登录信息字段、只发姓名。
- 写接口对无权者不区分「不存在」与「无权」：查不到、已删除与够不着的人一律 `ACCESS_DENIED`（同一个 reason），与读接口
  「不存在与不可读不可区分」同一原则；授权判断先于版本、系统账户与演示账号检查。

## 深链、会话过期与登录页（2026-09-24 定）

原则:**manifest 只回答「这个身份能看到什么」;匿名身份遇到无法定位的地址不下结论,先登录;身份确定之后,无法定位的地址才是「无法访问」。**
不为路由恢复下发完整路由表。

- manifest 带 `viewer: 'anonymous' | 'authenticated'`(ui-registry 构建时本就算出的事实),只说服务器是否认出一个有效会话,不带权限、角色或隐藏页面。
- **路由兜底**(`@qualy/web-runtime` 的 route builder,宿主传 `signInPage = SIGN_IN_PAGE`,契约在 `@qualy/auth-contract/sign-in-failure`):
  匿名 manifest 下无法匹配的地址一律 `replace` 到登录页 `?next=<pathname+search+hash>`——真实存在、无权限、从未存在的地址对匿名访客是同一个回答,不形成页面枚举 oracle;
  匿名 manifest 里没有登录页(装配里没有 auth)时退回 not-found。已登录 manifest 下无法匹配 = 「页面无法访问 / 该页面不存在,或您暂无访问权限」,不区分两者。
- **`next` 的合法性**只有一份:`@qualy/ui-contract/return-path` 的 `safeReturnPath`(相对哨兵 origin 解析、origin 不变才收、反斜杠等解析边角一并挡住,上限
  `RETURN_PATH_MAX_LENGTH` = 2048),服务端 flow 与浏览器共用;另拒绝指向登录页自身(`/login?next=/login?next=…`)。
- **登录后回去**:本地密码 → `useSessionTransition({ destination: { kind: 'return-path', path } })`,沿用既有顺序(先清旧身份缓存、取新 manifest、再导航);
  新 manifest 能定位就打开,不能就落在已登录态的「无法访问」。外部登录(CAS / GitHub / OIDC)→ 登录页把 `next` 填进 start 地址已有的 `returnTo`,
  服务端 `auth_flows.return_path` 保存、回调 303 过去,没有第二套机制。`returnTo` 接口上限、`return_path` 列宽(迁移 `20260924033822_auth-flow-return-path.sql`,
  varchar 255 → 2048)与 `safeReturnPath` 三处统一为 2048,不会出现本地能回、OIDC 因地址稍长悄悄回首页。
- **使用中会话过期**:web runtime 的 QueryCache / MutationCache 统一处理,只认 `AUTH_REQUIRED` / `SESSION_EXPIRED`(`isAuthenticationError`;密码错误等别的 401 不算),
  且只在当前 manifest 为 `authenticated` 时触发(匿名访客收到这两个码是常态,否则会死循环)。流程:取消在途请求 → 重置除 manifest 外的全部缓存(上一身份的数据不留) →
  重取 manifest → 仍为 `authenticated`(别处续了会话)就停 → 否则让仍在屏上的页面以匿名身份重问。**runtime 不知道登录页在哪**:当前地址在匿名 manifest 里还能定位
  (PUBLIC 页)就原地不动,不能定位才由路由兜底送去登录。多个请求同时 401 只跑一次。
- **原地重新登录**(2026-09-27):上面的流程只在读者选择退出、或没有身份键时才发生。manifest 对已登录者带 `identity`(租户与用户 id 的 sha256
  截断,同一人跨会话相同、不同人不同,不暴露 id);所有 API 调用经 web-runtime 的 `browserRuntime`,调用遇 `AUTH_REQUIRED` / `SESSION_EXPIRED`
  且 manifest 为已登录时先挂起(`session-recovery.ts`),约 300ms 宽限后仍不是主动切换身份(`useSessionTransition` 期间或切换已完成)才弹对话框:
  「重新登录」「退出并返回登录页」。本页每 3 秒及回到本页时直接问 manifest:同一人回来 → 被挂起的调用原样再跑一次(被拒的调用在认证中间件处
  就停了,重跑安全),页面与未保存的输入都在;换了别人 → 不可关闭的「已有其他账号登录」,只能重新载入,绝不以新身份提交上一个人的内容;
  「退出并返回登录页」→ 调用按原样失败,走上面的流程。实时通道同样经过这里,重连在恢复后继续。
- **恢复期间 manifest 被钉住**(2026-09-30,修「进页面就弹『登录已失效』、身后却已是登录页」):回到标签页时 TanStack 按焦点重取一切,
  manifest 永不拒绝、只会答匿名,它若先于被拒的业务调用落进缓存,路由就以访客重建、页面卸载换成登录页,恢复还挂着的对话框再叠上去。
  现在 runtime 的 manifest 查询经 `presentedManifest`:缓存里是已登录者、新答案是匿名(或恢复挂起时换了人),而读者既没在主动切换身份、
  也没选择退出,就交给恢复(`SessionRecovery.lost`)并**保留旧 manifest**——地址、页面、未保存的输入都不动。锁屏是
  `SessionRecoveryDialog`(web-runtime,只负责画;状态机留在 `SessionRecoveryGate`),2026-09-30 从 AlertDialog 改为普通 Dialog:
  `alertdialog` 是「立即要答的警告」,这里是会停留到登录完成的锁,语义是 `dialog` + `aria-modal`。没有「稍后」、没有角上的关闭,
  open 只归 gate,Esc 与点遮罩都不起作用;页面在其下 inert,背景用浮层家族同一层遮罩(8px 模糊 + 压暗:认得出顶栏与卡片轮廓、
  读不出字,既保护隐私又让人知道还在原页面)。顶部一个小 wordmark 表明这是 Qualy 自己的锁——手机上面板几乎就是全部可见内容。
  打开时焦点落在面板上(`restfulFocus`),不替人按下主按钮。四个状态:`expired`(登录已过期,重新登录 / 退出并返回登录页)、
  `waiting`(已打开登录页,回到本页仍是同一个等待,不再从头问;主按钮改为重新打开)、`blocked`(浏览器拦了新标签:`window.open`
  不带 `noopener`,以便区分拦截与打开,打开后由本页把新标签的 `opener` 置空;此时主按钮是一个 `target=_blank` 链接,由人点开的
  标签不受拦截,点后进入 `waiting`)、`switched`(登录成了另一个账号:本页属于之前的账号,只能重新载入)。
  「重新登录」打开的是 manifest 里登录页的地址加 `?resume=1`(`RuntimeProvider` 的 `signInPage`,不是本页地址——本页在新标签里只会再撞一次
  失效);登录页见 `resume=1`:登录成功后经 `BroadcastChannel('qualy:session')` 发一句「有人登录了」,原页面问过服务端、确认是同一个人
  后回一句「已恢复」,登录标签**听到回应才关闭**(关不掉就显示「登录成功,原页面已自动继续」);登录页一打开就在同一频道上问「有页面在等吗」,
  处于等待状态的页面听到就答、开始等待时也主动说一次。从没听到回答(地址被直接打开、收藏或转发,等待的页面早已关闭)就按普通登录立即走,
  不广播也不等(2026-10-29 用户反馈:`/login?resume=1` 登录成功后卡在登录方式骨架上几秒才跳转——那正是无人回应的 3 秒);
  听到过回答而 3 秒内等不到「已恢复」,说明那个页面中途没了,按普通登录去首页;原页面若发现登录的是另一个人,回一句「已切换」,登录标签不必干等、立即以新账号去首页。「按普通登录」
  必须经 `useSessionTransition` 按新身份重取 manifest 再跳转:登录标签在 resume 模式下没有刷新自己的 manifest,拿访客的
  manifest 去首页,首页就是登录页,登录页查到已登录又去首页,来回直到标签崩溃(2026-09-30 用户实测「换账号后登录页反复刷新」)。
  同一条规则也管「已登录者打开 /login」:手头 manifest 仍是访客的(在别的标签登录)时同样走 transition,不用它的路由直接跳。
  「登录成功,原页面已自动继续」只在原页面真的回应之后显示,等待回应时保留刚提交的表单,不换成骨架。这样读者回到原页面时它已经恢复,而不是在回来的那一刻才恢复(2026-09-30 用户反馈「弹窗闪一下就没了」:
  登录标签一关、浏览器切回原标签,原页面那一次确认请求还在路上)。原页面恢复后给一个轻提示「已重新登录」(toast,不用关),
  锁屏本身立即撤掉——常见做法是解锁不留停顿,确认用不打断的方式给。**广播只是提示**,不带身份,收到后照样去问服务端;焦点、可见性、3 秒轮询兜底,所以不支持
  BroadcastChannel 的浏览器也能恢复。登录页自己的 `GET /auth/session` 探测走 `useRunApi({ recoverSession: false })`,绕开恢复,
  否则登录页本身会被恢复对话框锁住。回归测试 `apps/web/tests/session-transition.browser.test.tsx`「a signed-in page asked again
  after its session went」:焦点重取时 manifest 先答匿名、业务读同时 401,断言地址不变、输入还在、只有一个对话框,登录后恰好重试一次
  (去掉钉住即在地址断言处失败)。
- **页面不跨身份继续**(2026-09-30,外部评审指出、按本地代码核实):后端按当前会话给每个调用授权,但它不知道发出调用的页面是为之前那个人
  加载、由那个人填写的——甲在另一个标签退出、以乙登录,甲的表单以乙的身份提交,服务端会合法接受。所以前端守另一条不变量:**一个已挂载的
  已登录页面只服务于加载它的那个身份**。原先只有恢复挂起时换了人才锁;没有挂起的恢复时 `lost()` 返回 false,页面接受乙的 manifest,
  带着甲留下的状态与缓存继续。现在规则是:匿名 → 甲放行(正常登录);甲 → 匿名走恢复;甲 → 甲放行(会话续期、权限变化);**甲 → 乙一律锁成
  `switched`**,保留甲的 manifest,只能重新载入(文案点明未保存的内容不会保留——与恢复「已填写的内容会保留」相反,跨身份恰恰应当丢);
  锁定后本页的调用一律不发出(`SessionRecovery.frozen`,`recovering()` 入口处挂起不答),锁定之前已在途的读取无法收回,但锁定之后
  不以乙的身份发出任何东西。不原地清缓存切成乙:要清的不只是 Query 缓存,还有组件状态、打开的抽屉与对话框、实时通道、插件自己的浏览器
  状态,完整重载是最清楚的边界。本标签自己经 `useSessionTransition` 登录或退出不受影响(`identityChanging()` 豁免)。为了及时,
  `useSessionTransition` 结束后经同一个 `BroadcastChannel` 发 `changed`(不带身份),其他标签立即重问 manifest,由服务端回答是谁;
  用同一个频道对象收发,本标签不会听到自己。回归:`session-transition.browser.test.tsx`「a signed-in page that finds somebody else
  signed in」(回到标签时锁定、锁定后读与写都不发出;另一标签广播后立即锁定),`session-recovery.test.ts` 冻结后调用不执行,
  E2E `session.journey.ts`「a page whose account changed in another tab」(学生页开着,另一标签以辅导员登录,本页锁定、之后无任何
  `/api` 请求)。
- **已登录访问 `/login`**:有 `next` 去 `next`,否则回首页(`replace`)。判定用进页面后新发的一次 `GET /auth/session`(以 `isFetchedAfterMount` 为准),
  不用 30 秒保鲜的身份缓存,防过期会话在登录页与首页之间来回弹;判定前显示骨架屏。换账号就是先退出,不做多账号与「切换账号」入口。
- `/reset-password`、`/confirm-email` 不跳:邮件链接可能在另一个账号已登录时打开,流程只认 token;已登录却忘了当前密码的人只能走找回。

## 本人的会话、登录记录与账号变更（2026-09-23 定案）

用户中心分两类页面：**登录与安全**（`/account/security`）只放当前状态和能做的操作（评分、登录方式、密码、邮箱、当前登录的会话、退出其他会话），2026-12-27 起包含原来单独成页的登录方式；**登录记录**（`/account/activity`）只放历史，用两个标签页区分登录记录和账号变更。不上下堆叠，是因为两部分各有筛选和页码，堆叠会出现两套分页器。

- **安全评分只在浏览器中计算**（`src/client/account/safety.ts`）：根据本人资料和登录方式得出，不写入数据库，不向管理员提供，也不参与任何授权判断。可用的登录方式 60 分，已验证的邮箱 20 分，第二种登录方式 20 分；对本人不适用的项目（例如没有可以绑定的方式）不计入，其余折算为 100 分。未完成的项目只说明好处，不作为待办提醒。
- **近 30 天的次数**：`GET /iam/self/sign-in-days?zone=` 按读者所在时区给出每一天的成功和失败次数，日期边界与审计日志使用同一个 `daysUpTo`，时区名称无效时返回 `BAD_REQUEST`。

- **会话**：`GET /iam/self/sessions`（keyset，本人未过期会话）、`DELETE /iam/self/sessions/{sessionId}`（只能退出本人的其他会话；当前会话走 `DELETE /auth/session`，这里一律按 `AUTH_SESSION_NOT_FOUND` 处理）、`DELETE /iam/self/sessions`（退出除当前会话外的全部）。所有删除都同时限定 tenant、user、id。主动退出其他会话记审计 `auth.session.revoke`（`scope: one | others`）；退出当前会话属于日常操作，不记审计。界面上叫「会话」而不是「设备」：没有设备指纹，同一浏览器可能有两个会话。
- **登录记录**：`GET /iam/self/sign-ins` 读 `sign_in_events`，支持按结果（成功/失败）和日期范围筛选。失败记录只包含已经确定是本人的那些，因为表里本来就不存输入的 identifier。
- **账号变更**：审计仍然只归管理员。`AuditAction` 新增可选的 `subject`，是写给被操作的那个人看的措辞；只允许用在目标为人（`PERSON_TARGET = 'auth.user'`）的动作上，`compileActionCatalog` 会拒绝不符合的声明。`Audit` 服务契约新增只读方法 `subjectEvents`，只返回目标是本人、结果为成功、且声明了 subject 的事件，字段只有时间、措辞以及「本人 / 他人」，不带 details、姓名或 IP。auth 通过这个服务表面提供 `GET /iam/self/account-changes`，不直接读审计表。
- **分页**：登录记录和账号变更按用户要求使用页码分页（`numberedPageQuery` / `numberedPageOf` + `pageWindow`），并支持日期范围。这偏离了 AGENTS.md「向前读的流用 keyset」的默认约定，代价是每页多一次 count 和一次 offset；两个列表都按单个用户过滤，规模有限。排序键是 (时间, id)，是全序。
- **最近登录**：两张入口表的「最近登录」按入口从 `sign_in_events` 取最近一次成功登录，不再读绑定的 `lastUsedAt`。这是因为按字段找人的入口（CAS）没有绑定行。

## 管理员查看他人的会话与登录记录（2026-09-26 用户裁决 #6）

- 用户页打开的用户有「登录记录」分区（`auth/sign-ins`；2026-12-27 前是用户详情的「安全活动」页），内容与本人的「当前登录」「登录记录」同源同形：
  `GET /iam/users/{userId}/sessions`（keyset）、`GET /iam/users/{userId}/sign-ins`（结果、日期范围、页码）、
  `DELETE /iam/users/{userId}/sessions/{sessionId}`、`DELETE /iam/users/{userId}/sessions`。响应形状与 `/iam/self/*` 共用同一组 schema。
- **门控是账号门**：IP 与设备是安全数据不是名册信息，读与写都要求在该人节点持有 `auth.user.manage` 且过「管人边界」的账号门
  （`users.accountGuard` = `administered` + `requireAccount`，与改邮箱、重置密码同一判定）；查不到与够不着一律 `ACCESS_DENIED`。
  分区的可见性是 `permissionOf('auth.user.manage')`，再按 `getUser` 的 `accountManageable` 决定是显示记录还是一句无权说明，
  够不着的人不会发出任何记录请求。没有新增权限码。
- **结束会话**：单个与全部都可以，系统账户也可以；管理员自己正在用的会话永远不在其中（与本人接口同一排除），结束后同一事务作废该人待确认的改邮箱链接。
  写在租户锁内、同一事务里复跑账号门。**记审计** `auth.user.session.revoke`（`scope: one | all`，只在确实结束了会话时记），声明了 `subject`
  「管理员结束了您的登录会话」，本人在「账号变更」里看得到；管理员在这里结束自己的会话按本人操作记 `auth.session.revoke`。读取不记审计。
- **账号变更**不在这个分区：它来自审计，由 audit 插件注册「操作记录」分区（`audit/acts`，`permissionOf('audit.event.read')`），
  只对持有审计读权限的人显示（同一裁决）。

## 登录方式图标：两种背景与 SVG（2026-09-24 定案）

- **按所在背景选，不按主题选**：上传的图标最多两张，`onLight`（必填）与 `onDark`（可选，缺省时沿用 `onLight`）。深色背景既包括深色主题的页面，也包括浅色主题下被推荐的实心按钮；组件用 `tone: 'plain' | 'inverse'` 说明自己站在页面底色上还是它的反色上，再结合当前主题得出实际背景。内置图标里线条类跟随文字颜色，品牌色字母块在两种背景上都清楚的不变，Apple 在深色背景上换成浅底深字。不对彩色图做 `filter: invert()`，那会毁掉品牌色。
- **SVG 不经对象存储**：storage 有意把 SVG 当字节返回（它是文档，不是图片），这条平台策略不为图标开口子。SVG 以原文随请求提交（≤64 KB），校验通过后原样存进 `auth_providers.icon`，由 auth 的图标地址以 `image/svg+xml` 返回；存的就是验过的那份，校验与读取之间没有可替换的窗口。
- **校验是拒绝，不是清洗**：元素白名单（形状、渐变、遮罩、少量滤镜、`style`/`title`/`desc`），任何其他元素、`on*` 属性、不以 `#` 开头的 `href`、DOCTYPE/ENTITY、除开头声明外的处理指令（`xml-stylesheet` 会被浏览器执行）、五个预定义以外的实体引用（数字实体可藏词）、`javascript:` / `@import` / `expression(` / 非 `#` 的 `url(` 都让整个文件被拒。改写标记的清洗器是第二个解析器，它与浏览器的分歧本身就是攻击面。
- **第二道锁**：图标响应带 `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox` 与 `nosniff`，单独打开地址也执行不了任何东西；`style-src` 放行内联样式，是因为设计软件导出的 SVG 常用 `<style>`。
- 审计只记选择与背景、上传的 attachmentId 或 SVG 的摘要，从不记图形本身。旧数据 `{kind:'upload'}` 由迁移 `20260923185234_login-icon-surfaces.sql` 改写为 `onLight`。
