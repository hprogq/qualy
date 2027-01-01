# Qualy 文档入口

这里是仓库文档的主入口。根目录 `README.md` 只负责最短的项目介绍；本页按阅读任务指向现行说明。带有“归档”标记的材料用于追溯当时的取舍，不再指导当前开发。

## 第一次了解项目

1. [系统概览](architecture/overview.md)：Qualy 解决的问题、主要业务流程、代码边界和关键取舍。
2. [综测领域入口](domain/README.md)：批次、填报、审核、认定、计分和公示的权威规则。
3. [面试演示指南](qualy-demo-guide.md)：五个身份的操作顺序、简短讲解和扩展场景。

## 本地开发与验证

- [本地开发](development/getting-started.md)：工具链、启动方式、配置来源和安全边界。
- [验证指南](development/validation.md)：按改动类型选择检查，不把终端流水账写回长期文档。
- [开发态进程模型](development/runtime.md)：Vite、后端候选进程和热更新如何协作。
- [演示数据说明](notes/demo-data.md)：两个学院、进行中的演示批次、私有身份配置与基线验收。
- [StyleX 编写约定](development/stylex.md)：当前 UI 样式 API 和常见陷阱。
- AI 或自动化工具先读根目录 `AGENTS.md`，再按其中的任务路由打开必要文档。

## 深入设计与部署

- [插件化系统与运行边界](architecture/overview.md#插件和装配)：产品清单、描述器、能力和宿主职责。
- [数据库与迁移](architecture/database.md)：MikroORM、Kysely、中央迁移历史和部署约束。
- [浏览器公开面](architecture/browser-surface.md)：manifest、surface 身份和最小披露边界。
- [Web Release 协议](architecture/web-release.md)：旧标签页兼容、release store 和服务端校验。
- [公式运行时](architecture/formula-runtime.md)：一条公式怎样从源码变成分数，怎样增加一种语言。规则见[认定与公式计分](assessment-formula-recognition.md)，理由见 [ADR 0015](adr/0015-formula-languages-as-plugins.md)。
- [沙箱架构](architecture/sandbox.md)：公式在哪里编译和运行，怎样隔离。
- [后台任务](architecture/background-tasks.md)：不必让人等着的事情怎样记录、领取、重试和放弃。
- [机构](architecture/tenancy.md)：一套部署怎样服务多个机构，地址怎样对应机构，怎样新建、停用和删除。
- [额度与个人空间](architecture/allowances.md)：允许用多少由谁决定，本人的文件怎样保留和清理。
- [打开文件](architecture/documents.md)：使用者上传的文件怎样变成页面和文字，在哪里打开。
- [章程库](architecture/regulations.md)：一份文件怎样变成可以引用的条款，扫描件怎样校对，新版本发布后引用怎样更新。
- [AI 审核建议](architecture/review-advice.md)：申报怎样与材料对照，谁判断、谁比较，同意和撤回怎样生效。
- [协议与授权](architecture/agreements.md)：需要本人同意的事项怎样声明、何时询问、怎样保存。
- [批次历史与公示](architecture/publication.md)：批次的每一次变化怎样记录，怎样还原任意时刻，公示保存什么、什么时候给谁看。
- [租户设置与术语](architecture/settings.md)：设置目录和文档上下文。
- [使用说明](architecture/help.md)：每个页面怎样使用，由拥有它的插件声明，助手据此回答。
- [AI 网关与助手](architecture/assistant.md)：一项能力怎么声明，发给模型什么，操作怎么批准。分工的理由见 [ADR 0014](adr/0014-assistant-platform-boundary.md)。
- [生产部署](deployment.md)：镜像、迁移、双色切换、回滚和备份。
- [架构决策记录](adr/)：为什么采用当前方案，以及被替代方案的背景。

## 证据和历史材料

- [实测笔记](notes/)保存依赖行为、事故复盘和性能测量。它们是窄证据，不自动升级为全局规范。
- [上游问题草稿](upstream/)保存可独立提交给依赖项目的复现与状态。
- [历史设计](archive/README.md)保存仍有追溯价值的已完成方案。当前实现以代码、测试、ADR 和本页列出的现行文档为准。

文档发生冲突时，已接受的业务裁决和 ADR 说明“应该是什么”，代码和测试说明“现在实现了什么”。两者不一致时先记录差异，不用代码静默覆盖业务规范，也不为迁就历史方案修改现行行为。
