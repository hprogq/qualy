import * as stylex from '@stylexjs/stylex'
import { EllipsisIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@qualy/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@qualy/ui/dropdown-menu'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import { INDENT, INDENT_NARROW } from './depth.ts'
import { tableStyles } from './styles.ts'
import { tableShape } from './shape.stylex.ts'

// What the rows of the table are drawn with.

const styles = stylex.create({
  depthWide: { display: { default: 'block', [tableShape.stacked]: 'none' }, flexShrink: 0 },
  depthNarrow: { display: { default: 'none', [tableShape.stacked]: 'block' }, flexShrink: 0 },
  // Every fact brings the hairline before it, and the strip it would stand
  // in at the start of a line is cut off: whichever fact a line begins with.
  factRun: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 8,
    rowGap: 2,
    marginInlineStart: -9,
    clipPath: 'inset(0 0 0 9px)',
  },
  factItem: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 8,
    '::before': {
      width: 1,
      height: 10,
      flexShrink: 0,
      backgroundColor: `color-mix(in oklab, ${tokens.foreground} 12%, transparent)`,
      content: '""',
    },
  },
})

/** what a row spreads onto its own element so a drag lands where it was drawn */
export interface RowHandlers {
  draggable: boolean
  onDragStart: (event: React.DragEvent) => void
  onDragEnd: () => void
  onDragOver: (event: React.DragEvent) => void
  onDragLeave: () => void
  onDrop: (event: React.DragEvent) => void
  onClick: (event: React.MouseEvent) => void
}

/** the room a level takes: one step in per level, before the fold control's seat */
export function DepthSpacer({ depth }: { depth: number }) {
  if (depth === 0) return null
  return (
    <>
      <span aria-hidden {...stylex.props(styles.depthWide)} style={{ width: depth * INDENT }} />
      <span
        aria-hidden
        {...stylex.props(styles.depthNarrow)}
        style={{ width: depth * INDENT_NARROW }}
      />
    </>
  )
}

/** a few quiet facts with a hairline between them */
export function FactRun({ facts }: { facts: readonly string[] }) {
  return (
    <span {...stylex.props(styles.factRun)} data-testid="structure-facts">
      {facts.map((fact, index) => (
        <span key={`${index}:${fact}`} {...stylex.props(styles.factItem)}>
          {fact}
        </span>
      ))}
    </span>
  )
}

export function RowMenu({ name, children }: { name: string; children: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={m.items_structureRowMenuOf({ name })}
          className={stylex.props(tableStyles.quietButton).className}
        >
          <EllipsisIcon aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      {/* A portal's events travel up the React tree, not the DOM one, so a
          press in here reaches the row this menu was opened from - which
          opened the question every time somebody published one from the
          list. */}
      <DropdownMenuContent
        align="end"
        className={stylex.props(tableStyles.menuColumn).className}
        onClick={(event) => event.stopPropagation()}
      >
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
