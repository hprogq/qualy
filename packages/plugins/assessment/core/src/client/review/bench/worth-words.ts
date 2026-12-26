import { points } from '../../claims/words.ts'
import type { Determination } from './use-determination.ts'
import * as m from '#messages'

/** what the values come to as they stand, or what keeps them from coming to anything */
export const worthWords = ({
  preview,
  fields,
  problemOf,
}: Determination): { readonly says: string; readonly tone: 'figure' | 'quiet' | 'bad' } => {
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
      const wrong = fields.some(({ id }) => typeof problemOf(id) === 'string')
      return { says: (wrong ? m.bench_worthWrong : m.bench_worthOwed)(), tone: 'bad' }
    }
  }
}
