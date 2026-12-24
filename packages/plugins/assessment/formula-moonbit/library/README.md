# 公式用的标准库

`compiler.library.gzip` 由 `scripts/library.ts` 生成，不手改。它是编译公式时用的标准库：官方 `moonbitlang/core` 里精确计算要用到的包，加上 `moonbit/` 下的数、日期、拒绝计分和收发数据的部分。

后缀不写成 `.gz`：网页服务器会把这种文件当成另一个文件的压缩版，浏览器在途中就把它解开了。

编译器、标准库和编辑器的语言服务器必须出自同一个构建，否则编译器读不了标准库，补全也会给出编译器没有的东西。构建号和校验值只写在 `scripts/official.ts` 一处：

- 编译器来自 npm 的 `@moonbit/moonc-worker`，浏览器和沙箱用同一份；
- 标准库源码取自官方为这个构建发布的包，由上面这个编译器编出；
- 语言服务器等原生程序由 `scripts/toolchain.ts` 从官方下载，不进仓库。

换构建，或者改了 `moonbit/` 下的任何文件之后重新生成：

```sh
pnpm --filter @qualy/plugin-assessment-formula-moonbit library
```

`tests/library.test.ts` 会核对这里的文件与源码、与已安装的编译器是否一致。

`moonbitlang/core` 按 Apache License 2.0 发布，编译时未作修改；许可全文见 `LICENSE`，原附声明见 `NOTICE`。
