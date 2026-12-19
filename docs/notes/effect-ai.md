# Effect AI 实测笔记

## 结构化输出与多模态输入的请求形状（2026-12-19）

仓库尚未使用 AI 模块。本次只核对与 catalog 同版本（Effect 4.2.1）的上游行为，为以后接入做准备。

- 核心模块：已安装的 `effect` 包导出 `effect/ai`（源码 `repos/effect/packages/effect/src/ai/`），包括 `LanguageModel`、`Prompt`、`Tool` / `Toolkit`、`Telemetry`、`AgUiServer`。
- 提供方：`@effect/ai-openai-compat` 与 `@effect/ai-openai` 都在 `repos/effect/packages/ai/` 中，同为 4.2.1，尚未安装进本仓库。

探测方法：把 `repos/effect/packages/ai/openai-compat/src` 复制到临时目录，配合已安装的 `effect` 4.2.1 运行。用替换的 `HttpClient` 记录请求，并返回固定应答。没有访问任何真实模型服务。

### 已确认

- **接口与地址。** openai-compat 只调用 `POST {apiUrl}/chat/completions`，`apiUrl` 缺省为 OpenAI，可以换成任何兼容服务的前缀，鉴权为 `Authorization: Bearer`。
- **`LanguageModel.generateObject({ prompt, schema, objectName })` 的请求。**
  - 请求带 `response_format: { type: 'json_schema', json_schema: { name, schema, strict: true } }`。
  - 生成的 schema 中每个对象都是 `additionalProperties: false`，全部键都列入 `required`。
  - `Schema.optional` 字段改为"必填、可为 `null`"，以满足 OpenAI 严格模式。
- **数字类型要选对。**
  - `Schema.Number` 会生成 `anyOf: [number, "Infinity" | "-Infinity" | "NaN"]`，等于告诉模型可以输出这三个字符串。结构化输出应使用 `Schema.Finite` 或 `Schema.Int`。
  - `Schema.isBetween` 这类范围检查不会写进 JSON Schema，只在解码时校验。
- **两种失败的形状相同。** 应答不是 JSON，或不符合 Schema（例如枚举外的值），都以 `AiError` 失败，`reason._tag` 为 `StructuredOutputError`。消息带出错路径，例如 `Expected "moral" | "academic" | "sports" at ["category"]`，可以直接作为下一次请求的修正提示。
- **文件输入。**
  - PDF 字节编码为 `{ type: 'file', file: { filename, file_data: 'data:application/pdf;base64,…' } }`。
  - PDF 的 http(s) 地址被直接拒绝：Chat Completions 不支持 PDF URL。
  - 图片编码为 `{ type: 'image_url', image_url: { url: 'data:…', detail } }`。
- **用量映射。** 应答的 `usage` 映射为 `inputTokens.total / uncached / cacheRead` 与 `outputTokens.total / text / reasoning`，可以直接用于逐次记账。

### 未验证

- 境内兼容服务（例如通义千问的 OpenAI 兼容模式）是否接受 `json_schema` 严格模式，以及 Chat Completions 的 `file` 类型 PDF 输入。需要用真实密钥逐个模型验证。
- 在验证之前，设计不应依赖提供方直接读 PDF：
  - 文本型 PDF 和 docx 在服务端抽取文本并保留页码和段落位置；
  - 扫描件按页渲染成图片，以 `image_url` 发送。

  这样同一流程对不同提供方都成立，引用原文位置也由我们自己掌握。

- 不支持严格模式的服务可以改用 `strictJsonSchema: false`，仍由 `generateObject` 在解码时按 Schema 校验。
