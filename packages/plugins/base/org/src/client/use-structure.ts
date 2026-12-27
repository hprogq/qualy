import { useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useLocale } from '@qualy/web-i18n'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { orgApi } from './api.ts'
import { WHOLE } from './reads.ts'
import { shapeOf } from './shape.ts'

/** the organization as it is now, and what reading it came to */
export const useStructure = () => {
  const locale = useLocale()
  const query = useApiQuery(orgApi)
  const queryClient = useQueryClient()
  const failures = useLoadFailure()
  const tree = useQuery(query.org.getTree.queryOptions(WHOLE))
  const types = useQuery(query.org.listTypes.queryOptions())
  const rules = useQuery(query.org.listRules.queryOptions())
  // Allowed to fail: reading people is a grant of its own, and whoever keeps
  // the structure without it still gets the structure.
  const headcounts = useQuery({ ...query.identity.getHeadcounts.queryOptions(), retry: false })
  const shape = useMemo(
    () =>
      tree.data === undefined ||
      types.data === undefined ||
      rules.data === undefined ||
      // refused is an answer as well: what is drawn by them is drawn once
      headcounts.isPending
        ? undefined
        : shapeOf({
            locale,
            nodes: tree.data.nodes,
            rootIds: tree.data.roots,
            types: types.data.types,
            rules: rules.data.rules,
            headcounts: headcounts.data?.units ?? null,
          }),
    [locale, tree.data, types.data, rules.data, headcounts.data, headcounts.isPending],
  )
  const error = [tree, types, rules].find((read) => read.isError && read.data === undefined)?.error
  return {
    /** undefined until all of it has been read once */
    shape,
    failure: error === undefined ? null : failures.of(error),
    reading: tree.isFetching || types.isFetching || rules.isFetching,
    /** everything the organization's pages read, and what was written down of it */
    refresh: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: query.org.key() }),
        queryClient.invalidateQueries({ queryKey: query.identity.getHeadcounts.key() }),
        queryClient.invalidateQueries({ queryKey: ['audit'] }),
      ]),
  }
}
