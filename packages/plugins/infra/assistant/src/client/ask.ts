import { beginAssistant } from '@qualy/web-runtime'
import { useAbilities, useNotice } from './access.ts'

/**
 * A page's own way into the assistant, for one of the abilities it may have.
 *
 * What it answers with opens the panel on what there is to begin with on this
 * page, in a conversation of its own. Null for a reader who has no use of
 * that ability here. It is known with the document, so a key that is drawn
 * for it is there from the first frame or not at all.
 */
export function useBegin(ability: string): (() => void) | null {
  const { available } = useNotice()
  const { data } = useAbilities()
  return available && data?.open.includes(ability) ? beginAssistant : null
}
