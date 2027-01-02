# 2026-12 依赖安全核对

核对日期：2026-12-19。项目搁置一段时间后，Dependabot 累积了 12 条打开的告警和 7 个安全更新 PR。本文记录每条告警的依赖来源、实际调用路径和处理方式；前一轮记录见 [2026-10 发布依赖安全核对](security-dependency-review-2026-10.md)。

## 升级到修复版

| 包                                   | 告警                                                         | 来源                                     | 处理                                                    |
| ------------------------------------ | ------------------------------------------------------------ | ---------------------------------------- | ------------------------------------------------------- |
| vite                                 | GHSA-p4f5-76q4-ffq7（critical）                              | catalog，开发服务器与构建                | 8.3.5 → 8.4.4                                           |
| react-router                         | GHSA-2rq8-3rm6-2w8f、GHSA-qhgm-jj2j-75wj（high）             | catalog，浏览器与 RSC 路由               | 8.5.0 → 8.5.5                                           |
| fast-xml-parser 5.x                  | GHSA-7cfw-w2rf-f3jc（medium）、GHSA-474x-hrwr-fgx4（low）    | catalog，CAS 响应与 SVG 图标的服务端解析 | 5.11.2 → 5.12.1                                         |
| fast-xml-parser 4.x                  | GHSA-gh4j-gqv2-49f6（medium）                                | `cos-js-sdk-v5@1.10.1` 精确声明 4.5.0    | override `cos-js-sdk-v5>fast-xml-parser: 4.5.7`         |
| cross-spawn                          | GHSA-w3gc-668g-rf8f、GHSA-m6qr-m48x-3xhh（high，仅 Windows） | `argon2` 安装脚本使用的 `cross-env`      | argon2 0.45.3，override `cross-env>cross-spawn: ^7.1.2` |
| DOMPurify（Monaco 的 vendored 副本） | GHSA-hrxw-jjj6-2g2j（high）、GHSA-qm7q-q8h9-jg8q（medium）   | Monaco 0.58.0 复制的 3.4.17 及其声明依赖 | 3.4.17 → 3.5.1                                          |

Vite 告警的前提是开发服务器暴露到网络（`--host` 或等效配置）。本仓库开发服务只监听 localhost，不满足前提；开发和构建工具仍按惯例升级。

COS 浏览器 SDK 只在上传时动态加载，用 `XMLBuilder` 组织自身请求体；它的最新版 1.10.1 仍精确声明 4.5.0，因此在同一 4.x 线内 override 到修复版 4.5.7。cross-spawn 的两项问题只出现在 Windows，且只在 argon2 安装时经 `cross-env` 调用；argon2 0.45.3 仍依赖 `cross-env ^10.1.0`，lock 原有解析不会自动更新，所以以 override 固定到修复版。

## Monaco 实际加载的 DOMPurify

Monaco 0.58.0 已经把 vendored 副本更新到 3.4.17（即上一轮替换的版本），并仍精确声明 `dompurify: 3.4.17`。沿用上一轮的替换方式：

- 使用 npm 官方 3.5.1 发布包。下载后按 registry 的 `dist.integrity`（`sha512-9fRTM0QJhaSDzR2y4Ym59AW3J3wvNIsQrFQmDilCsExEA/Daks2t5UXh75tE38PB7v8S2/3+JP1UT89Zo9YvEg==`）校验，`gitHead` 为 `64db587148c15e3c7be227f360e0c6d2f139e536`。
- 用其 `dist/purify.es.mjs` 替换 `esm/vs/base/browser/dompurify/dompurify.js`，只去掉末尾的 source-map 行；补丁 `patches/monaco-editor@0.58.0.patch` 由 `pnpm patch` / `patch-commit` 生成，旧的 0.57.0 补丁移除。`monaco-editor>dompurify` 约束同步改为 3.5.1。
- 替换后文件的 SHA-256 为 `73658ce95ed37dec18ba76275d5a087e0335ff40cd9d640179a69ed5711024cc`，由[发布输入测试](../../tools/tests/release-inputs.test.ts)固定；[浏览器回归](../../packages/plugins/assessment/formula/tests/monaco-sanitizer.browser.test.tsx)确认 Monaco 实际导入的版本为 3.5.1，原有的 IN_PLACE hook 用例继续通过。

两项新告警都需要 `SAFE_FOR_TEMPLATES`。Monaco 的 `domSanitize.js` 不启用该选项，当前调用路径不满足前提；仍按惯例升级。

## 不适用的告警

exceljs 自 4.4.0（2023-10）后没有新版本，下面两项无法通过升级消除：

- **unzipper 0.10.14，GHSA-2756-j7rr-9464（high，Zip Slip）**：问题在于把压缩包解出到磁盘时的路径校验。exceljs 只在流式读取器 `stream/xlsx/workbook-reader.js` 中用 `unzipper.Parse()` 读条目到内存，不调用 `Extract`；Qualy 读取 xlsx 只用 `workbook.xlsx.load(buffer)`（`packages/core/spreadsheet/src/index.ts`），这条路径走 JSZip，连流式读取器也不经过。
- **glob 7.2.3，GHSA-c6wh-w8c3-cv3g（medium）**：问题在于同时指定 `root`/`cwd` 时绝对路径的 `ignore` 被忽略。glob 只由 exceljs 写文件时用到的 `archiver` 与 unzipper 依赖链中的 `rimraf` 引入，Qualy 不向它们传入 ignore 模式。

这两项在 GitHub 上以「vulnerable code is not used」处置，不添加扫描忽略规则；exceljs 发布新版或 Qualy 改用流式读取时重新核对。

## Dependabot PR

npm 的常规版本更新仍保持关闭（`open-pull-requests-limit: 0`，理由见 `.github/dependabot.yml`），安全更新继续开启。本轮 npm 安全 PR（vite、cross-spawn、fast-xml-parser、react-router、follow-redirects、re2js）均由上述本地升级覆盖或早已满足，不逐个合并：它们各自改写 lock，相互冲突，且只覆盖告警的一部分。GitHub Actions 的版本更新 PR 照常审阅合并。

fast-xml-parser 4.x 的两条告警（#50、#54）在 override 之后仍挂在 lock 里的旧解析上，核对后以「vulnerable code is not used」处置：`cos-js-sdk-v5` 的 `main` 入口是 webpack 打包产物，内联了它自己的一份解析器，安装的 4.5.7 不会被加载。服务端从不加载该 SDK。

## 代码扫描

同日分诊代码扫描的 36 条打开告警，全部来自 `fe93e7b5` 的扫描。

**CodeQL `js/bad-code-sanitization`（4 条）**

- `packages/build/web/src/collect.ts:160` 把描述器声明的导出名原样拼进生成的 loader（`module.${export}`）。导出名来自仓库内描述器，不是外部输入，但这是唯一一处未经字面量化的拼接，改为 `module[${JSON.stringify(export)}]`，生成语义不变。
- 同文件第 159 行与 `apps/web/src/rsc/html-document.tsx:31` 的两条以 false positive 处置：前者是构建期把仓库描述器经 `JSON.stringify` 写进 `.ts` 模块（与早先的 #16 相同）；后者是编译期常量，由源码函数的 `toString()` 和应用自有的 cookie、频道、存储键名拼成，不含 `<`，请求与用户数据都到不了这里。

**Trivy**

- 以 won't fix 处置：authoring 沙箱里 TypeScript 7.0.2 原生 tsc 编进去的 Go 标准库 6 条与 `golang.org/x/text` 1 条，理由同 [2026-09-30 的分诊](tooling.md)：tsc 只在无网络沙箱里当编译器运行，相关标准库包不经手外部输入。TypeScript 7.0.x 目前没有新于 7.0.2 的构建。
- 以 won't fix 处置：server 镜像里的 unzipper 0.10.14，理由同上文 Dependabot 那条。
- **暂时接受，随基础镜像更新清除**：server 镜像 Debian bookworm 的 libpam、libc、login/passwd、util-linux 系列、zlib1g、libzstd1，以及两个沙箱镜像 alpine 的 busybox（r9，修复在 r12）。Debian 与 Alpine 都已发布修复版本，但 `node:26.15.1-bookworm-slim` 与 `-alpine` 的官方镜像尚未重建，摘要与当前固定的一致。Node 进程不经由这些系统库处理请求，沙箱无网络。不在 Dockerfile 里额外 `apt-get upgrade` / `apk upgrade`：那会让同一摘要构建出不同的镜像。官方镜像重建后更新三个 Dockerfile 的摘要，由 Trivy 复扫确认。

## 2027-01-02 发布前复核

`v0.1.0-rc.45` 之前再核对一次。Node 仍是 26.15.1，Node.js 项目没有更新的 26.x；官方已重建 `node:26.15.1-bookworm-slim`，上文「随基础镜像更新清除」的 Debian 系列随新摘要解决，以 CI 的 Trivy 复扫为准。PostgreSQL 镜像同时换到重建后的 `pg18-bookworm`（PostgreSQL 18.7）。

- catalog 只取已发布一周以上的补丁与次要版本，清单见同日的 `build(deps)` 提交；主版本升级（nodemailer 11、motion 15 等）和发布仅几天的 Effect 4.2.x 不在发布前更换。
- semver 6.x 的告警来自 StyleX 编译器使用的 babel，只在构建时运行，用 override 固定到 6.3.2。
- `pnpm audit` 剩余 4 条都不适用：unzipper 与 cos-js-sdk-v5 的 fast-xml-parser 见上文；uuid 由 exceljs（8.3.2）与腾讯云 SDK（9.0.1）引入，问题在于向 v3、v5、v6 传入自备缓冲区，两者都只用 v4 且不传缓冲区。
