// Something that keeps a draft from being saved, and where the form says it.

export type EditorEntity =
  | { kind: 'parameter'; parameter: string }
  | { kind: 'recognition'; handle: string }
  | { kind: 'field'; key: string }
  | { kind: 'stage'; key: string }
  /** something another plugin keeps of the question, in the words of whoever keeps it */
  | { kind: 'part'; part: string; at: string }

/**
 * One thing standing between the question and a save, said where it is:
 * the block, the row, and the reason. The same list drives what each page is
 * said to owe, the words on the row, and where a press of save leads.
 */
export interface EditorProblem {
  /** which block of the question this is in, which says which page it is on too */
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
  | 'group'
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
