import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { XIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { ToldNote } from '@qualy/ui/folio'
import { Words } from '@qualy/ui/outline'
import { LoadFailure, useLoadFailure } from '@qualy/web-runtime'
import { clauseName } from '../charter/clause-names.ts'
import { labelled } from '../kit/edition-name.ts'
import { AiKey } from '../kit/Sparkle.tsx'
import { citedIn } from './cited.ts'
import type { Given } from './given.ts'
import { MoveClauses } from './MoveClauses.tsx'
import { PickClauses } from './PickClauses.tsx'
import { rowStyles } from './row-styles.ts'
import { UpdateClauses } from './UpdateClauses.tsx'
import { useBinding, useBoundClauses } from './use-bound.ts'
import * as m from '#messages'

/** the clauses a question is judged by, which those who file may read as well */
export function ClausesRow({ batchId, item, editable, assisted }: Given) {
  const { list, isError, error, refetch, isFetching } = useBoundClauses(batchId, item.id)
  const failure = useLoadFailure()
  const { bind } = useBinding(batchId, item.id)
  /** null while nothing is being chosen; `related` begins with what a model finds */
  const [picking, setPicking] = useState<'charters' | 'related' | null>(null)
  const [updating, setUpdating] = useState<string | null>(null)
  const [moving, setMoving] = useState<string | null>(null)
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
  const charters = citedIn(clauses)
  const open = charters.find(({ id }) => id === updating)
  return (
    <>
      {editable &&
        charters.map(
          ({ id, title, later, changed }) =>
            // an edition that says the same of all it goes by is nothing to decide about
            later !== null &&
            changed > 0 && (
              <div key={id} {...stylex.props(rowStyles.note)}>
                <ToldNote
                  due
                  act={
                    <Button variant="outline" size="sm" onClick={() => setUpdating(id)}>
                      {m.basis_seeChanges()}
                    </Button>
                  }
                >
                  {m.basis_later({ title, name: labelled(later), count: changed })}
                </ToldNote>
              </div>
            ),
        )}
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
                    : m.basis_fromEdition({
                        title: clause.charter,
                        name: labelled(clause.edition),
                      })}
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
          {charters.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              // one that is out of use is what somebody comes for
              onClick={() =>
                setMoving((charters.find(({ withdrawn }) => withdrawn) ?? charters[0]!).id)
              }
            >
              {m.move_title()}
            </Button>
          )}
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
      {open !== undefined && open.later !== null && (
        <UpdateClauses
          batchId={batchId}
          item={item}
          assisted={assisted}
          charter={{ ...open, later: open.later }}
          onClose={() => setUpdating(null)}
        />
      )}
      {moving !== null && (
        <MoveClauses
          batchId={batchId}
          item={item}
          charters={charters}
          list={list}
          first={moving}
          onClose={() => setMoving(null)}
        />
      )}
    </>
  )
}
