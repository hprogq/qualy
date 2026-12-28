import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ChangeRow } from '../charter/ChangeRow.tsx'
import { clauseName } from '../charter/clause-names.ts'
import type { Given } from './given.ts'
import { type BoundClause, useBinding } from './use-bound.ts'
import * as m from '#messages'

const styles = stylex.create({
  list: {
    marginInline: -24,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  way: { alignSelf: 'start' },
})

type Way = 'follow' | 'keep'

/** a later edition of a charter, clause by clause: go by its words, or keep to the ones there are */
export function UpdateClauses({
  batchId,
  item,
  title,
  number,
  clauses,
  onClose,
}: Pick<Given, 'batchId' | 'item'> & {
  readonly title: string
  /** the later edition */
  readonly number: number
  readonly clauses: readonly BoundClause[]
  readonly onClose: () => void
}) {
  const { follow } = useBinding(batchId, item.id)
  const [ways, setWays] = useState<Readonly<Record<string, Way>>>({})
  // one that is not in the later edition is kept unless somebody says otherwise
  const wayOf = ({ id, later }: BoundClause): Way =>
    ways[id] ?? (later?.now == null ? 'keep' : 'follow')
  const taken = (way: Way) => clauses.filter((clause) => wayOf(clause) === way).map(({ id }) => id)
  const before = Math.min(...clauses.map((clause) => clause.number))
  return (
    <FormDialog
      open
      size="large"
      restfulFocus
      title={m.update_title()}
      description={m.update_says({ title, from: before, to: number })}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {m.common_cancel()}
          </Button>
          <Button
            disabled={follow.isPending}
            data-testid="update-clauses"
            onClick={() =>
              follow.mutate(
                { follow: taken('follow'), keep: taken('keep') },
                { onSuccess: onClose },
              )
            }
          >
            {m.update_go({ count: taken('follow').length })}
          </Button>
        </>
      }
    >
      <div {...stylex.props(styles.list)}>
        {clauses.map((clause) => (
          <ChangeRow
            key={clause.id}
            was={clause}
            now={clause.later?.now ?? null}
            end={
              <span {...stylex.props(styles.way)}>
                <ToggleGroup
                  aria-label={clauseName(clause)}
                  size="line"
                  shape="field"
                  value={wayOf(clause)}
                  onValueChange={(way) =>
                    way !== '' && setWays((held) => ({ ...held, [clause.id]: way as Way }))
                  }
                >
                  <ToggleGroupItem value="follow">
                    {clause.later?.now == null ? m.update_leave() : m.update_follow()}
                  </ToggleGroupItem>
                  <ToggleGroupItem value="keep">{m.update_keep()}</ToggleGroupItem>
                </ToggleGroup>
              </span>
            }
          />
        ))}
      </div>
    </FormDialog>
  )
}
