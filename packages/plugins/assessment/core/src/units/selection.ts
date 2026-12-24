import { Effect } from 'effect'
import { BatchReferenceInvalid } from '../errors.ts'
import { nodesByIds } from './db.ts'

/** the selection as a validated, deduplicated set of living units */
export const validateScopeSelection = (tenantId: string, ids: readonly string[]) =>
  Effect.gen(function* () {
    const wanted = [...new Set(ids)].sort()
    if (wanted.length === 0) {
      return yield* new BatchReferenceInvalid({ reference: 'scope-empty' })
    }
    const nodes = yield* nodesByIds(tenantId, wanted)
    if (nodes.length !== wanted.length) {
      return yield* new BatchReferenceInvalid({ reference: 'scope-node' })
    }
    // union semantics make a nested pair harmless and, precisely therefore,
    // confusing; refused rather than silently collapsed
    for (const a of nodes) {
      for (const b of nodes) {
        if (a.id !== b.id && (b.path === a.path || b.path.startsWith(`${a.path}.`))) {
          return yield* new BatchReferenceInvalid({ reference: 'scope-nested' })
        }
      }
    }
    return nodes
  })
