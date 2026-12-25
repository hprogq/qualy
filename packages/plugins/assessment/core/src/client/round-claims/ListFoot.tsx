import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { pager_next, pager_previous } from '@qualy/web-i18n/messages'
import { Button } from '@qualy/ui/button'
import { FolioFoot, FootSpace } from '@qualy/ui/folio'
import { Pager } from '@qualy/ui/pager'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { TableMoves } from '../table/use-place.ts'
import { CLAIM_ROWS } from './reads.ts'
import * as m from '#messages'

// The bar at the foot of a list: where in it the page is, or, once somebody
// has taken a few of its rows, what may be done with those. The pages are
// still turned from it then, for whoever goes on taking rows on the next.

const styles = stylex.create({
  many: { fontWeight: 600, fontVariantNumeric: 'tabular-nums' },
  said: { marginInlineEnd: 8 },
  count: { marginInlineStart: 6, fontWeight: 400, color: tokens.mutedForeground },
  turn: { display: 'inline-flex', alignItems: 'center', gap: 2, marginInlineEnd: 8 },
  at: { fontSize: 13, fontVariantNumeric: 'tabular-nums' },
  glyph: { width: 16, height: 16 },
})

/** an act on what was taken, with how many of it that act can be done to */
export function PickedKey({
  name,
  many,
  onPress,
}: {
  name: string
  many?: number
  onPress: () => void
}) {
  return (
    <Button variant="outline" size="sm" disabled={many === 0} onClick={onPress}>
      {name}
      {many !== undefined && (
        <span {...stylex.props(styles.count)}>{m.queue_many({ count: many })}</span>
      )}
    </Button>
  )
}

export function ListFoot({
  page,
  total,
  moves,
  label,
  picked,
  onDrop,
  children,
}: {
  page: number
  total: number
  moves: TableMoves
  /** what the pages are of */
  label: string
  picked: number
  onDrop: () => void
  /** what may be done with the ones that are taken */
  children: ReactNode
}) {
  const pages = Math.max(1, Math.ceil(total / CLAIM_ROWS))
  if (picked > 0)
    return (
      <FolioFoot acting label={m.records_picked({ count: picked })}>
        <span role="status" {...stylex.props(styles.said, styles.many)}>
          {m.records_picked({ count: picked })}
        </span>
        {children}
        <FootSpace />
        {pages > 1 && (
          <span {...stylex.props(styles.turn)}>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={pager_previous()}
              disabled={page === 1}
              onClick={() => moves.go({ page: page - 1 })}
            >
              <ChevronLeftIcon aria-hidden {...stylex.props(styles.glyph)} />
            </Button>
            <span {...stylex.props(styles.at)}>{m.claims_place({ at: page, of: pages })}</span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={pager_next()}
              disabled={page === pages}
              onClick={() => moves.go({ page: page + 1 })}
            >
              <ChevronRightIcon aria-hidden {...stylex.props(styles.glyph)} />
            </Button>
          </span>
        )}
        <Button variant="ghost" size="sm" onClick={onDrop}>
          {m.records_dropPicked()}
        </Button>
      </FolioFoot>
    )
  if (total === 0) return null
  return (
    <FolioFoot label={label}>
      <Pager
        page={page}
        pageSize={CLAIM_ROWS}
        total={total}
        label={label}
        summary={m.queue_shown({
          from: (page - 1) * CLAIM_ROWS + 1,
          to: Math.min(total, page * CLAIM_ROWS),
          total,
        })}
        onPage={(next) => moves.go({ page: next })}
      />
    </FolioFoot>
  )
}
