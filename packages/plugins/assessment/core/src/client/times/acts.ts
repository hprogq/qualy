import type { PhaseGatedCode } from '../../permission-codes.ts'
import type { FlowStage } from '../batch/flow.ts'

// What somebody may do in a round, and when: every act by itself, over all the
// stages that open it.
//
// A stage opens each act on its own, for all the items and people or for some,
// so the time an act has is not a stage's: it may run on through several, stop
// and be opened again. Read off the timetable as it is told to the reader, who
// is told only of the acts that are theirs.

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
/** what is left is said by the second from here on */
export const LAST = 10 * MINUTE

/** one stretch in which an act is open, over as many stages as open it one after another */
export interface ActWindow {
  /** the stages it begins and ends with */
  readonly first: number
  readonly last: number
  /** null where nobody has said when */
  readonly from: number | null
  readonly until: number | null
  /** the only items it is open for, by name; null for every item */
  readonly only: readonly string[] | null
}

const same = (a: readonly string[] | null, b: readonly string[] | null) =>
  a === b || (a !== null && b !== null && a.join('\n') === b.join('\n'))

/** whether a stage opens an act to whoever is reading */
const opens = (stage: FlowStage, code: PhaseGatedCode) =>
  stage.operations?.includes(code) === true && !(stage.somePeople && stage.forReader === false)

export const windowsOf = (
  code: PhaseGatedCode,
  stages: readonly FlowStage[],
): readonly ActWindow[] => {
  const all: ActWindow[] = []
  stages.forEach((stage, index) => {
    if (!opens(stage, code)) return
    const before = all.at(-1)
    if (before !== undefined && before.last === index - 1 && same(before.only, stage.onlyItems)) {
      all[all.length - 1] = { ...before, last: index, until: stage.until }
      return
    }
    all.push({
      first: index,
      last: index,
      from: stage.at,
      until: stage.until,
      only: stage.onlyItems,
    })
  })
  return all
}

export type ActKind =
  /** open, with more than a day, less than one, or its last minutes left */
  | 'open'
  | 'soon'
  | 'last'
  /** open, and nobody has said until when */
  | 'endless'
  /** open once and not now, whether or not it is again */
  | 'shut'
  /** not open yet */
  | 'ahead'

export interface ActStanding {
  readonly kind: ActKind
  /** the stretch that is now, the next one and the last one behind */
  readonly here: ActWindow | undefined
  readonly next: ActWindow | undefined
  readonly past: ActWindow | undefined
  /** how long it stays open; null unless it is and somebody has said */
  readonly left: number | null
}

/** where the round is among its stages: between two of them while none is in force */
export const placeOf = (stages: readonly FlowStage[]): number => {
  const current = stages.findIndex((stage) => stage.status === 'current')
  return current === -1 ? stages.filter((stage) => stage.status === 'ended').length - 0.5 : current
}

/** how loudly to say what is left of something */
export const kindOfLeft = (left: number): 'open' | 'soon' | 'last' =>
  left < LAST ? 'last' : left < DAY ? 'soon' : 'open'

export const standingOf = (
  code: PhaseGatedCode,
  stages: readonly FlowStage[],
  now: number,
): ActStanding => {
  const windows = windowsOf(code, stages)
  const at = placeOf(stages)
  const here = windows.find((one) => one.first <= at && one.last >= at)
  const next = windows.find((one) => one.first > at)
  const past = windows.findLast((one) => one.last < at)
  if (here !== undefined) {
    if (here.until === null) return { kind: 'endless', here, next, past, left: null }
    const left = Math.max(0, here.until - now)
    return { kind: kindOfLeft(left), here, next, past, left }
  }
  return { kind: past === undefined ? 'ahead' : 'shut', here, next, past, left: null }
}

/**
 * The acts of a reader in the order they are asked for, those open at the very
 * same times as one: whoever may write a claim may mostly hand it in.
 */
export const actsOf = (
  codes: readonly PhaseGatedCode[],
  stages: readonly FlowStage[],
  joined: boolean,
): readonly (readonly PhaseGatedCode[])[] => {
  const by = new Map<string, PhaseGatedCode[]>()
  for (const code of codes) {
    const windows = windowsOf(code, stages)
    if (windows.length === 0) continue
    const key = joined
      ? JSON.stringify(windows.map(({ first, last, only }) => [first, last, only]))
      : code
    by.set(key, [...(by.get(key) ?? []), code])
  }
  return [...by.values()]
}
