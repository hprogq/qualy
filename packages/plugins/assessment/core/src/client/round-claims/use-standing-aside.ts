import { useList } from '@qualy/web-i18n'
import { useWhen } from '@qualy/web-runtime/when'
import { briefSpan, spanWord, stepWord } from '../claims/words.ts'
import type { ClaimDto } from './use-round-claims.ts'
import * as m from '#messages'

/** what stands beside a claim's state: how long it has, how long it has waited, or when it ended */
export const useStandingAside = () => {
  const when = useWhen()
  const listed = useList()
  return (
    claim: ClaimDto,
    now: number,
    /** a length of time in one unit, for a line with little room beside the claim's name */
    brief = false,
  ): { readonly says: string; readonly why: boolean } | null => {
    const plain = (says: string) => ({ says, why: false })
    const span = brief ? briefSpan : spanWord
    switch (claim.state) {
      case 'stuck':
        return claim.step === null ? null : plain(stepWord(claim.step, listed))
      case 'owner': {
        if (claim.dueAt === null) return null
        const left = Date.parse(claim.dueAt) - now
        return plain(left <= 0 ? m.queue_overdue() : m.queue_left({ span: span(left) }))
      }
      case 'review':
        return claim.waitingSince === null
          ? null
          : plain(span(Math.max(0, now - Date.parse(claim.waitingSince))))
      case 'refused':
        return claim.reason !== null
          ? { says: claim.reason, why: true }
          : claim.decidedAt === null
            ? null
            : plain(when.day(Date.parse(claim.decidedAt)))
      case 'settled':
        return plain(when.day(Date.parse(claim.decidedAt ?? claim.filedAt)))
      default:
        return plain(when.day(Date.parse(claim.filedAt)))
    }
  }
}
