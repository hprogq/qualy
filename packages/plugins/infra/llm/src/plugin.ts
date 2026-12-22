import type { Orm } from '@qualy/plugin-database/server'
import { Context, Layer, type Effect } from 'effect'
import { ExtensionPoint, Plugin, type PluginFeature } from '@qualy/plugin-kit'
import type { Text } from '@qualy/text'
import type { DataClass, ModelProfile } from './profiles.ts'

// The gateway's face for the plugins that call it: each declares, ahead of
// time, what it will call a model for and what kind of data that sends.
//
// The declarations are what a tenant is told before it turns models on - the
// features in the notice - and the gateway sends nothing for a purpose
// nobody declared, or with a kind of data its declaration does not name. A
// plugin added to the assembly with a new purpose changes what the tenant
// confirmed, so the switch asks again.

export interface LlmPurpose {
  /** a dotted code the declaring plugin owns: `assessment-assist.item-proposal` */
  readonly code: string
  /** the one kind of data calls for this purpose carry */
  readonly dataClass: DataClass
  /** the feature's name in the notice */
  readonly label: Text
  /** what the feature sends, in one sentence, in the notice */
  readonly description: Text
}

export interface LlmPurposeDeclaration {
  readonly owner: string
  readonly purposes: readonly LlmPurpose[]
}

export interface RegisteredPurpose extends LlmPurpose {
  readonly owner: string
}

/** every purpose the assembly declared, in plugin order */
export class LlmPurposeCatalog extends Context.Service<
  LlmPurposeCatalog,
  readonly RegisteredPurpose[]
>()('@qualy/plugin-llm/LlmPurposeCatalog') {}

export const LlmPurposeDeclarations = ExtensionPoint.make<LlmPurposeDeclaration>(
  '@qualy/plugin-llm/purposes',
  { phase: 'prepare' },
)

const CODE = /^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)+$/

/** the declarations flattened with their owners, a code claimed twice or malformed refused */
export const compilePurposes = (
  declarations: readonly LlmPurposeDeclaration[],
): RegisteredPurpose[] => {
  const owners = new Map<string, string>()
  const catalog: RegisteredPurpose[] = []
  for (const declaration of declarations) {
    for (const purpose of declaration.purposes) {
      if (!CODE.test(purpose.code) || purpose.code.length > 63) {
        throw new Error(`model purpose "${purpose.code}" of ${declaration.owner} is malformed`)
      }
      if (purpose.dataClass === 'personal') {
        throw new Error(
          `model purpose ${purpose.code} of ${declaration.owner} declares personal data, which no model may receive`,
        )
      }
      const previous = owners.get(purpose.code)
      if (previous !== undefined) {
        throw new Error(
          `model purpose ${purpose.code} is declared by both ${previous} and ${declaration.owner}`,
        )
      }
      owners.set(purpose.code, declaration.owner)
      catalog.push({ ...purpose, owner: declaration.owner })
    }
  }
  return catalog
}

export const LlmPurposes = {
  /** declares what this plugin calls a model for */
  declare: (owner: string, purposes: readonly LlmPurpose[]): PluginFeature =>
    Plugin.contribute(LlmPurposeDeclarations, { owner, purposes }),

  /** the gateway's interpretation: the finished catalog, before any layer builds */
  provider: Plugin.provideExtension(LlmPurposeDeclarations, {
    compile: (declarations) =>
      Layer.succeed(
        LlmPurposeCatalog,
        compilePurposes(declarations.map((declaration) => declaration.value)),
      ),
  }),
}

interface FeatureTerm {
  readonly id: string
  readonly label: Text
}
export interface AiFeature {
  /** Capabilities name their parent service and only their additional models. */
  readonly service?: string
  readonly models?: readonly ModelProfile[]
  readonly code: string
  readonly name: Text
  readonly permission: string
  readonly purpose: FeatureTerm
  readonly data: readonly FeatureTerm[]
  readonly retention: readonly (FeatureTerm & { readonly duration: string })[]
  readonly advice: Text
  readonly onCloseCapability?: (
    tenantId: string,
    code: string,
    userId?: string,
  ) => Effect.Effect<void, never, Orm>
  readonly onDisable?: (tenantId: string) => Effect.Effect<void, never, Orm>
}
export class FeatureCatalog extends Context.Service<FeatureCatalog, readonly AiFeature[]>()(
  '@qualy/plugin-llm/Features',
) {}
const declarations = ExtensionPoint.make<AiFeature>('@qualy/plugin-llm/features', {
  phase: 'prepare',
})
export const compileFeatures = (items: readonly AiFeature[]) => {
  const ids = new Set<string>()
  for (const item of items) {
    if (
      !CODE.test(item.code) ||
      !item.data.length ||
      (!item.service && !item.retention.length) ||
      !item.permission
    )
      throw new Error('Invalid AI feature ' + item.code)
    for (const id of [
      item.code,
      item.purpose.id,
      ...item.data.map((x) => x.id),
      ...item.retention.map((x) => x.id),
    ]) {
      if (!CODE.test(id) || id.length > 63 || ids.has(id))
        throw new Error('Duplicate or invalid AI identifier ' + id)
      ids.add(id)
    }
    for (const term of item.retention)
      if (!/^P[1-9][0-9]*[DMY]$/.test(term.duration)) throw new Error('Invalid retention period')
  }
  for (const item of items)
    if (item.service && !items.some((parent) => !parent.service && parent.code === item.service))
      throw new Error('Unknown AI service ' + item.service)
  return items
}
export const AiFeatures = {
  declare: (feature: AiFeature) => Plugin.contribute(declarations, feature),
  provider: Plugin.provideExtension(declarations, {
    compile: (items) => Layer.succeed(FeatureCatalog, compileFeatures(items.map((x) => x.value))),
  }),
}
