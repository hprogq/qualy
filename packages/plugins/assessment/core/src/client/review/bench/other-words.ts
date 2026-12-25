import type { Message } from '@qualy/i18n-contract'
import type { OtherState } from '../../../review/other-states.ts'
import * as m from '#messages'

/** how another claim stands, in a word */
export const OTHER_STATE_WORD: Readonly<Record<OtherState, Message>> = {
  asked: m.bench_otherAsked,
  returned: m.bench_otherReturned,
  review: m.bench_otherReview,
  refused: m.bench_otherRefused,
  settled: m.bench_otherSettled,
}
