import { spanWord } from '../claims/words.ts'
import { formatDateTime, useLocale } from '@qualy/web-i18n'
import { useWhen } from '@qualy/web-runtime/when'
import { useClockZone } from '@qualy/web-runtime/when'
import { PERMISSION_WORDS } from '../phase/operation-words.ts'
import type { PhaseGatedCode } from '../../permission-codes.ts'
import type { Gap, Unsaved } from './edits.ts'
import type { Stage, StageStanding } from './plan.ts'
import * as m from '#messages'

// What is said of a stage, in the words every part of the page uses.

export const STANDING_WORDS: Readonly<Record<StageStanding, () => string>> = {
  over: m.stages_over,
  now: m.stages_now,
  later: m.stages_later,
  undated: m.stages_undated,
}

/** what an action is called, whatever version of the page is asked about it */
export const actName = (code: string): string =>
  code in PERMISSION_WORDS ? PERMISSION_WORDS[code as PhaseGatedCode].label() : code

export const actsSaid = (codes: readonly string[]): string =>
  codes.map(actName).join(m.settings_listJoin())

const editSaid = (one: Unsaved): string => {
  switch (one.of) {
    case 'opened':
      return m.stages_unsavedOpened({ acts: actsSaid(one.codes) })
    case 'closed':
      return m.stages_unsavedClosed({ acts: actsSaid(one.codes) })
    case 'name':
      return m.stages_unsavedName()
    case 'description':
      return m.stages_unsavedDescription()
    case 'note':
      return m.stages_unsavedNote()
    case 'items':
      return m.stages_unsavedItems()
    case 'people':
      return m.stages_unsavedPeople()
  }
}

/** everything that is not saved: each stage once, with all that was changed about it */
export const unsavedSaid = (all: readonly Unsaved[]): string =>
  [...new Set(all.map(({ id }) => id))]
    .map((id) => all.filter((one) => one.id === id))
    .map((edits) =>
      m.stages_unsaved({
        stage: edits[0]!.stage,
        edits: edits.map(editSaid).join(m.records_comma()),
      }),
    )
    .join(m.stages_unsavedJoin())

export const gapSaid = ({ stage, opens, closes }: Gap): string =>
  m.stages_gap({ stage, opens: actName(opens), closes: actName(closes) })

/** a day and its hour stay on one line */
const unbroken = (words: string) => words.replaceAll(' ', '\u00a0')

/** the times of a stage, as they are read on the round's own clock */
export const useStageTimes = () => {
  const { day, moment, until, dayUntil } = useWhen()
  const locale = useLocale()
  const zone = useClockZone()
  return {
    day,
    /** the day without its year, where the days beside it leave no doubt of that */
    dayAlone: (at: number) => formatDateTime(new Date(at), locale, 'short-month-day', zone),
    moment,
    until,
    dayUntil,
    /** from when to when; the last one runs as long as the round does */
    span: ({ at, until: end }: Pick<Stage, 'at' | 'until'>): string =>
      at === null
        ? m.stages_undated()
        : end === null
          ? m.stages_from({ at: moment(at) })
          : m.stages_fromTo({ from: unbroken(moment(at)), to: unbroken(until(end)) }),
    /** how long it is; null where nobody says when it ends */
    long: ({ at, until: end }: Pick<Stage, 'at' | 'until'>): string | null =>
      at === null || end === null ? null : spanWord(end - at),
  }
}
