import { useCallback, useMemo, useState } from 'react'
import type { Statement } from './statement.ts'

const NONE: ReadonlySet<string> = new Set()

/** what of a statement is folded away, which nothing is until somebody does, and the one key for all of it */
export interface StatementFolds {
  readonly shut: ReadonlySet<string>
  readonly turn: (id: string) => void
  /** null where nothing folds; otherwise whether pressing it opens what is shut */
  readonly all: { readonly opens: boolean; readonly turn: () => void } | null
}

export function useStatementFolds({ sections, folds }: Statement): StatementFolds {
  const [shut, setShut] = useState<ReadonlySet<string>>(NONE)
  const turn = useCallback(
    (id: string) =>
      setShut((was) => {
        const next = new Set(was)
        if (!next.delete(id)) next.add(id)
        return next
      }),
    [],
  )
  return useMemo(() => {
    // the groups where those are what is folded, and otherwise the questions
    const keys = sections.flatMap((section) =>
      section.rows.flatMap((row) =>
        folds
          ? row.kind === 'group' && row.depth === 0
            ? [row.id]
            : []
          : row.kind === 'item' && row.claims.length > 0
            ? [row.id]
            : [],
      ),
    )
    const opens = keys.some((key) => shut.has(key))
    return {
      shut,
      turn,
      all: keys.length === 0 ? null : { opens, turn: () => setShut(opens ? NONE : new Set(keys)) },
    }
  }, [sections, folds, shut, turn])
}
