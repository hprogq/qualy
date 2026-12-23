import type { AssistantCardContext } from '@qualy/ui-contract'
import type { ChangeEntry, LineEntry } from '../view.ts'

/**
 * What a component is told of one thing on a card, whatever the reader does
 * with the card. The server prepares its first frame from the same
 * (`Panel.server`).
 */
export const cardOf = (
  { status }: ChangeEntry,
  { card, object: { type, id, name }, left }: LineEntry,
): Pick<AssistantCardContext, 'card' | 'object' | 'status'> => ({
  card,
  object: { type, id, name },
  status: !left && (status === 'pending' || status === 'done') ? status : 'closed',
})
