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
 * What it is called by itself, with as much of what it stands under as it
 * takes to say which it is; a paragraph nobody numbered after what it is
 * one of.
 */
export const clauseName = (clause: Called): string =>
  [clause.path || clause.label, unnumbered(clause)].filter((one) => one !== '').join(' ')

/** several clauses as one names them together: 第五条（二）、（三）、第八条 */
export const clausesNamed = (clauses: readonly Called[]): string => {
  let over = ''
  return clauses
    .map((clause) => {
      const { path, label } = clause
      const from = label !== '' && path.endsWith(label) ? path.slice(0, -label.length) : ''
      const beside = from !== '' && from === over
      over = from
      return beside ? label : clauseName(clause)
    })
    .join(m.words_and())
}

export const sectionName = ({ label, topic }: Pick<Clause, 'label' | 'topic'>): string =>
  [label, topic].filter((one) => one !== '').join('\u3000')
