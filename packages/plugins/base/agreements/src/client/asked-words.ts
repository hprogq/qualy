import type { OwnAgreement } from './api.ts'
import type { Said } from './use-answers.ts'
import * as m from '#messages'

/**
 * Saying no now is saying no to what has come to it: what they agreed to
 * before is still something by itself, and goes on.
 */
export const keepsOn = ({ due, holds }: OwnAgreement): boolean => due && holds

/** what saying no is, for this one as it stands */
export const noTo = (one: OwnAgreement): Said => (keepsOn(one) ? 'kept' : 'declined')

/** how the question is put: as it is, or as one that was answered before it changed */
export const askedOf = (one: OwnAgreement) => {
  const { name, answer, told } = one
  return answer === null
    ? { title: told?.title ?? name, says: told?.says ?? '' }
    : {
        title: m.ask_updated({ name }),
        says: keepsOn(one)
          ? m.ask_wasAgreedMore()
          : answer === 'declined'
            ? m.ask_wasDeclined()
            : m.ask_wasAgreed(),
      }
}

/** what it comes to for somebody not to agree to what they are shown */
export const declinedOf = (one: OwnAgreement): string =>
  keepsOn(one) || one.answer === 'kept' ? m.ask_keeps() : (one.told?.declined ?? '')
