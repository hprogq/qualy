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
