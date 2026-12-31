import { Effect, Schema as S } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { Regulations } from '@qualy/plugin-assessment-basis/plugin'
import { Assistant } from '@qualy/plugin-assistant/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { BATCH, CHARTER, CLAUSES } from '../items.ts'
import { items } from './item-ability.ts'

// Clauses of a regulation that go along with a message, for whoever sets up a
// round out of them: chosen in the window of the regulations, and read here
// once more by what the sender may read of them.

const m = messageRefs<typeof M>(import.meta.url)
const isId = S.is(uuidInput)

export const clauses = Assistant.material(items, {
  id: CLAUSES,
  icon: 'scroll-text',
  label: text(m.material_clauses),
  read: Effect.map(
    Regulations,
    (regulations) =>
      (chosen, { principal, locale }) =>
        Effect.map(
          regulations.chosen(
            principal,
            chosen.flatMap(({ id, within }) =>
              isId(id) ? [{ id, batchId: within?.type === BATCH ? within.id : undefined }] : [],
            ),
            locale,
          ),
          (found) =>
            found.map(({ name, cite, text: words, charterId, charter }) => ({
              name,
              cite,
              text: words,
              object: { type: CHARTER, id: charterId, name: charter },
            })),
        ),
  ),
})
