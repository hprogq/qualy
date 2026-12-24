import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon } from 'lucide-react'
import type { MouseEvent } from 'react'
import { TableCell, TableRow } from '@qualy/ui/table'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { PageLink, usePageNavigate } from '@qualy/web-runtime'
import * as m from '#messages'
import { standingOf } from '../batch/standing.ts'
import { BatchTable, RowTime } from './BatchTable.tsx'
import type { RoundRow } from './model.ts'
import { listStyles } from './styles.ts'
import { stageOf, timeOf } from './row-words.ts'

// The rounds as they are listed, a card each on a phone and a table on a desk.

const styles = stylex.create({
  // The table's rows, as cards. Five columns do not become narrow, they
  // become a sideways scroll, and a list nobody can read without dragging
  // it sideways is not a list. Two lines: what it is called, and where it
  // stands.
  rows: {
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    borderRadius: tokens.radiusLg,
    backgroundColor: tokens.surface,
    boxShadow: tokens.elevation1,
  },
  rowCard: {
    display: 'flex',
    minHeight: 64,
    alignItems: 'center',
    gap: 12,
    paddingBlock: 12,
    // the name starts where the card above it starts its own title: two
    // white surfaces one under the other, and a reader's eye runs down
    // their left edge whether or not anybody meant it to
    paddingLeft: 20,
    paddingRight: 16,
    color: tokens.foreground,
    textDecoration: 'none',
    borderBottomWidth: { default: 1, ':last-child': 0 },
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  rowWords: { display: 'flex', minWidth: 0, flexGrow: 1, flexDirection: 'column', gap: 4 },
  rowName: {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 15,
    fontWeight: 500,
  },
  // Three things on one line, and only one of them can run long: the stage
  // is whatever somebody called it. So the standing and the time hold their
  // width and the name gives way - a line that wraps instead turns a row of
  // the same height as every other into a row of its own.
  rowMeta: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 10,
    fontSize: 12,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  rowStage: {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  rowWhen: { flexShrink: 0, whiteSpace: 'nowrap' },
  rowGlyph: { flexShrink: 0, color: tokens.surfaceMutedForeground },
  row: { cursor: 'pointer' },
  standing: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    fontSize: 12,
    color: tokens.mutedForeground,
    whiteSpace: 'nowrap',
  },
  standingActive: {
    color: tokens.successForeground,
  },
  standingPending: {
    color: tokens.warningForeground,
  },
  dot: {
    display: 'inline-block',
    width: 6,
    height: 6,
    flexShrink: 0,
    borderRadius: '9999px',
    backgroundColor: `color-mix(in oklab, ${tokens.mutedForeground} 45%, transparent)`,
  },
  dotActive: {
    backgroundColor: tokens.success,
  },
  dotPending: {
    backgroundColor: tokens.warning,
  },
  quiet: {
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  // the stage is what the row says about the batch, the time is when: a
  // row of one ink cell and three grey ones read as a row of nothing
  stage: {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    color: tokens.foreground,
  },
  // a column of a fixed width holds what it holds; what will not fit ends
  // in an ellipsis rather than running under the column beside it
  time: {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontVariantNumeric: 'tabular-nums',
  },
})

type Standing = ReturnType<typeof standingOf>

const STANDING_WORD: Readonly<Record<Standing, () => string>> = {
  draft: m.status_draft,
  pending: m.status_pending,
  active: m.status_active,
  archived: m.status_archived,
}

/** where a round stands, a dot and a word */
function StandingMark({ at }: { at: Standing }) {
  return (
    <span
      {...stylex.props(
        styles.standing,
        at === 'pending' && styles.standingPending,
        at === 'active' && styles.standingActive,
      )}
    >
      <span
        aria-hidden
        {...stylex.props(
          styles.dot,
          at === 'pending' && styles.dotPending,
          at === 'active' && styles.dotActive,
        )}
      />
      {STANDING_WORD[at]()}
    </span>
  )
}

/** the rounds on a phone, a card each */
export function RoundCards({ rows }: { rows: readonly RoundRow[] }) {
  return (
    <div {...stylex.props(styles.rows)}>
      {rows.map((row) => {
        const at = standingOf(row.status, row.currentPhaseId)
        return (
          <PageLink
            key={row.id}
            page="assessment/batch"
            params={{ batchId: row.id }}
            data-testid="batch-row"
            data-batch={row.id}
            data-standing={at}
            className={stylex.props(styles.rowCard).className}
          >
            <span {...stylex.props(styles.rowWords)}>
              <span {...stylex.props(styles.rowName)}>{row.name}</span>
              <span {...stylex.props(styles.rowMeta)}>
                <StandingMark at={at} />
                <span {...stylex.props(styles.rowStage)}>{stageOf(row)}</span>
                {/* a round still being set up has no date to give, and its
                    stage has just said so */}
                {at !== 'draft' && (
                  <span {...stylex.props(styles.rowWhen)}>
                    <RowTime time={timeOf(row, at)} />
                  </span>
                )}
              </span>
            </span>
            <ChevronRightIcon size={16} aria-hidden {...stylex.props(styles.rowGlyph)} />
          </PageLink>
        )
      })}
    </div>
  )
}

/**
 * The rounds on a desk. The whole row opens the batch; the name is the link
 * that says so, and a press on it is already on its way.
 */
export function RoundTable({ rows }: { rows: readonly RoundRow[] }) {
  const navigate = usePageNavigate()
  const openRow = (event: MouseEvent<HTMLTableRowElement>, batchId: string) => {
    if ((event.target as HTMLElement).closest('a') !== null) return
    navigate('assessment/batch', { params: { batchId } })
  }
  return (
    <BatchTable>
      {rows.map((row) => {
        const at = standingOf(row.status, row.currentPhaseId)
        return (
          <TableRow
            key={row.id}
            data-testid="batch-row"
            data-batch={row.id}
            data-standing={at}
            xstyle={[listStyles.rowHeight, styles.row]}
            onClick={(event) => openRow(event, row.id)}
          >
            <TableCell xstyle={[listStyles.cell, listStyles.leading]}>
              <PageLink
                page="assessment/batch"
                params={{ batchId: row.id }}
                className={stylex.props(listStyles.name).className}
              >
                {row.name}
              </PageLink>
            </TableCell>
            <TableCell xstyle={listStyles.cell}>
              <StandingMark at={at} />
            </TableCell>
            <TableCell xstyle={[listStyles.cell, styles.stage]}>{stageOf(row)}</TableCell>
            <TableCell xstyle={[listStyles.cell, styles.quiet, styles.time]}>
              <RowTime time={timeOf(row, at)} />
            </TableCell>
            <TableCell xstyle={[listStyles.cell, listStyles.trailing]}>
              <span aria-hidden {...stylex.props(listStyles.openGlyph)}>
                <ChevronRightIcon size={14} />
              </span>
            </TableCell>
          </TableRow>
        )
      })}
    </BatchTable>
  )
}
