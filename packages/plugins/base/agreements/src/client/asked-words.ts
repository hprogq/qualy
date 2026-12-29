import type { OwnAgreement } from './api.ts'
import * as m from '#messages'

/** how the question is put: as it is, or as one that was answered before it changed */
export const askedOf = ({ name, answer, told }: OwnAgreement) => ({
  title: answer === null ? (told?.title ?? name) : m.ask_updated({ name }),
  says:
    answer === null
      ? (told?.says ?? '')
      : answer === 'agreed'
        ? m.ask_wasAgreed()
        : m.ask_wasDeclined(),
})
