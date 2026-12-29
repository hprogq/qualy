import type { AgreementChanged, AgreementUnavailable } from '../errors.ts'
import * as m from '#messages'

export const refusalWords = (refusal: AgreementChanged | AgreementUnavailable): string =>
  refusal._tag === 'AGREEMENT_CHANGED' ? m.refused_changed() : m.refused_unavailable()
