import type { Clause } from '../api.ts'
import * as m from '#messages'

type Called = Pick<Clause, 'label' | 'path' | 'seat' | 'origin'>

const unnumbered = ({ seat, origin }: Called): string =>
  seat === null
    ? ''
    : origin === 'file'
      ? m.clause_passage({ number: seat })
      : m.clause_point({ number: seat })

/**
 * What a clause is called where it stands among the others: by its number,
 * and where it has none by which passage of the file it is, or which point
 * somebody took in.
 */
export const shortName = (clause: Called): string => clause.label || unnumbered(clause)

/**
 * What it is called by itself, with as much of what it stands under as it
 * takes to say which it is; a paragraph nobody numbered after what it is
 * one of.
 */
export const clauseName = (clause: Called): string =>
  [clause.path || clause.label, unnumbered(clause)].filter((one) => one !== '').join(' ')

export const namesOf = (clauses: readonly Clause[]): ReadonlyMap<string, string> =>
  new Map(clauses.map((clause) => [clause.id, shortName(clause)]))

/** the passage each line begins, by its number */
export const passagesAt = (clauses: readonly Clause[]): ReadonlyMap<string, number> => {
  const found = new Map<string, number>()
  for (const { kind, seat, origin, lines } of clauses) {
    if (kind === 'section' || seat === null || origin !== 'file') continue
    if (lines[0] !== undefined) found.set(lines[0], seat)
  }
  return found
}

export interface Chapter {
  /**
   * The outermost section it is, or a clause that is headed as the sections
   * beside it are; null for what stands before the first of them.
   */
  readonly section: Clause | null
  readonly clauses: readonly Clause[]
}

/** a clause that says what it is about in the file itself, under a number */
const headed = ({ kind, label, topic, topicDrafted }: Clause) =>
  kind === 'clause' && label !== '' && topic !== '' && !topicDrafted

/** the clauses under the outermost sections they stand in, inner sections among them */
export const chaptersOf = (clauses: readonly Clause[]): readonly Chapter[] => {
  const sections = clauses.filter(({ kind }) => kind === 'section')
  if (sections.length === 0) return clauses.length === 0 ? [] : [{ section: null, clauses }]
  const top = Math.min(...sections.map(({ depth }) => depth))
  const chapters: { section: Clause | null; clauses: Clause[] }[] = []
  for (const clause of clauses) {
    if (clause.kind === 'section' && clause.depth === top) {
      chapters.push({ section: clause, clauses: [] })
      continue
    }
    if (clause.depth <= top && headed(clause)) {
      chapters.push({ section: clause, clauses: [clause] })
      continue
    }
    const last = chapters.at(-1)
    // what stands farther out than the section before it is not in it
    const outside = last?.section != null && clause.depth <= last.section.depth
    if (last === undefined || outside) chapters.push({ section: null, clauses: [clause] })
    else last.clauses.push(clause)
  }
  return chapters
}

export const sectionName = ({ label, topic }: Pick<Clause, 'label' | 'topic'>): string =>
  [label, topic].filter((one) => one !== '').join('\u3000')

/** whether a clause has the words somebody looks for */
export const saysSo = ({ label, topic, body }: Clause, find: string): boolean =>
  find === '' || `${label} ${topic} ${body}`.includes(find)
