import { Effect } from 'effect'
import type { ObjectReader } from '@qualy/plugin-ui-registry/plugin'
import { Assessment } from './index.ts'

// What one round and one of its questions is called, by the rule of its page.

export const batchName = Effect.map(
  Assessment,
  (assessment) =>
    (id: string, { principal }: ObjectReader) =>
      Effect.map(assessment.nameOfBatch(principal.tenantId, id, principal), (name) => ({ name })),
)

export const itemName = Effect.map(
  Assessment,
  (assessment) =>
    (id: string, { principal }: ObjectReader) =>
      Effect.map(
        assessment.getItem(principal.tenantId, id, principal),
        ({ title, currentRevision }) => ({
          name: title,
          ...(currentRevision ? { version: String(currentRevision.revisionNo) } : {}),
        }),
      ),
)
