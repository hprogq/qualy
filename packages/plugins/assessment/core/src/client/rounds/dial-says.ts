import { spanOf } from '@qualy/ui/instant'
import type { When } from '@qualy/web-runtime/when'
import { LAST } from '../times/acts.ts'
import type { Stand } from '../times/stand.ts'
import { leftWord } from '../times/words.ts'
import { endedAtOf, type Round } from './round.ts'
import * as m from '#messages'

// What the ring in the middle of the page says: one figure with the words
// around it, or where there is none, how the round stands in a word.

/** a figure and what it counts */
export interface Figure {
  readonly value: string
  readonly unit: string | null
}

export interface DialSays {
  /** what the figure is of: the name of a stage, with the words around it */
  readonly above: readonly [before: string, stage: string, after: string] | null
  readonly figure: Figure | null
  /** where there is no figure, how the round stands in a word */
  readonly word: string | null
  readonly below: string | null
  /** the moment that is said there, to the minute */
  readonly at: number | null
}

const figureOf = (ms: number): Figure => {
  if (ms < LAST) return { value: leftWord(ms), unit: null }
  const { unit, value } = spanOf(ms)
  return unit === 'days'
    ? { value: String(value), unit: m.rounds_days({ count: value }) }
    : unit === 'hours'
      ? { value: String(value), unit: m.rounds_hours({ count: value }) }
      : { value: String(Math.max(1, value)), unit: m.rounds_minutes({ count: Math.max(1, value) }) }
}

/** a sentence about a stage, taken apart where the name of the stage stands in it */
const around = (stage: string, said: (inputs: { stage: string }) => string) => {
  const [before = '', after = ''] = said({ stage: '\u0000' }).split('\u0000')
  return [before, stage, after] as const
}

export const dialSays = (round: Round, stand: Stand, when: When): DialSays => {
  const none = { above: null, figure: null, word: null, below: null, at: null }
  if (round.status === 'archived') {
    const at = endedAtOf(round)
    return { ...none, word: m.status_archived(), below: at === null ? null : when.day(at) }
  }
  if (round.status === 'draft') {
    return { ...none, word: m.status_draft(), below: m.desk_notBegun() }
  }
  const { stage, left, now } = stand
  if (stage === null) {
    const begins = round.timeline.find(({ status }) => status === 'future')?.entry.at ?? null
    if (begins === null) return { ...none, word: stand.name, below: m.desk_noTime() }
    const at = Date.parse(begins)
    return {
      above: ['', '', m.rounds_untilStart()],
      figure: figureOf(Math.max(60_000, at - now)),
      word: null,
      below: m.desk_begins({ at: when.due(at) }),
      at,
    }
  }
  if (left !== null && stage.until !== null) {
    return {
      above: around(stage.name, m.rounds_left),
      figure: figureOf(left),
      word: null,
      below: m.batch_stageDeadline({ when: when.due(stage.until) }),
      at: stage.until,
    }
  }
  const last = round.timeline.at(-1)?.status === 'current'
  return stage.at === null
    ? { ...none, word: stage.name }
    : {
        above: around(stage.name, m.rounds_running),
        figure: figureOf(Math.max(60_000, now - stage.at)),
        word: null,
        // nothing comes after the last stage for it to end with
        below: last ? null : m.rounds_noEnd(),
        at: null,
      }
}
