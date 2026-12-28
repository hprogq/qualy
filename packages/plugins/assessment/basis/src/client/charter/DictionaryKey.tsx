import { useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@qualy/ui/button'
import { toast } from '@qualy/ui/toast'
import { useApi, useApiMutation, useApiQuery, usePageNavigate } from '@qualy/web-runtime'
import { wholeTable } from '../../charters/clause-parts.ts'
import { basisApi, type Clause, type Content } from '../api.ts'
import { dictionaryWords } from '../words/dictionary-words.ts'
import { refusalWords } from '../words/refusal-words.ts'
import { clauseName } from './clause-names.ts'
import * as m from '#messages'

/** as long as the name of a dictionary may be */
const NAME_MOST = 255

/** makes a dictionary of the table that stands in a clause, and opens it; nothing where none does */
export function DictionaryKey({
  charterId,
  content: { edition, clauses },
  clause,
}: {
  readonly charterId: string
  readonly content: Content
  readonly clause: Clause
}) {
  const { assessmentBasis } = useApi(basisApi)
  const query = useApiQuery(basisApi).assessmentBasis
  const queryClient = useQueryClient()
  const navigate = usePageNavigate()
  const table = useMemo(() => wholeTable(clauses, clause.id), [clauses, clause.id])
  const make = useApiMutation({
    mutationFn: (name: string) =>
      assessmentBasis.createDictionaryFromClause({
        params: { charterId, clauseId: clause.id },
        payload: { name },
      }),
    onSuccess: ({ dictionaryId }) => {
      toast.success(m.dictionary_madeOfTable())
      navigate('assessment-basis/dictionary', { params: { dictionaryId } })
    },
    onError: (error) =>
      void toast.error(
        error._tag === 'ASSESSMENT_DICTIONARY_REFUSED'
          ? dictionaryWords(error)
          : refusalWords(error),
      ),
    onSettled: () => queryClient.invalidateQueries({ queryKey: query.key() }),
  })
  if (table === null) return null
  const named = (): string => {
    const [first, ...rest] = table.parts
    // one that was cut into several is called by what stands over all of them
    const over = clauses
      .slice(0, clauses.indexOf(first!))
      .findLast(({ kind }) => kind === 'section')
    const own =
      rest.length === 0 ? clause.topic || clauseName(clause) : over?.topic || over?.label || ''
    return own === '' ? edition.title : m.dictionary_ofCharter({ name: own, title: edition.title })
  }
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={make.isPending}
      onClick={() => make.mutate([...named()].slice(0, NAME_MOST).join(''))}
      data-testid="clause-dictionary"
    >
      {m.dictionary_ofTable()}
    </Button>
  )
}
