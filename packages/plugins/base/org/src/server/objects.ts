import { Effect } from 'effect'
import type { ObjectReader } from '@qualy/plugin-ui-registry/plugin'
import { Org } from './index.ts'

// What one unit, and one kind of unit, is called, by the rule of its own page.

export const unitName = Effect.map(
  Org,
  (org) =>
    (id: string, { principal }: ObjectReader) =>
      Effect.map(org.readNodeCard(principal.tenantId, id, principal), ({ node }) => ({
        name: node.name,
      })),
)

export const unitTypeName = Effect.map(
  Org,
  (org) =>
    (id: string, { principal }: ObjectReader) =>
      Effect.map(org.listTypes(principal.tenantId, principal), (types) => {
        const type = types.find((one) => one.id === id)
        return type && { name: type.name }
      }),
)
