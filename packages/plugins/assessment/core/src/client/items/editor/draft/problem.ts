import type { Mode } from './shape.ts'

// Something that keeps a draft from being saved, and where the form says it.

/** the parts of the form, in the order they are read */
export type EditorArea = 'basics' | 'scoring' | 'basis' | 'form' | 'review' | 'escalation'

export type EditorEntity =
  | { kind: 'parameter'; parameter: string }
  | { kind: 'recognition'; handle: string }
  | { kind: 'field'; key: string }
  | { kind: 'stage'; key: string }

/**
 * One thing standing between the question and a save, said where it is:
 * the block, the row, and the reason. The same list drives the marks beside
 * the form, the words on the row, the list in the bar and where a press of
 * save lands.
 */
export interface EditorProblem {
  /** which block of the form this is in, which says which part of it too */
  readonly block: EditorBlock
  readonly code: string
  readonly entity?: EditorEntity
  /** a name for the row, when the problem is about one */
  readonly subject?: string
  /**
   * Whether something is still to be chosen, or something chosen is wrong.
   * The first is amber and waits; the second is red and is said in the
   * place the wrong thing was typed.
   */
  readonly tone: 'pending' | 'error'
  /** the numbers the sentence needs: the range, the scale, the count */
  readonly values?: Readonly<Record<string, string | number>>
  /** the server's own reason word, when the server is who said so */
  readonly reason?: string
}

export type EditorBlock =
  | 'basics'
  | 'mode'
  | 'channels'
  | 'method'
  | 'table'
  | 'parameters'
  | 'recognitions'
  | 'form'
  | 'summary'
  | 'counts'
  | 'basis'
  | 'review'
  | 'escalation'

const AREA_OF: Record<EditorBlock, EditorArea> = {
  basics: 'basics',
  mode: 'basics',
  channels: 'basics',
  method: 'scoring',
  table: 'scoring',
  parameters: 'scoring',
  recognitions: 'scoring',
  counts: 'scoring',
  basis: 'basis',
  form: 'form',
  summary: 'form',
  review: 'review',
  escalation: 'escalation',
}

/** which part of the form a problem is in */
export const areaOf = (problem: EditorProblem): EditorArea => AREA_OF[problem.block]

/**
 * Whether a problem holds a save back. A step some unit has nobody for is
 * worth seeing here and is not this form's to finish: people are appointed
 * to the round at any time, and a save has never waited for them (§32.83).
 */
export const holdsSave = (problem: EditorProblem): boolean => problem.code !== 'stage-uncovered'

/**
 * The parts a question's form has. One scored by itself asks nobody
 * anything, and one that counts as it is submitted has no steps to walk, so
 * neither draws an empty part saying so.
 */
export const areasOf = (mode: Mode): readonly EditorArea[] =>
  mode === 'automatic'
    ? ['basics', 'scoring', 'basis']
    : mode === 'direct'
      ? ['basics', 'scoring', 'basis', 'form']
      : ['basics', 'scoring', 'basis', 'form', 'review', 'escalation']

/** one list out of two, the local reading first: the same thing is said once */
export const mergedProblems = (
  local: readonly EditorProblem[],
  server: readonly EditorProblem[],
): readonly EditorProblem[] => {
  const keyOf = (one: EditorProblem) =>
    `${one.block}:${one.entity === undefined ? '' : JSON.stringify(one.entity)}`
  const taken = new Set(local.map(keyOf))
  return [...local, ...server.filter((one) => !taken.has(keyOf(one)))]
}
