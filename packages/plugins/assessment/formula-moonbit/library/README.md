# 公式用的标准库

这两个文件由 `scripts/library.ts` 生成，不手改：

- `compiler.library.gz`：编译公式用，由依赖里那一版官方编译器从 `moonbitlang/core` 的源码编出。
- `editor.library.gz`：只给编辑器的语言服务器看。官方的浏览器版语言服务器停在 2026 年 6 月，只认同一时期的库，所以由那一时期的编译器另编一份。它不参与编译，也不判断对错。

两份都在标准库之上加了 `moonbit/` 下的包：公式直接能用的数、日期和拒绝计分，以及收发数据的部分。

编译器版本、源码提交和校验值都写在脚本里。换版本、或者改了 `moonbit/` 下的任何文件之后重新生成：

```sh
pnpm --filter @qualy/plugin-assessment-formula-moonbit library
```

`tests/library.test.ts` 会核对这里的文件与源码、与已安装的编译器是否一致。

`moonbitlang/core` 按 Apache License 2.0 发布，未作修改；许可全文见 `LICENSE`，原附声明见 `NOTICE`。
