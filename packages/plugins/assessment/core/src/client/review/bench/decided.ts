import type { Message } from '@qualy/i18n-contract'
import type { SessionEntry } from '../sitting.ts'
import * as m from '#messages'

export type Decided = SessionEntry['decision']

/** the four ways a claim leaves the desk, in the order they are counted */
export const DECISIONS: readonly Decided[] = ['approve', 'reject', 'supplement', 'escalate']

/** what was done with a claim */
export const DECIDED_WORD: Readonly<Record<Decided, Message>> = {
  approve: m.bench_didPass,
  reject: m.bench_didRefuse,
  supplement: m.bench_didAsk,
  escalate: m.bench_didRaise,
}

/** the same as the name of a tally */
export const DECISION_WORD: Readonly<Record<Decided, Message>> = {
  approve: m.bench_pass,
  reject: m.bench_refuse,
  supplement: m.bench_ask,
  escalate: m.bench_raise,
}
