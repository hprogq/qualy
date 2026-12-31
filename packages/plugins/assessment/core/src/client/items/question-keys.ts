import { isProposed } from '@qualy/ui-contract'

// What a question goes by where its changes are kept: its id once it was saved,
// and until then a name it is composed under, in the address of its page too.

/** what the list says of a question with changes */
export interface UnsavedQuestion {
  readonly title: string
  /** the section it is being composed into */
  readonly groupId: string
}

/** the key of a saved question */
const ITEM = 'item:'
export const itemKey = (itemId: string) => `${ITEM}${itemId}`
/** the questions among these keys that are there already, as what they are to everybody else */
export const itemsOf = (keys: Iterable<string>) =>
  [...keys].flatMap((key) =>
    key.startsWith(ITEM) ? [{ type: 'assessment-item', id: key.slice(ITEM.length) }] : [],
  )

/** how a question with no id yet is spelled, in the address and as a key */
export const DRAFT = 'draft:'
export const draftKey = (localId: string) => `${DRAFT}${localId}`

/** what it is called in an address: one that is proposed goes by that name wherever it is */
export const addressOf = (question: string): string => {
  const local = question.startsWith(DRAFT) ? question.slice(DRAFT.length) : ''
  return isProposed(local) ? local : question
}

/** a counter, so two things composed in one moment never share a name */
let composed = 0
/** what a new question is composed under until it is saved */
export const newQuestion = () =>
  draftKey(`${Date.now().toString(36)}${(composed += 1).toString(36)}`)
