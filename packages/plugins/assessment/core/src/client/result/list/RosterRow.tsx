import * as stylex from '@stylexjs/stylex'
import { EllipsisIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { AtWidth } from '@qualy/ui/at-width'
import { Badge } from '@qualy/ui/badge'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { Cell, Status, TableRow } from '@qualy/ui/screen'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { UnitPath } from '@qualy/ui/unit-path'
import { VisuallyHidden } from '@qualy/ui/visually-hidden'
import * as m from '#messages'
import { RosterFilings } from '../../roster/RosterFilings.tsx'
import { waitsOnAnything } from '../../roster/filings.ts'
import { rosterStyles } from '../roster-presentation.ts'
import type { RosterRowDto, UnitSaid } from './model.ts'

const styles = stylex.create({
  nameWithMark: { display: 'inline-flex', minWidth: 0, alignItems: 'center', gap: 8 },
  name: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  mark: { display: 'inline-flex', flexShrink: 0 },
  unitLine: { display: 'flex', minWidth: 0, fontWeight: 400 },
  // a column's none, as light as the dash of a row with nothing waiting
  none: { color: `color-mix(in oklab, ${tokens.mutedForeground} 55%, transparent)` },
})

/** one person of the round: who they are, what they wait on, and what they have */
export function RosterRow({
  row,
  unit: { steps, path, unknown },
  score,
  onOpen,
  onStanding,
}: {
  row: RosterRowDto
  unit: UnitSaid
  score: ReactNode
  onOpen: () => void
  /** takes them off the round or puts them back; undefined for a reader who may not */
  onStanding: (() => void) | undefined
}) {
  const businessNo = useTerm(authTerms.businessNumber)
  const who = (
    <span data-testid="participant-who" {...stylex.props(rosterStyles.who)}>
      <span {...stylex.props(styles.nameWithMark)}>
        <span data-testid="participant-name" {...stylex.props(styles.name)}>
          {row.displayName}
        </span>
        {/* taking part is what a roster row is, so only
                          the exception is said, beside the name it is
                          about rather than in a column of its own */}
        {row.status === 'excluded' && (
          <span {...stylex.props(styles.mark)}>
            <Status tone="bad" data-testid="participant-excluded">
              {m.roster_excluded()}
            </Status>
          </span>
        )}
        <PlacementMark placement={row.placement} />
      </span>
      {/* said from the unit's own end: the class tells two
                        people apart, the college above it rarely does */}
      {steps.length > 0 && (
        <span
          data-testid="participant-unit"
          data-unknown={unknown}
          // the whole path as the row says it; the hint on
          // hover is the line's own
          data-path={path}
          {...stylex.props(styles.unitLine)}
        >
          <UnitPath steps={steps} title={path} />
        </span>
      )}
    </span>
  )
  return (
    <TableRow
      key={row.id}
      height="compact"
      nested
      onOpen={onOpen}
      data-testid="participant-row"
      data-participant={row.id}
      data-participant-status={row.status}
    >
      {/* across a table the number leads, because that is
                        what the list is scanned by; stacked, a row is a
                        person with their facts under them */}
      <AtWidth below={768}>
        <>
          <Cell lead>{who}</Cell>
          <Cell numeric unlabelled tone={row.businessNo === null ? 'quiet' : 'muted'}>
            {row.businessNo ?? m.roster_noBusinessNo({ businessNo })}
          </Cell>
        </>
      </AtWidth>
      <AtWidth from={768}>
        <>
          {/* under its column's head a missing number is a
                            dash, as a row with nothing waiting is: the words
                            for it are longer than the column in some
                            languages, and stay a hover and a reader away */}
          <Cell
            lead
            numeric
            tone={row.businessNo === null ? 'quiet' : 'plain'}
            title={row.businessNo === null ? m.roster_noBusinessNo({ businessNo }) : undefined}
          >
            {row.businessNo ?? (
              <span data-testid="participant-no-number">
                <span aria-hidden {...stylex.props(styles.none)}>
                  —
                </span>
                <VisuallyHidden>{m.roster_noBusinessNo({ businessNo })}</VisuallyHidden>
              </span>
            )}
          </Cell>
          <Cell tone="plain" unlabelled>
            {who}
          </Cell>
        </>
      </AtWidth>
      {/* in a column, nothing waiting is a dash; stacked
                        under a name it is nothing at all, since a fact
                        with no words would only leave its rule behind */}
      <Cell unlabelled>
        {waitsOnAnything(row.filings) ? (
          <RosterFilings filings={row.filings} />
        ) : (
          <AtWidth from={768}>
            <RosterFilings filings={row.filings} />
          </AtWidth>
        )}
      </Cell>
      {/* the total is what the list is scanned by, so
                        stacked it keeps the end of the row */}
      <Cell narrow="end" end unlabelled>
        <span {...stylex.props(rosterStyles.scoreSeat)}>{score}</span>
      </Cell>
      {/* the act on one person, where the person is */}
      <span {...stylex.props(rosterStyles.rowAct)}>
        {onStanding !== undefined && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="icon-xs"
                variant="ghost"
                data-testid="participant-actions"
                aria-label={m.roster_rowActions({ name: row.displayName })}
                onClick={(event) => event.stopPropagation()}
              >
                <EllipsisIcon aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={onOpen}>{m.participantResults_open()}</DropdownMenuItem>
              <DropdownMenuItem data-testid="participant-standing" onSelect={onStanding}>
                {(row.status === 'excluded' ? m.roster_restore : m.roster_exclude)()}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </span>
    </TableRow>
  )
}

/**
 * A light word beside a name whose person the organization has elsewhere.
 *
 * Only that it differs: where from and where to belong in the dialog, and a
 * roster that spelt out every move would be a roster of moves.
 */
function PlacementMark({ placement }: { placement: 'current' | 'changed' | 'unavailable' }) {
  if (placement === 'current') return null
  return (
    <Badge variant="outline" data-testid="placement-mark" data-placement={placement}>
      {(placement === 'changed' ? m.roster_placementChanged : m.roster_placementUnavailable)()}
    </Badge>
  )
}
