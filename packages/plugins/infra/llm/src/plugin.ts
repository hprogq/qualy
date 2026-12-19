import { Context, Layer } from 'effect'
import { ExtensionPoint, Plugin, type PluginFeature } from '@qualy/plugin-kit'
import type { Text } from '@qualy/text'
import type { DataClass } from './profiles.ts'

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
