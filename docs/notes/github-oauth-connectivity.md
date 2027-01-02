# GitHub OAuth 出站连接排查

2026-10-16，生产 `v0.1.0-rc.34` 的 GitHub 登录两次在回调中约十秒后失败，
日志为 `github did not name an account`，`reason=failed:timeout`。
这次排查将站点回调配置、GitHub token 兑换和账号 API 的可达性分开验证。

## 已确认的边界

- 宿主机与正在运行的 server 容器均将 `github.com` 解析为 `20.205.243.166`；
  TCP 443 连接超时。多个公共递归 DNS 返回同一地址，不能仅凭这个结果判断 DNS 污染。
- `api.github.com/user` 无凭据请求在约 0.3～0.8 秒返回 401。这说明账号 API 可达，
  不能据此推断 `github.com/login/oauth/access_token` 同样可达。
- 使用容器内实际 `makeOutbound` 重现：token 探测超时，user 探测正常返回 401。
  探测只使用刻意无效的 client/code 字段，没有发送真实 OAuth secret、token 或授权码。
- 另一公共 DNS 返回的两个地址曾完成 TLS 握手，但没有返回 HTTP 响应；
  TCP 连通或 TLS 握手成功单独都不足以证明登录接口恢复。

## 宿主机临时缓解

从 [GitHub Meta API](https://api.github.com/meta) 的 `web` 地址中选取候选，
通过保留 `github.com` URL、Host、SNI 和证书校验的请求测试实际 HTTP 响应。
其中 `20.200.245.247` 的静态页面返回 200，连续三次 token 接口探测返回 JSON 404，
耗时约 0.45～1.5 秒；404 是使用无效 client 的探测响应，**不是成功兑换 token 的证据**。

宿主机备份原 `/etc/hosts` 后，仅增加 `github.com` 的这一条地址覆盖并清理解析缓存。
现有 systemd-resolved 读取 hosts，Docker 内部 DNS 转发到宿主机 stub，
所以运行中的容器也取得新地址；无需重启应用、Docker 或数据库。
应用仍请求 GitHub 官方域名，TLS、SSRF 检查和请求内 DNS 固定机制保持不变。

变更后通过生产镜像的实际认证出站实现验证：token 探测约 1.6 秒返回 404，
user 探测约 0.55 秒返回 401。随后用户重新发起真实登录，首个请求仍发生十秒超时，
其后五次全部成功；生产 `sign_in_events` 的五条 `success` 与用户反馈一致，
成功回调耗时约 1.35～2.80 秒。最后一次成功记录为 20:39:56（UTC+8）。
这已验证 token 兑换、账号查询和本地会话建立，但不代表这条网络路径绝无偶发失败。
首个失败发生在解析调整之后；旧版日志缺少请求阶段，不能武断归因于缓存切换。
失败后应重新发起登录，不能重放之前已经消费的 callback。

该覆盖属于部署网络的临时缓解，不进入产品源码、镜像或通用 compose。
GitHub 明确说明其 [IP 地址会变化](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/about-githubs-ip-addresses)。
若复发，应重新核对官方地址、证书和完整请求，再更新或移除这一条覆盖；
移除后清理宿主机解析缓存并核对容器解析。不要覆盖整份 hosts 或盲目导入第三方列表。
本次没有增加定时同步任务，也没有把静态地址视为永久稳定性保证。

## 2027-01-02 复发

`rc.47` 上线当天再次在 token 阶段十秒超时。之前固定的 `20.200.245.247` 已经连不上；四个公共 DNS 各给出不同的地址，其中有的能用、有的不能，所以也不能只删除固定记录。

- 同时探测很多地址时，结果前后矛盾：能用的地址也会大量超时。判断地址要降低并发、隔开时间、多次请求，这次每个地址间隔 2.5 秒请求 14 次。
- `20.27.177.113` 和 `20.247.166.64` 两个地址 14 次全部返回响应。`/etc/hosts` 改为同时固定这两个，原文件留有备份。Node 会取得两个地址，按顺序尝试连接；没有专门测试其中一个中断时的切换。
- 改动后在运行中的 server 容器内请求 token 接口 10 次，全部返回 404（探测使用无效的 client），每次约 0.23 秒。没有重启任何服务。

当天改为自动维护，不再手工固定，见下节。

## 自动切换

宿主机的定时任务 [`github-hosts`](../../ops/deploy-host/github-hosts) 每 5 分钟请求一次正在使用的地址，有响应就结束，不做任何改动。没有响应时重试，确认失效后收集候选地址，在本机逐个实测，把最稳定的两个写进 `/etc/hosts` 中由它管理的几行；都不能用时保持原样，任务记为失败。

- 候选来自四个公共 DNS、曾经用过的地址和三个公开列表（GitHub520、ineo6/hosts、ittuann/GitHub-IP-hosts）。这些列表在别处测速，当天各给出不同的地址，其中一份的数据是五天前的、地址在本机不通，所以只作候选，不直接采用。
- 只取 `github.com` 的公网地址，不导入整份 hosts。请求始终校验 GitHub 的证书，列表出错或被篡改时只会多试一次，不会连到别的服务器。
- 在 hosts 副本上用不可达地址演练，59 秒后换成两个可用的地址，其他行不变。
- **整段线路中断时它无能为力。** 安装当天 17:13 左右，固定的两个地址和其余候选全部不通，一直正常的 `api.github.com` 也不通；同一时刻服务器访问 `codeload.github.com` 和微软登录正常，另一网络的开发机访问 GitHub 也正常。这时没有可换的地址，脚本保持原样，下一轮再试。原因没有查明，也不能排除与当天密集探测有关。要稳定登录，需要让请求从另一条线路出去，换地址做不到。
- 查看当前状态用 `github-hosts --show`，切换记录用 `journalctl -u github-hosts`。

## 代码诊断改进

`auth-github` 的失败结果和警告日志增加 `stage=token|user`，
保留现有网络原因与 HTTP 状态分类。token 响应中的上游 `error` 仅保留
[GitHub 文档列出的固定代码](https://docs.github.com/en/apps/oauth-apps/maintaining-oauth-apps/troubleshooting-oauth-app-access-token-request-errors)，
其他值归为 `unknown-token-error`，避免任意上游字符串进入日志。
没有对 token POST 或整个登录流程增加自动重试。

本地检查：GitHub OAuth 单元与登录集成共 28 个测试通过，全仓 `pnpm typecheck` 通过，
变更文件 lint 与格式检查通过。诊断改进已随 2026-10-22 的 `v0.1.0-rc.35` 进入生产镜像；
该发布的完整 CI、正式发布和生产 doctor 均通过。本轮没有重复用户的真人 GitHub 授权，
前述连接恢复仍来自宿主机解析覆盖，不能归因于新增的诊断字段。
