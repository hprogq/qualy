import { openAssistant, type AssistantReference } from '@qualy/web-runtime'
import { useAbilities, useNotice } from './access.ts'

/**
 * A page's own way into the assistant, for one of the abilities it may have.
 *
 * What it answers with opens the panel with the first words and what they are
 * about in the input, for the reader to finish and send. Null for a reader
 * who has no use of that ability here. It is known with the document, so a
 * key that is drawn for it is there from the first frame or not at all.
 */
export function useAsk(ability: string) {
  const { available } = useNotice()
  const { data } = useAbilities()
  if (!available || !data?.abilities.some(({ code }) => code === ability)) return null
  return (words: string, references: readonly AssistantReference[]) =>
    openAssistant(words, references, ability)
}
