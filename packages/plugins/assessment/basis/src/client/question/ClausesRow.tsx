import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { XIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { ToldNote } from '@qualy/ui/folio'
import { Words } from '@qualy/ui/outline'
import { LoadFailure, useLoadFailure } from '@qualy/web-runtime'
import { clauseName } from '../charter/clause-names.ts'
import { AiKey } from '../kit/Sparkle.tsx'
import type { Given } from './given.ts'
import { PickClauses } from './PickClauses.tsx'
import { rowStyles } from './row-styles.ts'
import { UpdateClauses } from './UpdateClauses.tsx'
import { type BoundClause, useBinding, useBoundClauses } from './use-bound.ts'
import * as m from '#messages'

/** what a later edition of the charters says otherwise, a charter to each */
const laterIn = (clauses: readonly BoundClause[]) => {
  const charters = new Map<string, { title: string; number: number; clauses: BoundClause[] }>()
  for (const clause of clauses) {
    if (clause.later === null) continue
    const known = charters.get(clause.charterId)
    if (known) known.clauses.push(clause)
    else {
      charters.set(clause.charterId, {
        title: clause.charter,
        number: clause.later.number,
        clauses: [clause],
      })
    }
  }
  return [...charters.entries()].map(([id, charter]) => ({ id, ...charter }))
}

/** the clauses a question is judged by, which those who file may read as well */
export function ClausesRow({ batchId, item, editable, assisted }: Given) {
  const { list, isError, error, refetch, isFetching } = useBoundClauses(batchId, item.id)
  const failure = useLoadFailure()
  const { bind } = useBinding(batchId, item.id)
  /** null while nothing is being chosen; `related` begins with what a model finds */
  const [picking, setPicking] = useState<'charters' | 'related' | null>(null)
  const [updating, setUpdating] = useState<string | null>(null)
  if (list === undefined) {
    return isError ? (
      <LoadFailure
        size="section"
        failure={failure.of(error)}
        onRetry={() => void refetch()}
        retrying={isFetching}
      />
    ) : (
      <Words w={180} />
    )
  }
  const { clauses, token } = list
  const later = laterIn(clauses)
  const open = later.find(({ id }) => id === updating)
  return (
    <>
      {editable &&
        later.map(({ id, title, number, clauses: changed }) => (
          <div key={id} {...stylex.props(rowStyles.note)}>
            <ToldNote
              due
              act={
                <Button variant="outline" size="sm" onClick={() => setUpdating(id)}>
                  {m.basis_seeChanges()}
                </Button>
              }
            >
              {m.basis_later({ title, number, count: changed.length })}
            </ToldNote>
          </div>
        ))}
      {clauses.length > 0 && (
        <ul {...stylex.props(rowStyles.list)}>
          {clauses.map((clause) => {
            const name = clauseName(clause)
            const charter = m.titled({ title: clause.charter })
            return (
              <li key={clause.id} data-testid="bound-clause" {...stylex.props(rowStyles.line)}>
                <span {...stylex.props(rowStyles.number)}>{name}</span>
                <span title={clause.body} {...stylex.props(rowStyles.cut)}>
                  {clause.topic || clause.body}
                </span>
                <span title={charter} {...stylex.props(rowStyles.from)}>
                  {clause.withdrawn
                    ? m.basis_fromWithdrawn({ title: clause.charter })
                    : clause.later === null
                      ? charter
                      : m.basis_fromEdition({ title: clause.charter, number: clause.number })}
                </span>
                {editable && (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    disabled={bind.isPending}
                    aria-label={m.basis_leave({ name })}
                    title={m.basis_leaveHint()}
                    onClick={() =>
                      bind.mutate({
                        token,
                        clauseIds: clauses.flatMap(({ id }) => (id === clause.id ? [] : [id])),
                      })
                    }
                  >
                    <XIcon aria-hidden />
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {!editable && clauses.length === 0 && (
        <p {...stylex.props(rowStyles.quiet)}>{m.basis_noClauses()}</p>
      )}
      {editable && (
        <div {...stylex.props(rowStyles.keys, clauses.length > 0 && rowStyles.after)}>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPicking('charters')}
            data-testid="pick-clauses-open"
          >
            {m.pick_title()}
          </Button>
          {assisted && <AiKey onClick={() => setPicking('related')}>{m.pick_related()}</AiKey>}
        </div>
      )}
      {picking !== null && (
        <PickClauses
          batchId={batchId}
          item={item}
          list={list}
          first={picking}
          onClose={() => setPicking(null)}
        />
      )}
      {open !== undefined && (
        <UpdateClauses
          batchId={batchId}
          item={item}
          title={open.title}
          number={open.number}
          clauses={open.clauses}
          onClose={() => setUpdating(null)}
        />
      )}
    </>
  )
}
