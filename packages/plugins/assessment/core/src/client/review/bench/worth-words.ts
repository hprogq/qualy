import { points } from '../../claims/words.ts'
import type { Determination } from './use-determination.ts'
import * as m from '#messages'

export interface Worth {
  readonly says: string
  readonly tone: 'figure' | 'quiet' | 'bad'
}

/** more of them than this are counted and not named */
const NAMED = 3

/** what the values come to as they stand, or what keeps them from coming to anything */
export const worthWords = (
  { preview, fields, problemOf, nameOf }: Determination,
  listed: (names: readonly string[]) => string,
): Worth => {
  switch (preview.kind) {
    case 'amount':
      return { says: points(preview.amount), tone: 'figure' }
    case 'checking':
      return { says: m.bench_worthChecking(), tone: 'quiet' }
    case 'refused':
      return { says: preview.reason, tone: 'bad' }
    case 'unavailable':
      return { says: m.bench_worthUnavailable(), tone: 'quiet' }
    case 'issues':
      return { says: m.bench_worthWrong(), tone: 'bad' }
    default: {
      // a value that cannot be taken is said beside it; one that is not there is only marked
      if (fields.some(({ id }) => typeof problemOf(id) === 'string'))
        return { says: m.bench_worthWrong(), tone: 'bad' }
      const owed = fields.filter(({ id }) => problemOf(id) === null).map(({ id }) => nameOf(id))
      return {
        says:
          owed.length > NAMED
            ? m.bench_worthOwedMany({ count: owed.length })
            : m.bench_worthOwed({ fields: listed(owed) }),
        tone: 'bad',
      }
    }
  }
}
