import { Effect, Option } from 'effect'
import { authTerms } from '@qualy/auth-contract/terms'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { TenantSettings } from '@qualy/settings-contract/effect'
import { render } from '@qualy/text'
import { assessmentTerms } from '../terms.ts'

// What things are called where a question is asked.
//
// A question to a model is written with places for these, and holds none of
// them itself: whoever uses the product may not be who its author had in
// mind, and an institution that calls something by another name is asked
// about in that name.

export interface PromptWords {
  /** somebody whose claims these are */
  readonly participant: string
  readonly entry: string
  readonly item: string
  readonly reviewer: string
  /** what the institution numbers its people with */
  readonly identifier: string
}

/** a question with every {word} in it said; one that is none of them is a slip of ours */
export const said = (template: string, words: PromptWords): string =>
  template.replace(/\{([a-z]+)\}/g, (whole, name: string) => {
    const word = words[name as keyof PromptWords]
    if (word === undefined) throw new Error(`a prompt asks for ${whole}`)
    return word
  })

/** the language a question is asked in and its answers are kept in, whoever reads them */
export const PROMPT_LOCALE: SupportedLocale = 'zh-CN'

export const promptWords = Effect.fn('Assessment.promptWords')(function* (tenantId: string) {
  const settings = yield* Effect.serviceOption(TenantSettings)
  const say = (term: keyof typeof assessmentTerms) =>
    render(assessmentTerms[term], { locale: PROMPT_LOCALE })
  return {
    participant: say('participant'),
    entry: say('entry'),
    item: say('item'),
    reviewer: say('reviewer'),
    identifier: Option.isSome(settings)
      ? yield* settings.value.resolveTerm(tenantId, authTerms.businessNumber, PROMPT_LOCALE)
      : authTerms.businessNumber.id,
  } satisfies PromptWords
})
