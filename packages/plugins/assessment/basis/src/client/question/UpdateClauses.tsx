import * as stylex from '@stylexjs/stylex'
import { ArrowRightIcon } from 'lucide-react'
import { FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ChangeRow } from '../charter/ChangeRow.tsx'
import { labelled } from '../kit/edition-name.ts'
import type { Given } from './given.ts'
import type { CitedCharter } from './cited.ts'
import { useBinding } from './use-bound.ts'
import { windowStyles } from './window-styles.ts'
import * as m from '#messages'

// A later edition of a charter a question goes by: every clause it goes by,
// with what became of it, and one decision for all of them. Clauses of one
// charter are not taken from two of its editions.

const styles = stylex.create({
  box: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 18,
    rowGap: 6,
    paddingBlock: 9,
    paddingInline: 16,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: 11,
    fontSize: 14,
    lineHeight: '22px',
    backgroundColor: tokens.surfaceInset,
  },
  name: { display: 'block', fontWeight: 600, overflowWrap: 'anywhere' },
  charter: { marginInlineStart: 'auto', fontSize: 13, color: tokens.surfaceMutedForeground },
  recheck: { marginInlineEnd: 'auto', fontSize: 13, color: tokens.surfaceMutedForeground },
})

/** the clauses of one charter as another word for them stands in a kind of its own */
const inWhole = <One,>(said: One) => ({
  ...said,
  kind: 'clause' as const,
  // what it is about is said over it, and not once more in its words
  topicDrafted: true,
})

export function UpdateClauses({
  batchId,
  item,
  assisted,
  charter: { id, title, edition, later, clauses },
  onClose,
}: Pick<Given, 'batchId' | 'item' | 'assisted'> & {
  readonly charter: CitedCharter & { readonly later: NonNullable<CitedCharter['later']> }
  readonly onClose: () => void
}) {
  const { follow } = useBinding(batchId, item.id)
  const go = (over: boolean) =>
    follow.mutate(
      { charterId: id, editionId: later.id, follow: over },
      { onSuccess: onClose, onError: onClose },
    )
  return (
    <FormDialog
      open
      size="wide"
      restfulFocus
      title={
        <>
          {m.update_title()}
          <span {...stylex.props(windowStyles.of)}>{item.title}</span>
        </>
      }
      onClose={onClose}
      footer={
        <>
          {assisted && <span {...stylex.props(styles.recheck)}>{m.update_recheck()}</span>}
          <Button variant="outline" disabled={follow.isPending} onClick={() => go(false)}>
            {m.update_keep()}
          </Button>
          <Button disabled={follow.isPending} data-testid="update-clauses" onClick={() => go(true)}>
            {m.update_go()}
          </Button>
        </>
      }
    >
      <div {...stylex.props(styles.box)}>
        <span>
          <span {...stylex.props(windowStyles.small)}>{m.update_from()}</span>
          <span {...stylex.props(styles.name)}>{labelled(edition)}</span>
        </span>
        <ArrowRightIcon size={16} aria-hidden />
        <span>
          <span {...stylex.props(windowStyles.small)}>{m.update_to()}</span>
          <span {...stylex.props(styles.name)}>{labelled(later)}</span>
        </span>
        <span {...stylex.props(styles.charter)}>{m.titled({ title })}</span>
      </div>
      <div {...stylex.props(windowStyles.lines)}>
        {clauses.map(
          (clause) =>
            clause.later !== null && (
              <ChangeRow
                key={clause.id}
                weighs
                how={clause.later.how}
                was={inWhole(clause)}
                now={clause.later.now === null ? null : inWhole(clause.later.now)}
              />
            ),
        )}
      </div>
    </FormDialog>
  )
}
