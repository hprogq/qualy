import type { QuestionBasisContext, QuestionContent } from '@qualy/plugin-assessment/surfaces'

/** the question as it stands on its page, for whoever is asked about it */
export interface WrittenQuestion {
  readonly item: QuestionBasisContext['item']
  readonly content: QuestionContent
}

/** and as it is sent to them: what it does not say yet is left out */
export const candidateOf = ({
  item,
  content: { title, scoreGroupId, itemType, config },
}: WrittenQuestion) => ({
  ...(item === null ? {} : { itemId: item.id }),
  ...(scoreGroupId === '' ? {} : { scoreGroupId }),
  title,
  itemType,
  config: {
    ...config,
    entryChannels: [...config.entryChannels] as ('participant' | 'administrative')[],
  },
})

/** the rule written on the question itself */
export const ruleOf = ({ content }: WrittenQuestion): string => {
  const { displayConfig } = content.config
  const basis =
    typeof displayConfig === 'object' && displayConfig !== null
      ? (displayConfig as { readonly basis?: unknown }).basis
      : undefined
  return typeof basis === 'string' ? basis.trim() : ''
}
