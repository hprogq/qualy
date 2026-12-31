# UI 组合模型(2026-08-02 概念冻结)

前端从「页面组件聚合器」升级为受控的 UI Composition Runtime。七个概念的边界一经冻结,
后续扩展只能沿这些概念进行,禁止绕过 registry 的任意 manifest 修改。

## 七概念

| 概念            | 定义                                                                                            | 现状                                                                                                                                                                                              |
| --------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Component       | 构建内可懒加载的 React renderer,key 为 `<plugin>/<Name>`                                        | plugins.gen 聚合,生成期命名空间校验                                                                                                                                                               |
| Page            | 一个可路由主内容单元 = 恰好一个主 Component;`{ id, path, component, layout }`                   | id 必填(`org/tree` 式),layout 引用契约而非实现                                                                                                                                                    |
| Layout Contract | 语义布局协议(含版本):`app-shell/v1`、`workspace-shell/v1`、`account-shell/v1`、`blank-shell/v1` | 定义于 @qualy/ui-contract                                                                                                                                                                         |
| Layout Provider | 契约的具体实现,由布局插件 registerLayout 注册                                                   | @qualy/plugin-layout-default 提供两个默认实现                                                                                                                                                     |
| Collection      | 结构化数据表面,布局统一渲染(导航/未来面包屑)                                                    | `app-shell/navigation-primary`、`workspace-shell/navigation`、`account-shell/navigation`(pageId 引用,manifest 期解析 path,页面消失项自动脱落);`iam/resource-grant-presenters`(键控 renderer 映射) |
| Slot            | 松耦合 renderer 表面,cardinality one/many                                                       | `app-shell/header-actions`、`app-shell/user-menu`、`workspace-shell/context`、`account-shell/header`、`account-shell/navigation-figure`、`iam/account-aside`、`iam/resource-grant-renderer`       |
| Theme           | 视觉 token,与结构布局分离                                                                       | CSS variables 已就绪(@qualy/ui/theme.css),Provider 注册缓建                                                                                                                                       |

## 两个壳,一条边界(2026-08-12 扩展)

原来只有一个 `admin-shell/v1`,于是「产品有哪些应用」「当前这件事能做什么」被塞进同一根侧边栏,
而学生一路背着一根他打不开任何页面的空栏。现在按**停留时长**分成两个契约:

- **`app-shell/v1`**:顶部一行应用(测评 / 工作台 / 资源库 / 组织与权限),下面一行是当前应用的分区,
  再下面是页面。**没有常驻侧边栏**——三四个页面的应用不值得为它常年占一列。
- **`workspace-shell/v1`**:同一排应用不变,下面是**上下文栏**(正在操作哪个对象)与**导航栏**
  (对它能做什么)。进入一个批次才出现,离开就消失。

两条新规则,都是为了让壳继续不认识业务:

1. **workspace 导航条目的 path 带参数**(`/assessment/batches/:batchId/phases`),
   由壳用**当前路由的 params** 填充;填不出来的条目**不渲染**(宁可缺,不可指向字面量 `:batchId`)。
2. **上下文栏是 Slot**(`workspace-shell/context`,cardinality one):壳不知道什么是批次,
   由知道的插件贡献一个组件;它自己从路由读参数,与它旁边的页面读法一致。

导航解析(pageId → path、页面不可见即脱落)因此从「只认 primaryNavigation」改为认
`navigationCollections` 列出的每一个导航面——新增导航面必须同时进这张表,否则条目带着未解析的
pageId 上网。

## 用户详情的分区(2026-12-27 改写)

> 2026-09-20 起用户详情曾是一个布局契约 `user-detail-shell/v1`,各插件各交一张页面。2026-12-27 用户详情并入用户页,
> 在列表右侧打开,该契约连同 `iam/user-detail-*` 的槽位和导航面一并删除;由插件注册的原则不变。

用户页(auth)打开一名用户时,抽屉里除「概况」外的每个分区都由拥有那部分事实的插件注册,auth 不写任何
`if (assessmentInstalled)`,装配里没有某个插件就没有它的分区:

- **`iam/person-sections`**(集合)登记分区的 id、名称和次序,可见性由登记者声明;**`iam/person-section`**(槽位)里 id 相同的
  一个组件负责渲染。打开某个分区时才加载它,用 `PluginSurface` 精确取一个,不用 `UiSlot`。
- **`iam/person-aside`**(槽位)是概况右侧的摘要,每个插件一段,自带标题和「查看全部」。
- **`iam/person-places`**(槽位)是概况中的单位与角色:auth 传入各级单位的名称和类型,rbac 画出每级担任的角色;没有 rbac 时
  auth 只列单位。
- 分区只得到 `PersonContext`(用户 id、姓名、切换分区、通知有变化),需要的事实各自去读,跨插件的「用户是什么」不成为隐性契约。
- 同一页面另有两处可以注册:`iam/people-views` 与 `iam/people-view` 是目录中关于全体用户的一项(如导入记录);
  `iam/people-acts` 是勾选多人后可以进行的操作(如授予角色)。
- 更改用户前由各插件说明影响,走服务端:插件向 `People.changeReporter` 登记,返回要说明的条目(角色、批次、待审核的申报),
  auth 只负责收集和排列。

**键控 renderer**:角色页的任职人员与用户中心的角色页把 `resource == null` 的组织授权与 `resource != null` 的专项授权分开(判据是
资源而不是 `validUntil`——时间范围与资源范围是正交维度)。专项授权由资源拥有者解释:插件向
`iam/resource-grant-presenters` 登记 `{namespace, type, renderer}`,页面按资源类型**精确查一个** renderer 并以
`PluginSurface` 渲染 `iam/resource-grant-renderer` 槽位中那一个 item(不是 `UiSlot` 全渲染——三个拥有者会各被问
两次别人的对象),没登记的类型显示平实的缺省文字。链接一律 `PageLink page=...`,renderer 查名称仍走自己的 API,
无权读取就退化为「来自一个测评批次」。**通用 `DELETE /iam/role-grants/{id}` 拒绝资源限定的授权**
(`GRANT_RESOURCE_BOUND`):它经资源拥有者的业务流程(如 assessment 的 removeStaff)撤销,拥有者保留着指向它的记录。

## 用户中心的壳(2026-12-27 重做)

用户中心是**当前登录用户自己的**一级入口,不是用户详情换个路由:布局契约 `account-shell/v1` 由 layout-default 实现,
应用栏之外是一条与资源库相同的侧栏(`SideNav`),侧栏上方是本人信息,右侧是一张纸。

- **只接受本人数据或自助操作**:挂进来的页面只读写当前登录用户自己的内容(资料、登录方式、自己的角色和批次),
  不出现任何管理控件,可见性一律 `AUTHENTICATED`,不要求任何权限;背后是 `/iam/self/*` 这类不带用户 id 的自助接口,
  与 `/iam/users/{userId}/*` 管理接口分权。与用户页**共享展示组件**(登录记录的行、批次的行、单位与角色的图),不共享路由与授权。
- **四处可以注册**,插件只依赖 `@qualy/ui-contract` 中的契约,不改 layout-default 或 auth:
  - `account-shell/navigation`:侧栏的一项,可以带 `group`;不带分组的排在最前。对应页面声明 `layout: ACCOUNT_SHELL`。
  - `account-shell/navigation-figure`:条目末尾的数字。每个注册者都收到条目 id,只为自己的条目返回内容。
  - `account-shell/header`:侧栏上方的本人信息,由 auth 提供。
  - `iam/account-aside`:个人资料右侧的概况,每个插件一段,与页面读取同一份数据。
- 分组的取用顺序由 `filedEntries(entries, groups)` 统一给出,侧栏与手机目录共用;没有条目的分组不显示。
- 顶栏入口是 auth 放到 `app-shell/navigation-primary` 的一个**无分组**条目,没有 auth 的装配就没有用户中心。
- `/account` 是目录:手机上列出全部条目,电脑上直接显示第一项,侧栏同时选中它。手机上各页面标题前的返回按钮由壳通过
  `FolioBack` 提供,页面自己不写。
- 侧栏、插槽和页面在首屏由服务端一起读取:插槽的服务端入口导出 `prefetch`,同一次请求中同一份数据只读一次。
  页面自带的 `QueryHydration` 对壳的插槽不可见,插槽需要的数据必须由插槽自己的 `prefetch` 给出,否则水合时两边内容不一致。

## 工作区侧栏借给打开的对象(2026-09-26 扩展)

> 2026-12-26 起参评名单不再借用侧栏(参评人在名单上方展开),现在借用它的只有项目配置。项目配置重做后若也不需要,这项能力连同 `ScreenAsideScope` 一起删除。

参评名单打开一位参评人后,批次侧栏(各分区)对正在读的这个人没有话说,而这个人的身份、站位、两半账户的切换、
上一位 / 下一位与回名单才是读者需要站在工作旁边的东西。做法不是新增布局契约(页面仍是同一张
`assessment/batch-results`,`?participant=` 深链不变),而是 `workspace-shell/v1` 多一项**可选能力**:

- 协议在 `@qualy/web-runtime`(与 `ScreenFootScope` 同类):壳挂 `ScreenAsideScope offered`,
  页面用 `<ScreenAside>` 把内容放进壳的侧栏位置,`useScreenAsideOffered()` 告诉页面此刻有没有可借的栏。
  认领按计数(路由切换时新旧两屏重叠),在绘制前认领,侧栏不会先闪一帧导航再换。
- layout-default 的 WorkspaceShell 只在宽度 ≥ 1024 时出借(侧栏自 2026-12-27 起从 768 开始与页面并列);借出期间画 280px 的栏并不再画导航,
  归还即恢复。用户中心不出借。
- 借出的栏是一个地标:`<ScreenAside label>` 给它起名(参评人详情用参评人姓名),壳把名字挂在 `<aside>` 上;
  页面自己在 main 里另放一个(可视隐藏的)标题说明这是谁的哪一半账户,按地标或按标题导航都找得到当前的人。
- 借出期间 main 不再保留滚动条槽位(`scrollbar-gutter` 回到 auto):借栏的页面自己铺满高度、在内部各栏滚动,
  保留的槽位只会在右缘留一道空条;不借栏的页面照旧保留,居中量度在页面之间不跳。
- **没有栏可借时,页面把同样的内容画在自己流里**(平板为工作区上方的头部,手机再把事实折叠到姓名后面);
  业务插件因此只依赖 web-runtime 的协议,不依赖布局实现,换一个不支持出借的壳也照常可用。
- 借出的栏里放什么由页面决定:参评人详情在身份与切换下方还放了参评名单(跟随当前人居中、可搜索),
  协议不变,壳仍只知道「有一栏被借走、它叫什么」。

## 项目的另一部分由拥有者画出(2026-12-31)

一个项目除了自己的配置,还可能有另一个插件保管的内容,例如章程条款、业务字典和审核要点。核心不知道那是什么,
页面上用一个槽位 `assessment/question-basis`,同一个贡献按 `shown.kind` 画出不同的呈现:题目页上的摘要、
评审依据页的正文和审核要点、预览里的条款、侧栏里的数量,以及两个版本之间的变化。

- 未保存的内容放在项目自己的草稿里,贡献者用自己的包名交出(`onPart(key, { held, sent, onSaved })`):`held` 是它画出来用的,
  核心原样交还;`sent` 随项目一起保存。交出 `null` 表示与已保存的一致。因此离开时的提醒、放弃修改和版本对比不需要为它另写。
- 保存被拒绝时,`refused` 按包名列出位置,由贡献者标在所在的一行。改动那一部分之前,这一项一直算作没有完成。
- 没有安装这个插件时,该页只有评分依据一栏,其余位置不出现。

同批次:工作区侧栏的收起状态按浏览器记住(`qualy:workspace-rail-folded`),宽表格页面收起一次即持续有效。

## 规则

- 页面声明 navigation 语法糖 → registry 展开为导航贡献;特殊导航项(外链)直接 contribute
  (NavigationItem 双形态:pageId 内链 / path 外链)。
- 所有公开逻辑 ID 命名空间化(`^ns(/seg)+$`),registry 注册时校验;重复 ID/path/contract 硬失败。
- 贡献无加载顺序语义:token 即契约,未知 key 的贡献不渲染(不报错)。
- manifest 是授权后投影:permission/public 等内部声明不出服务端(RBAC 过滤会话 7 接入同一投影点)。
- 无 provider 的布局所引用页面从 manifest 脱落并告警。
- 前端错误分层隔离:Slot 逐项 ErrorBoundary+Suspense(一个铃铛崩溃不拖垮壳),
  Layout/渲染器缺失 fail closed 显示占位。

## 依赖方向(必须遵守)

```text
业务插件      → @qualy/ui-contract(+ ctx.ui 注册)     × 禁止依赖布局实现插件
布局实现插件  → @qualy/ui-contract / web-runtime / ui  × 禁止依赖业务插件
ui-registry   → @qualy/ui-contract                     × 禁止依赖业务插件
apps/web      → web-runtime / ui-contract(纯路由引擎,无布局 DOM)
```

## 缓建触发表

| 机制                                                                                   | 触发条件                                                                    |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| 多 Provider + 租户布局策略                                                             | 第二个布局实现插件真实出现                                                  |
| Theme Provider 注册与切换                                                              | 第二套主题或租户品牌定制需求出现                                            |
| ~~页面级 Slot(user-detail/tabs 等)~~                                                   | 已于 2026-09-20 以布局契约 + 导航面落地(见「第三个壳」),不做页面级 Tab Slot |
| Slot config schema 校验                                                                | 首个携带 config 的贡献出现                                                  |
| runtime bootstrap 插件(/runtime/bootstrap 聚合 viewer/tenant/ui + app/page 扩展 token) | 会话 7(依赖 RBAC 过滤;届时 me+manifest 合并、revision/ETag、加载 Shell)     |
| ui:validate 装配校验 CLI                                                               | manifest 与构建组件目录出现真实脱节事故                                     |
| Collection/Slot 版本升级(v2)                                                           | 首次破坏性协议变更                                                          |

明确不做:微前端/Module Federation/远程 JS 加载、插件独立 Router/Tailwind、
任意 manifest 深合并、贡献间依赖图、拖拽布局编辑器。

## 增补裁决:工作区能力过滤(2026-08-13,用户批准)

批次工作区暴露的导航撞上了 manifest 模型:manifest 是**按 principal** 的授权投影,而「审核入口
该不该出现在这个批次的侧栏」是**按批次**的问题。裁决为三层分工,并扩展一个冻结概念:

1. **资格(manifest 层)**:页面可见性 `permissionOf(code)` 的语义定义为「**该 principal 在至少
   一个有效授权上下文中对该码具有 effective authority**」——resource 限定的授权也算一个上下文
   (rbac 的 `getProfile` / `effectiveRows('anywhere')` 据此把 `held` 放宽为 any-context;通用
   判定 `canAt` 等继续排除 resource 授权)。rbac 代数里没有 deny,批次层的 accepted−denied
   细化归第二层——这不是放宽的漏洞,是层次分工。
2. **批次能力投影(服务端)**:`getBatch` 携带 `capabilities: {personal, review, record, manage}`。
   它是 **workspace navigation capability**,不是权限码镜像:粗粒度、与 authorizeAction 同一套
   `batchAuthority` / 成员行算术单源计算,**不掺 PhaseGate**(能力=你在这一轮是谁;gate=此刻
   能做什么;阶段推进不得让侧栏条目忽隐忽现)。`personal` 表示成员行存在(excluded 保留历史,
   §32.56),不叫 participate 以免与「当前可参与」混淆。**列表如需 capabilities 必须批量投影**
   (principal + batchIds → 一次/常数次查询),禁止逐批次 authorization;当前列表不带。
3. **NavigationItem 扩展一个字段**:`capability?: string`(命名空间化 token,如
   `assessment/review`)。shell 只做集合匹配,不认识 token 的含义;workspace shell 挂
   `WorkspaceCapabilityScope`,工作区上下文的拥有者(assessment 的 RoundHead)把服务端
   投影映射成 token 集合发布。**loading/ready 是契约的一部分**:未发布时带 token 的条目一律
   不渲染(fail closed,绝不闪现后收回),不带 token 的条目不等待;无发布者的工作区里带 token
   的条目永不出现。

深链语义:路由存在 ≠ 资源授权成立;页面必须区分「有身份但当前无事可做」与「没有身份」两种话术
(unauthorized 不得伪装成 empty),守门的仍然是 API。

## 增补裁决:主体缺席(2026-09-26,用户在线裁决)

用户试用时打开一个不存在的用户详情 / 批次地址:壳照常画出横幅、侧栏与底栏,只在横幅或内容区里挂一句
红色提示,侧栏还留着一串永远等不到能力集的骨架条。问题在于壳没有「它围绕的那个对象不在了」这个概念,
而页头、各分区各自对同一个失败再报一次。裁决:给围绕单个对象的壳(`workspace-shell/v1`,
实现是 layout-default 的 WorkspaceShell)增加一项**可选能力**「主体缺席」,
与工作区能力过滤、侧栏出借同类,协议在 `@qualy/web-runtime`(`subject.tsx`),契约 ID 不变。

- **谁说**:对象的读取者,也就是填上下文槽位的那个贡献(批次的 RoundHead、用户的
  UserDetailHeader)。它发现主资源不存在、无权查看或首次读取就失败时,渲染
  `<SubjectAbsence><LoadFailure …/></SubjectAbsence>`,把「要显示什么」一并交出;壳只负责收起,
  永远不知道对象是什么、为什么不在。页面组件不做发布者(壳缺席时会卸载页面)。
- **壳做什么**:保留产品顶栏作为出口(手机上工作区原本让位给批次头部的顶栏也回来),收起横幅、
  侧栏 / 人员分区、分区横条与工作区底栏(手机上底栏换成应用栏),在页面原位置放发布者给的状态。
  **横幅和侧栏只隐藏不卸载**:发布者就在里面,卸载它会撤回发布、壳展开、发布者重挂再发布,形成闪烁循环。
  发布在绘制前完成(layout effect + portal 到壳给的座位),侧栏不会先闪一帧。
- **默认不缺席**:没有发布者时照常渲染(与能力过滤的「未发布即隐藏」相反,因为这里挡的是整块内容)。
  认领按计数,路由切换时新旧两屏重叠也不误判;壳外的 `SubjectAbsence` 就地渲染内容,
  所以 `app-shell/v1` 下的详情页(角色、用户类型、公式)直接用同一组件整块替换内容区即可。
- **什么算缺席**(`@qualy/web-runtime` 的 `failure-kind.ts` / `useLoadFailure().subject`):主资源
  404(缺失码由拥有者**显式列出**,不按 `_NOT_FOUND` 后缀猜——批次页里找不到某个阶段不是批次缺席)
  与 403 随时算;断网、503、其他失败只在还没读到过数据时算——已经显示着的对象不因一次断线被收起,
  但被别人删掉就收起。地址里的 id 形状不对(`isRecordId`,与 typed client 编码参数同一个 schema)
  直接算缺失,不发请求。
- **话术**:整页 / 区块状态统一用 `@qualy/ui/resource-state`(无文案原语:缺失、无权、离线、
  服务不可用、读取失败五种,各有图标;整页尺寸标题获焦,区块尺寸不抢焦点,默认不画边框,放在裸页面上时
  `framed`)。通用中文话术在 web-i18n(`common/load/*`),拥有者可按名词覆盖标题(「找不到该批次」);
  缺失与无权**不给重试**,只给回去的路;宿主的「页面无法访问」与页面崩溃也改用同一原语。
  整页尺寸的状态在显示期间把自己的标题交给浏览器标签页(「找不到该用户 - Qualy」),状态消失后恢复页面名。
  `AsyncSection` 的出错态随之改为带标题、按类型决定是否重试的样子;旧的一句话写法仍兼容,但只画成
  「图标 + 说明字号的一行 + 重试」,不升格为标题(那些句子多是写操作的说法,放大成标题反而更刺眼)。
  通用缺失提示不带代词(「可能已被删除，或链接有误」),拥有者只覆盖标题时对人也读得通;英文没有可省略的
  主语,只说链接(「The link may be out of date or mistyped」),对人对物同样读得通。
- **读屏与标题层级**:整页状态靠焦点移到 h1 播报,不再同时是 `role="alert"`(否则念两遍)。区块状态不抢焦点,
  经自己的播报区说出来:区块里常驻两个视觉隐藏的 `aria-live` 区(polite / assertive),**先空着出现,约 150ms
  后才写入标题与说明**,约 7 秒后清空(读屏逐行浏览时不会再读到第二遍)。「连同文字一起插入的 status」与
  「只把已有节点的 role 从 status 改成 alert」在主流读屏里多半不播报,所以不再靠容器的 role。只有「按了重试、
  答复仍是失败」才写进 assertive 区,每一次这样的答复都重新写入一次;按下后、答复前什么都不打断。
  重试按钮在请求途中用 `aria-disabled` 拒绝再按,而不是 `disabled`(后者会让键盘焦点掉到页面顶部);区块若
  中途回到加载态、按钮被重画,失败答复回来时把焦点还给新的重试按钮,但绝不从别处抢焦点。`LoadFailure` 与宿主的
  整页 `Failure` 的重试同样只拒绝不禁用。区块标题的层级跟着所在位置:对话框、Sheet 与确认框的内容区经
  `@qualy/ui` 内部的 `HeadingRank` 上下文说明「这里的标题是 h2」,区块未被告知层级时取下一级——裸页面上
  h2、对话框或 Sheet 里 h3,调用方不必记得传;`AsyncSection` 仍按 `framed` 推断(未加框默认在卡片里,h3),
  卡片这类自己带标题、上下文说不清的地方才显式传 `headingLevel`。字号 14px,不比卡片头更响。
  手机断点与壳同一个常量(`breakpoints.phone`,767.98px),480 到 767 之间按钮同样纵排占满宽。
- **宿主的「暂无可用页面」也有出口**:没有任何可打开的页面时没有壳也就没有抽屉,宿主把
  `app-shell/drawer-sign-out` 槽单独放进状态的动作里,已登录者可以退出登录;匿名访客没有可退出的会话,不画。
  不只根路径:这样的读者从旧链接、书签或刷新进入任何地址,落到的「页面无法访问」同样没有壳、没有首页可回,
  给同一个出口。槽位契约只新增一个上下文 `DrawerSignOutContext { standalone }`:宿主传 `standalone`,
  贡献方(auth)据此画成与其他整页状态动作一致的按钮(手机上占满列宽),抽屉里不传,仍是那行灰色小字。
  已登录时的提示改为引导句「如需访问请联系管理员，或退出后换一个账号登录」,与这个动作呼应。
- **无权与不存在可以是一句话**:拥有者若不愿泄露「这个 id 存在」,服务端把范围外的对象也答 404
  (用户已如此),界面就只说「找不到」;批次按用户裁决同样合并为 404 与一句合成话术。平台不替拥有者决定。

## 增补裁决:满屏工作台放弃滚动条槽(2026-09-26)

用户反馈:我的申报与审核详情在 PC 端右侧留着一条滚动条槽,而这两页只在各自的窗格里滚动,整屏滚动条永远不会出现。
页面用 `<ScreenFill />` 声明自己在内部滚动(骨架阶段也要声明),它只在 HTML 里留一个标记,两个外壳用
`:has([data-screen-fill])` 回应:把 main 的 `scrollbar-gutter` 回到 auto,自己不再滚动。
普通页面照旧保留槽位,居中量度在页面之间不跳。

## 增补裁决:应用内离开拦截归平台(2026-09-26)

用户反馈:编辑态(如阶段安排)下点侧栏去别的页面,未保存的修改静默丢失,应当先询问是否保存。
声明式 `BrowserRouter` 没有拦截点(react-router 的 `useBlocker` 只在 data router 里可用),各页面各自拦截又必然漏掉某条路。
宿主路由因此换成 `GuardedBrowserRouter`(react-router 8.3 的
`unstable_HistoryRouter` + `UNSAFE_createBrowserHistory`,与 `BrowserRouter` 同一实现、只是 history 由外部给出;
升级 react-router 时先跑 leave-gate / leave-guard 两套用例),所有 push / replace / 后退都经同一个闸门。页面只写
`useLeaveGuard({ when: 有未保存修改, onSave? })`:默认只拦「换了路径」的移动(同页 query 变化照常,
项目配置页按 query 的「按住」逻辑不受影响),弹框三选一「保存后离开 / 放弃修改 / 继续编辑」(不给 `onSave`
时只有后两者),同时注册 `beforeunload`;保存后自己要跳转的页面用返回的 `bypass` 包住那次跳转,
身份切换(`useSessionTransition`)不受拦截。测试 harness 用同一闸门的内存版,插件测试里同样会弹出询问。

闸门的几处细节(2026-09-27 审查后补):

- **同时有多个守卫**(一屏两个编辑器)时,只要有一个会丢东西就拦下,问一次:「保存后离开」依次保存每一个,
  全部成功才放行,中途失败就停在原页;只要有一个没有 `onSave`,就只给「放弃修改 / 继续编辑」。
  等待回答期间某个守卫撤下(它自己保存了),问题继续为剩下的守卫而问。
- **只有 POP 才算撤回落地**:浏览器后退被撤回、撤回还在路上时,页面自己做的 push / replace
  (比如后退后马上写 query)先排队,等回到页面自己的那条记录后再照常经过闸门,不会写到被撤回的那条记录上,
  路由也不会漏听。
- **页面自己走的 `go()`**(`bypass` 里或确认离开后重走)只放行预期的那一步。浏览器提供 Navigation API
  (`navigation.entries()` / `currentEntry`)时是确定的:走之前就问清这一步落在哪条记录——落在本文档的某条
  记录上,就只放行落在那条记录上的 POP,不论它多晚到;越过两端或落到别的文档,浏览器不会在本页回一个 POP,
  就什么都不放行,读者下一次后退照常询问。没有 Navigation API 的浏览器(以及测试用的内存 history)退回
  经验做法:按步数匹配、约 1 秒内有效,越界的 `go()` 不会让读者下一次真正的后退被静默放过。取舍:
  Navigation API 截至 2026 年各主流浏览器已提供但尚非「广泛可用」,所以保留退路而不是要求它;
  退路只在「页面自己的一步迟到超过 1 秒」或「页面越界后 1 秒内读者走同样步数」时出错,前者多问一次,后者少问一次。
- **撤回在途时页面自己的 `go()` 也排队**:与 push / replace 一样,等浏览器回到页面自己的记录后再走;
  否则这一步会从被撤回的那条记录量起,或被还在处理上一步的浏览器丢掉。
- `useClaimScreenFoot` 在 layout effect 里认领:路由切换在 transition 里提交,
  被动 effect 可能晚于第一帧绘制,那一帧会带着滚动条槽或壳的底栏。

## 增补裁决:工作区上下文进入侧栏,覆盖在页面上的部分各自成像(2026-12-27)

- **`workspace-shell/context` 只挂载一次**,位置在侧栏一列的顶部。外壳通过 `WorkspaceContextForms`
  交给贡献者三个类名(展开的侧栏、收起的侧栏、手机页头),贡献者把三种样子都画出来,由样式决定显示哪一种:
  服务端渲染时不知道宽度,而同一个贡献者还负责发布工作区能力和主体缺席,不能挂载三次。
  外壳另外交给它读者可用的其他应用（`elsewhere`）：手机上工作区周围没有放应用的地方，由页头打开的面板一并列出。

## 增补裁决:手机上的滚动、点按与下一层页面(2026-12-28)

- **滚动区域不包含任何固定的栏。** 手机上滚动的是整张纸(`FolioSheet` 里的 `folio-scroll`),上到外壳的顶栏或批次栏,
  下到页面自己的底栏或底部导航;滚动条因此不会伸到栏的下面。外壳的 main 用外边距让出上下两条栏,不用内边距。
  页面自己的底栏(`FolioFoot`)服务端画在原处,手机上接管后移到纸的下方。纸的内容始终与纸同宽,滚动条出现时不推动按钮。
- **到底有回弹,栏不跟着动。** 滚动区域用 `overscroll-behavior: contain`:回弹是它自己的,不会传给外面。
  滚动区域不要用 `background-attachment` 画边线,Chrome 会因此取消回弹。
- **等待时不滚动。** 代替列表的灰行按剩余的高度截断(`useWithin`),等待时不会先出现滚动条再消失。
- **进入和返回。** 在同一张纸上打开一项从头读起,返回时回到列表原来的位置(`useSheetPlace`);换一个标签时停在标签下面
  (`useFaceFromTop`)。手机上打开一项是历史里的一步,返回键回到列表(`useStepInto`)。
- **手指没有悬停。** 触屏会把点按当成停留,灰底一直留到点别处为止。样式编译时统一改写(`apps/web/touch-styles.ts`):
  为 `:hover` 写的规则只对能悬停的设备生效,触屏上改为按住时生效。用悬停显示的控件(透明度、可见性、display)不改,
  触屏上点一下行仍是唯一能让它们出现的办法。
- **下一层页面以「返回 + 标题」开头。** 手机上导航通向的页面由外框的页头说明身在何处；从这些页面再打开的一项，
  页头换成返回和它自己的名称（`FolioLevel`），底部导航保留。用户中心由地址就能判断，用 `AppFrame` 的 `under`；
  批次内由页面在 HTML 中声明（`FolioSheet` 的 `level`，带 `data-screen-under`），外框的样式表据此收起批次页头，
  脚本运行之前就已正确。返回是指向目录的链接，从目录打开的则退回那一步（`useStepInto`），骨架里的返回同样可用。
- **应用在手机上逐级进入，不用顶部的一排标签。** 一排标签只放得下四五个，又让每一页少一行。应用在导航分组里声明首页
  （`home`，见[浏览器公开面](../architecture/browser-surface.md)），首页按侧栏的分组列出各个页面（`ApplicationFront`），
  行尾由拥有该页面的插件说明数量或需要处理的情况（`applicationFigure`、`HandDue`），服务端只读读者看得到的那几行。
  底部导航通向首页；电脑上侧栏就在旁边，进入首页会直接换到第一个页面，只有一个页面的读者也一样。
  没有声明首页的应用仍然把页面排在顶部。
- **每一层都从来处返回。** `FolioPage` 的 `opened` 是当前打开的一项，`back` 是回到清单的方式（`useWayBack`）。上一步正是要回去的页面时
  退回那一步，否则换成那个地址，不多留一步；上一步是什么由 `routing/trail.ts` 记录，浏览器目前没有各处可用的接口。
  从一项直接换到另一项之后，返回仍然回到清单，不回到前一项。
- **回到来处时停在原来的位置。** 这里没有东西在窗口里滚动，浏览器自己的恢复不起作用；`routing/places.ts` 按历史里的每一步
  记下纸或外壳的 main 滚到哪里，退回那一步时在绘制之前放回去，内容还没到齐时最多等一秒半，读者自己动了就不再放。
  前往另一页时从头读起。
- **手机上铺满窗口的页面必须有一张能滚动的纸。** 声明了 `ScreenFill`，外壳就不再滚动；页面不在 `FolioSheet` 里，
  矮的手机上后半页就够不着（用户中心曾经如此，2026-12-28 改正）。
- **对整页的操作放在标题一行的右端。** 用 `FolioKey` 写一次：电脑上是图标和文字，手机上是 44×44 的图标，需要文字才能看懂的保留文字。
  `FolioHead` 的 `keys` 是操作，`handKeys` 只在手机上出现（目录里的变更记录），`handLine` 是手机上的标签；
  它们都不占用标题下面的位置。
- **单位的层级用上下两级表示，不用缩进。** 手机上小标题是上级单位，卡片里是它的下级，行里写明再下一级有什么，点进去是下一页
  （`UnitCards`、`HandCard`、`HandRow`）；查找时按名称平铺，写明所在的上级。
- **从下方升起的目录只有一条左线和一条右线。** 标题、查找字段、行里的文字和行尾的数字都对齐页面边距,只有选中的底色向外多出 10px
  (`FolioRise` 的 `lines`)。查找字段用 `tools` 交给它,留在标题下面,不随列表滚动。
- **手机窗口底部的按钮**同高(46)并平分宽度(`KeysInHand`)。
- **窗口关闭时保持关闭前的内容。** 打开的是谁由地址或页面状态决定,关闭的一刻就没有了,而离场动画还要走一拍;
  Sheet、Dialog 和 AlertDialog 在这一拍里画的是打开时的内容(`useAsItWas`),调用者可以照常立即清空自己的状态。
- **字段默认不交给密码管理器。** 产品里的字段几乎都在写别人或别的东西,浏览器和密码管理器却按旁边的文字猜测,
  在搜索名单和新建用户时填入读者自己的资料。`Input`、`Textarea`、`SearchField` 等默认声明不要填写,
  只有用 `autoComplete` 写明要的是读者自己的什么(登录名、密码、验证码、本人邮箱)的字段才交给它们;
  插件自己画的 `<input>` 展开 `@qualy/ui/autofill` 的 `noAutofill`。
- **键盘弹出时窗口让位,页面不动。** 手机键盘盖在窗口上,布局不会因此改变。有人输入时,`useKeyboardRoom`
  把看不见的上下两段写进 `--q-seen-top`、`--q-seen-bottom`,Sheet、Dialog 和 AlertDialog 站在两者之间(`lib/veil.ts` 的 `seat`):
  标题和底部按钮留在看得见的地方,正文滚动到正在填写的字段,从下方升起的窗口底色延伸到键盘后面。
  尺寸由窗口高度算出来的用 `layout.seenHeight`;不是窗口而自己让位的部分标 `data-in-sight`(助手面板)。
- **iPhone 上聚焦必须声明不滚动。** iPhone 每次聚焦都会把整个页面推到字段居中,字段本来看得见也一样
  (WebKit `_zoomToRevealFocusedElement`,`forceScroll` 在 iPhone 上恒为真),只有聚焦时带 `preventScroll` 才不推。
  因此窗口里的字段无论由点按、脚本还是键盘上的箭头得到焦点,都由页面以 `preventScroll` 给出。
  iOS 27.3 模拟器实测:聚焦后约 0.2 秒收到 `visualViewport` 的 `resize`,全程 `offsetTop` 和 `scrollY` 为 0;
  页面被推上去时,`scrollY` 等于推的距离,`getBoundingClientRect` 改以看得见的部分为原点,`innerHeight` 变成可见高度,
  所以总高度取 `innerHeight` 与 `clientHeight` 的较大值。
  网上常见的「聚焦时透明一帧」在 iOS 27 上无效。
- **勾选卡片始终画出勾选的位置。** 未选中时是空的勾选框,只能选一项时是圆圈(`TickCards` 的 `one`)。
  留成空白时,一项都没选的名称看起来像多缩进了一层。表格里的勾站在列名下面,不需要这样画。
- **骨架按已知的数量画。** 有多少项在每个页面都知道时(例如术语),骨架就画多少项;多画的会被看成重复的内容。
- 换页没有过渡动画,见 [ADR 0012](../adr/0012-rsc-data-mode.md)「换页时没有过渡」。浮层和提示的容器与窗口同大
  (`apps/web/src/app.css`),否则提示文字会窄到一字一行。
