# Effect AI 实测笔记

## 结构化输出与多模态输入的请求形状（2026-12-19）

本节只核对与 catalog 同版本（Effect 4.2.1）的上游行为，用替换的 `HttpClient` 完成，没有访问真实服务。真实提供方的结果见下一节。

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

### 更正

- 原先写的「不支持严格模式的服务可以改用 `strictJsonSchema: false`」是错的。`strictJsonSchema: false` 仍发送 `response_format.type = 'json_schema'`，只是把 `strict` 置为 `false`。服务若根本不支持 `json_schema`，这个开关不能降级，需要单独发 `json_object` 并在本地解码。下面四个被测模型都支持 `json_schema`，网关目前没有 `json_object` 路径。
- 原先写的「用量可以直接用于逐次记账」只对成功调用成立。`generateObject` 解码失败时，错误里只有 `StructuredOutputError`，拿不到 `usage`，而这次调用已经计费。另外，`StructuredOutputError.responseText` 带着模型原文，不能整体写入日志或持久化。

## 真实提供方探测（2026-12-19）

只用合成数据和 `docs/terms.md` 的公开条款。经 `@effect/ai-openai-compat` 4.2.1 发送，地址为各家 OpenAI 兼容端点，请求与应答由一个包住 `fetch` 的 `HttpClient` 记录。每个模型跑四组：简单对象、故意要求越界值的违约提示、第六条正文（含两张表）、第六条截图。截图为浏览器渲染、轻微倾斜的 PNG，约 197 KB。

| 模型                             | 结构化（文本 / 截图） | 关闭思考                         | 第六条耗时（文本 / 截图）         | 备注                                                                                                                         |
| -------------------------------- | --------------------- | -------------------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| 百炼 `qwen4-max`                 | 通过 / 通过           | `enable_thinking: false`         | 32 s / 15 s                       | 唯一把「期末奖励最高分」理解为按职务取最高、把兼任和裁量条款列为阻断性未决项的模型；文本与截图结果一致                       |
| 百炼 `qwen3.8-flash`             | 通过 / 通过           | 同上                             | 22 s / 8 s                        | 把「最高分」当作固定分；截图把两张表并成一张                                                                                 |
| 百炼 `qwen3.7-plus`              | 通过 / **失败**       | 同上                             | 35 s / —                          | 带图片时返回形似 JSON Schema 的数组而不是对象，严格模式没有约束住；文本输出为英文标题                                        |
| TokenHub `hy4`                   | 通过 / 通过           | `thinking: { type: 'disabled' }` | 87 s / 52 s（重跑一次超过 240 s） | 默认开启思考：一条献血规则 149 s、5,400 个推理 token。`enable_thinking: false` 只能减半，`reasoning_effort: 'none'` 也能关闭 |
| TokenHub `hy4-flash`             | 通过 / 通过           | 同上                             | 14 s / 13 s                       | 截图结果语义错误：分值全为 0，条款原文写进了上限字段                                                                         |
| OpenAI `gpt-6.3-astra`（开发用） | 通过 / 通过           | —                                | 22 s / 20 s                       | 倾向合并为一项并列出大量未决项                                                                                               |

- **严格模式的实际效果**：违约提示要求输出枚举外的 `volunteer` 和 `image`，五个模型的应答都留在枚举内，只有 `qwen3.7-plus` 截图那一次越出 Schema。严格模式只是请求，最终以本地 Schema 解码为准。
- **用量回传**：都返回 `prompt_tokens` / `completion_tokens`。百炼带 `cached_tokens` 和 `image_tokens`（这张截图为 938 个图片 token），TokenHub 带 `reasoning_tokens`。`qwen4-max` 的输入计数比同提示的其他模型多约 200 个 token。
- **错误形状**：错误 key 在两家都映射为 `AuthenticationError`（401）。不存在的模型在百炼映射为 `InvalidRequestError`（404），在 TokenHub 为 400。连接失败映射为 `NetworkError`（`TransportError`，可重试）。错误消息里带完整请求地址，百炼的地址包含业务空间 ID，因此网关不把提供方消息写入日志或错误。
- **图片发送方式**：base64 形式的这张截图约 263 KB，按生产服务器 5 Mbps 出网约 0.4 s，远小于生成耗时。COS 预签名 URL 方式未测：需要往桶里写测试对象，并在 M4 的数据边界裁决中一并决定。
- **以上不是评测**。这里只确认协议行为和明显的质量差异，评测 A 用正式数据集和真实候选结构另行完成。

## 网关如何取得解码失败时的用量

`LanguageModel.generateObject` 在解码前调用当前的 `Telemetry.CurrentSpanTransformer`，参数里含全部应答片段，其中 `finish` 片段带 `usage`（`repos/effect/packages/effect/src/ai/LanguageModel.ts` 的 `generateObject`，先 `applySpanTransformer`，后 `resolveStructuredOutput`）。网关为每次调用提供一个只记录 `finish.usage` 的转换器，因此 Schema 不通过的应答也能按真实用量结算，不需要包装传输层。这依赖上游调用顺序；升级 Effect 时由 `packages/plugins/infra/llm/tests/gateway.test.ts` 的「解码失败也计费」用例把关。
