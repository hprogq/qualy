import type { AssistantCardContext } from '@qualy/ui-contract'
import type { LineEntry } from '../view.ts'

/**
 * What a component is told of one thing on a card, whatever the reader does
 * with the card. The server prepares its first frame from the same
 * (`Panel.server`).
 */
export const cardOf = ({
  card,
  object: { type, id, name },
  state,
}: LineEntry): Pick<AssistantCardContext, 'card' | 'object' | 'status'> => ({
  card,
  object: { type, id, name },
  status: state === 'waiting' ? 'pending' : state === 'done' ? 'done' : 'closed',
})
