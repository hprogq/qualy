import type { AssistantCardContext } from '@qualy/ui-contract'
import type { ChangeEntry } from '../view.ts'

/**
 * What a card's component is told of it, whatever the reader does with the
 * card. The server prepares its first frame from the same (`Panel.server`).
 */
export const cardOf = ({
  card,
  object: { type, id, name },
  status,
}: ChangeEntry): Pick<AssistantCardContext, 'card' | 'object' | 'status'> => ({
  card,
  object: { type, id, name },
  status: status === 'pending' || status === 'done' ? status : 'closed',
})
