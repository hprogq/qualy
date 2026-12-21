import { ExtensionPoint, Plugin } from '@qualy/plugin-kit'
import type { Principal } from '@qualy/rbac-contract'
import { Effect, Schema } from 'effect'
import type { Tool } from 'effect/ai'

export type ToolLevel = 'read' | 'draft' | 'proposal' | 'record' | 'question'
export interface ToolContext {
  principal: Principal
  conversationId: string
  turnId: string
  callId: string
}
export interface ToolResult {
  value: unknown
  failure?: boolean
  object?: { type: string; id: string; version: string; name: string }
  summary?: string
  artifact?: Record<string, unknown>
}
// Expensive preparation (including any sandbox work) precedes the short
// transaction that commits the write and its matching tool receipt.
export type Prepared = ToolResult | { commit: Effect.Effect<ToolResult> }
export interface BoundTool {
  tool: Tool.Any
  level: ToolLevel
  instructions?: string
  run: (input: unknown, context: ToolContext) => Effect.Effect<Prepared>
  stale?: (artifact: Record<string, unknown>, as: Principal) => Effect.Effect<boolean>
}
export const AssistantToolDeclarations = ExtensionPoint.make<
  Effect.Effect<readonly BoundTool[], never, unknown>
>('@qualy/plugin-assistant/tools', { phase: 'runtime' })
export const AssistantTools = {
  declare: <R>(bind: Effect.Effect<readonly BoundTool[], never, R>) =>
    Plugin.contribute(AssistantToolDeclarations, bind),
  define: <A, I>(
    tool: Tool.Any & { readonly parametersSchema: Schema.Codec<A, I> },
    level: ToolLevel,
    handler: (args: A, context: ToolContext) => Effect.Effect<Prepared>,
    options: Pick<BoundTool, 'instructions' | 'stale'> = {},
  ): BoundTool => ({
    tool,
    level,
    ...options,
    run: (input, context) =>
      Schema.decodeUnknownEffect<Schema.Codec<A, I>>(tool.parametersSchema)(input, {
        onExcessProperty: 'error',
      }).pipe(
        Effect.matchEffect({
          onFailure: () =>
            Effect.succeed({
              failure: true,
              value: { error: 'invalid-parameters', expected: tool.name },
            }),
          onSuccess: (args) => handler(args, context),
        }),
      ),
  }),
}
