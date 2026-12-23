import type { CreationPreview } from './api.ts'
import type { Text } from '@qualy/text'
import { ExtensionPoint, Plugin } from '@qualy/plugin-kit'
import type { Principal } from '@qualy/rbac-contract'
import { Effect, Schema, SchemaIssue } from 'effect'
import type { Tool } from 'effect/ai'

export type ToolLevel = 'read' | 'draft' | 'proposal' | 'record' | 'question'
export interface ToolContext {
  principal: Principal
  conversationId: string
  turnId: string
  callId: string
}
export interface ToolResult {
  subject?: { type: string; name: string }
  value: unknown
  failure?: boolean
  autoApplied?: true
  object?: { type: string; id: string; version: string; name: string }
  summary?: string
  artifact?: Record<string, unknown>
}
// Only successful writes in this conversation. Carried progress and
// user-reviewed changes are not authority to edit a draft.
export interface WriteReceipt {
  readonly tool: string
  readonly object: NonNullable<ToolResult['object']>
  readonly kind: 'created' | 'auto-applied'
}
// Expensive preparation (including any sandbox work) precedes the short
// transaction that commits the write and its matching tool receipt.
export type Prepared =
  | ToolResult
  | { commit: Effect.Effect<ToolResult>; confirmation: typeof CreationPreview.Type }
  | { commit: (writes: readonly WriteReceipt[]) => Effect.Effect<ToolResult>; confirmation?: never }
export interface BoundTool {
  readonly capability?: string
  readonly objectType?: string
  tool: Tool.Any
  level: ToolLevel
  instructions?: string
  terms?: Readonly<Record<string, Text>>
  run: (input: unknown, context: ToolContext) => Effect.Effect<Prepared>
  saved?: (
    artifact: Record<string, unknown>,
    as: Principal,
    conversation: string,
  ) => Effect.Effect<string | null>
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
    options: Pick<BoundTool, 'instructions' | 'terms' | 'stale' | 'saved'> = {},
  ): BoundTool => ({
    tool,
    level,
    ...options,
    run: (input, context) =>
      Schema.decodeUnknownEffect<Schema.Codec<A, I>>(tool.parametersSchema)(input, {
        onExcessProperty: 'error',
        errors: 'all',
      }).pipe(
        Effect.matchEffect({
          onFailure: (error) =>
            Effect.succeed({
              failure: true,
              value: {
                error: 'invalid-parameters',
                tool: tool.name,
                issues: SchemaIssue.makeFormatterStandardSchemaV1()(error.issue)
                  .issues.slice(0, 5)
                  .map(({ path, message }) => ({
                    path: (path ?? []).map(String).join('.').slice(0, 128),
                    expected: message.split(', got ')[0]!.slice(0, 180),
                  })),
              },
            }),
          onSuccess: (args) => handler(args, context),
        }),
      ),
  }),
}

export {
  AbilityDeclarations,
  Assistant,
  MOVED,
  compileAbilities,
  refused,
  type Ability,
  type AbilityObject,
  type AbilityTools,
  type Outcome,
  type Refused,
  type Standing,
  type Step,
} from './capability.ts'
