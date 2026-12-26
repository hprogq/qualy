import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { pager_next, pager_previous } from '@qualy/web-i18n/messages'
import { Button } from '@qualy/ui/button'
import { FolioFoot, FootSpace } from '@qualy/ui/folio'
import { Pager } from '@qualy/ui/pager'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { PAGE_ROWS } from './place.ts'
import { type RestOfList, TAKEN_MOST } from './use-picks.ts'
import type { TableMoves } from './use-place.ts'
import * as m from '#messages'

// The bar at the foot of a list: where in it the page is, or, once somebody
// has taken a few of its rows, what may be done with those. The pages are
// still turned from it then, for whoever goes on taking rows on the next.

const styles = stylex.create({
  many: { fontWeight: 600, fontVariantNumeric: 'tabular-nums' },
  said: { marginInlineEnd: 4 },
  all: {
    marginInlineEnd: 8,
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 26%, transparent)`,
    textUnderlineOffset: 4,
  },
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

/** from a page of the list to all of it, which is what somebody narrowed it for */
function Rest({ rest: { total, reading, take } }: { rest: RestOfList }) {
  const over = total > TAKEN_MOST
  return (
    <Button
      variant="ghost"
      size="sm"
      data-testid="take-all"
      disabled={over || reading === 'yes'}
      title={over ? m.table_takeMost({ count: TAKEN_MOST }) : undefined}
      onClick={take}
      className={stylex.props(styles.all).className}
    >
      {reading === 'yes'
        ? m.table_taking()
        : reading === 'failed'
          ? m.table_takeAgain()
          : m.table_takeAll({ count: total })}
    </Button>
  )
}

export function ListFoot({
  page,
  size = PAGE_ROWS,
  total,
  moves,
  label,
  shown,
  picked,
  rest = null,
  onDrop,
  note,
  children,
}: {
  page: number
  /** how many rows a page holds */
  size?: number
  total: number
  moves: Pick<TableMoves, 'go'>
  /** what the pages are of */
  label: string
  /** which of the rows this page has, in the table's own word */
  shown: (range: { from: number; to: number; total: number }) => string
  /** what is said of the ones that are taken; null while none is */
  picked: string | null
  /** all the list finds, where a page of it is taken and there is more */
  rest?: RestOfList | null
  onDrop: () => void
  /** a word before the pages: as of when what is listed holds */
  note?: string | undefined
  /** what may be done with the ones that are taken */
  children?: ReactNode
}) {
  const pages = Math.max(1, Math.ceil(total / size))
  if (picked !== null)
    return (
      <FolioFoot acting label={picked}>
        <span role="status" {...stylex.props(styles.said, styles.many)}>
          {picked}
        </span>
        {rest !== null && <Rest rest={rest} />}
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
        pageSize={size}
        total={total}
        label={label}
        summary={shown({
          from: (page - 1) * size + 1,
          to: Math.min(total, page * size),
          total,
        })}
        note={note}
        onPage={(next) => moves.go({ page: next })}
      />
    </FolioFoot>
  )
}
