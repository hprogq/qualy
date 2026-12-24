# 用 MoonBit 写的计分公式

公式库不认识任何一种语言，本插件把 MoonBit 接进去：

| 部分                         | 位置            | 作用                                               |
| ---------------------------- | --------------- | -------------------------------------------------- |
| 编译                         | `src/compiler/` | 从源码和参数得到程序，浏览器和沙箱走同一份代码     |
| 浏览器                       | `src/client/`   | 在 Worker 里编译，提供起始代码、语法着色和问题说明 |
| 沙箱                         | `src/sandbox/`  | 服务端发布前自行编译，并运行官方语言服务器         |
| 公式可用的数、日期和拒绝计分 | `moonbit/`      | 编进标准库，公式里直接可用                         |
| 写法说明                     | `src/guide.ts`  | 给 AI 助手读，测试保证其中的示例能编译             |

同一份公式在浏览器和沙箱里得到的程序逐字节相同，由 `tests/support/programs.json` 里的哈希守住。

## 换构建

编译器、标准库和语言服务器必须出自同一个官方构建。先改 `package.json` 里编译器的版本和 `scripts/official.ts` 里的构建号与校验值，再运行：

```sh
pnpm install
pnpm --filter @qualy/plugin-assessment-formula-moonbit library
pnpm --filter @qualy/plugin-assessment-formula-moonbit toolchain
npx vitest run packages/plugins/assessment/formula-moonbit -u
```

`library/README.md` 说明标准库的来源。

## 官方程序的许可

本仓库的 AGPL-3.0 不涵盖下面两样。它们由 MoonBit 官方发布，按官方条款使用，仓库里不保存，也未作修改：

- 编译器：npm 包 `@moonbit/moonc-worker`，由 pnpm 安装，会随网页一起提供给浏览器；
- 语言服务器和构建工具：由 `scripts/toolchain.ts` 从官方地址下载并核对校验值，只进入服务端镜像。

这两样的发布包都没有附许可声明。向第三方再次分发包含它们的产物之前，先向官方确认许可。
