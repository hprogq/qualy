import { useMemo } from 'react'
import { cursorPages, useApi, useApiQuery, useRunApi } from '@qualy/web-runtime'
import { useInfiniteQuery, useQuery } from '@qualy/web-runtime/query'
import type { FormulaHistoryEntry, FormulaVersionView } from '../../api.ts'
import { formulaApi } from '../api.ts'
import type { StatePlace } from '../workbench/place.ts'
import type { Frozen } from './use-scores.ts'

// What became of a formula, and any two of its states to be held against each
// other.

/** one line of the course: a publication, or a save, the newest first */
export type CourseEntry =
  | { readonly kind: 'release'; readonly version: FormulaVersionView }
  | { readonly kind: 'revision'; readonly revision: FormulaHistoryEntry }

/** what was published from a save stands over it: it came after */
export const courseOf = (entries: readonly FormulaHistoryEntry[]): readonly CourseEntry[] =>
  entries.flatMap((revision) => [
    ...revision.versions
      .toSorted((one, other) => other.versionNo - one.versionNo)
      .map((version): CourseEntry => ({ kind: 'release', version })),
    { kind: 'revision', revision },
  ])

export const useHistory = (functionId: string) => {
  const api = useApi(formulaApi)
  const query = useApiQuery(formulaApi)
  const run = useRunApi()
  const params = { functionId }
  const read = useInfiniteQuery({
    // the pages of a list are kept apart from a single page of it
    queryKey: [...query.assessmentFormula.listFormulaHistory.key({ params, query: {} }), 'pages'],
    ...cursorPages,
    queryFn: ({ pageParam }) =>
      run(
        api.assessmentFormula.listFormulaHistory({
          params,
          query: pageParam === undefined ? {} : { cursor: pageParam },
        }),
      ),
  })
  const pages = read.data?.pages
  const entries = useMemo(() => (pages ?? []).flatMap(({ items }) => items), [pages])
  return { read, entries, course: useMemo(() => courseOf(entries), [entries]) }
}

/** a state whole: null while there is none to read, undefined until it was read */
export const useStateContent = (
  functionId: string,
  state: StatePlace | null,
  draft: Frozen,
): {
  readonly content: Frozen | null | undefined
  readonly error: unknown
  readonly retry: () => void
} => {
  const query = useApiQuery(formulaApi)
  const release = useQuery({
    ...query.assessmentFormula.getFormulaVersion.queryOptions({
      params: { functionId, versionNo: String(state?.kind === 'release' ? state.versionNo : 1) },
    }),
    enabled: state?.kind === 'release',
  })
  const revision = useQuery({
    ...query.assessmentFormula.getFormulaDraftRevision.queryOptions({
      params: { functionId, revisionNo: String(state?.kind === 'revision' ? state.revisionNo : 1) },
    }),
    enabled: state?.kind === 'revision',
  })
  if (state === null) return { content: null, error: null, retry: () => {} }
  if (state.kind === 'draft') return { content: draft, error: null, retry: () => {} }
  const read = state.kind === 'release' ? release : revision
  return {
    content: state.kind === 'release' ? release.data?.version : revision.data?.revision,
    error: read.data === undefined ? read.error : null,
    retry: () => void read.refetch(),
  }
}
