'use client'

import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon, XIcon } from 'lucide-react'
import { action_close } from '@qualy/web-i18n/messages'

import { layout } from '../../theme/layout.stylex.ts'
import { tokens } from '../../theme/tokens.stylex.ts'
import { Button } from '../button.tsx'
import { Sheet, SheetContent, SheetTitle } from '../sheet.tsx'

// A folio in the hand: the contents are the page, and a line of them opens
// its sheet from below.
//
// It comes up most of the way and leaves a strip of the page behind it in
// sight, so the way back is where a thumb looks for it: the strip itself, the
// key in the corner, or pulling the sheet down by its head.

const styles = stylex.create({
  panel: {
    height: '91dvh',
    overflow: 'hidden',
    backgroundColor: tokens.surface,
  },
  // as tall as what it holds, for a question of a line or two
  short: { height: 'auto', maxHeight: '91dvh' },
  // what it holds stands on cards of its own, over the page's own ground
  ground: { backgroundColor: tokens.background },
  flush: { paddingBlockStart: 0, paddingBlockEnd: 0, paddingInline: 0 },
  grab: { flexShrink: 0, touchAction: 'none' },
  bar: { display: 'grid', height: 18, placeItems: 'center' },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 20%, transparent)`,
  },
  head: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    minHeight: 52,
    paddingInlineStart: layout.pageGutter,
    paddingInlineEnd: 6,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  // what looks through the lines belongs to the head, and the rule goes under both
  headOver: { borderBlockEndWidth: 0 },
  tools: {
    flexShrink: 0,
    paddingBlock: '2px 12px',
    paddingInline: layout.pageGutter,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  title: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 18,
    lineHeight: '28px',
    fontWeight: 600,
    letterSpacing: '-0.01em',
  },
  note: { flexShrink: 0, fontSize: 13, color: tokens.mutedForeground },
  close: { width: 44, height: 44, marginInlineStart: 'auto' },
  glyph: { width: 20, height: 20 },
  body: {
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 'auto',
    overflowX: 'hidden',
    overflowY: 'auto',
    overscrollBehaviorY: 'contain',
    paddingBlockStart: 16,
    paddingBlockEnd: 'max(24px, env(safe-area-inset-bottom))',
    paddingInline: layout.pageGutter,
    fontSize: 15,
    lineHeight: '22px',
  },
  // Lines of contents: their words stand where the title does, and the ground of the
  // chosen one goes past them by what a line keeps for itself (contents.tsx).
  lines: { paddingBlockStart: 8, paddingInline: `calc(${layout.pageGutter} - 10px)` },
  foot: {
    display: 'flex',
    flexShrink: 0,
    flexDirection: 'column',
    gap: 8,
    paddingBlockStart: 10,
    paddingBlockEnd: 'max(12px, env(safe-area-inset-bottom))',
    paddingInline: layout.pageGutter,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
    backgroundColor: tokens.surface,
  },
  footActing: { backgroundColor: tokens.surfaceInset },
  // ---- the lines that open one ----
  list: { display: 'flex', flexDirection: 'column', paddingInline: layout.pageGutter },
  line: {
    display: 'flex',
    width: '100%',
    minHeight: 55,
    alignItems: 'center',
    gap: 9,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 15,
    lineHeight: '22px',
    textAlign: 'start',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  lineName: { flexShrink: 0, fontWeight: 500 },
  lineFigure: {
    minWidth: 0,
    marginInlineStart: 'auto',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  chevron: { width: 16, height: 16, flexShrink: 0, color: tokens.mutedForeground },
})

export function FolioRise({
  open,
  title,
  note,
  tools,
  onClose,
  children,
  foot,
  footActing = false,
  short = false,
  cards = false,
  lines = false,
  flush = false,
}: {
  open: boolean
  title: ReactNode
  /** a few words after the name */
  note?: ReactNode
  /** a field that looks through what it holds: it stays while that scrolls */
  tools?: ReactNode
  onClose: () => void
  children: ReactNode
  /** what stays in reach under what scrolls */
  foot?: ReactNode
  /** the foot is about something changed and not saved yet */
  footActing?: boolean
  short?: boolean
  /** it is made up of cards */
  cards?: boolean
  /** it holds lines of contents to choose one from */
  lines?: boolean
  /** what it holds brings margins of its own, and scrolls in a place of its own */
  flush?: boolean
}) {
  const over = tools !== undefined && tools !== null && tools !== false
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        side="bottom"
        showCloseButton={false}
        restfulFocus
        data-slot="folio-rise"
        xstyle={[styles.panel, short && styles.short, cards && styles.ground]}
      >
        <div data-sheet-grab="" {...stylex.props(styles.grab)}>
          <span aria-hidden {...stylex.props(styles.bar)}>
            <span {...stylex.props(styles.handle)} />
          </span>
          <div {...stylex.props(styles.head, over && styles.headOver)}>
            <SheetTitle className={stylex.props(styles.title).className}>{title}</SheetTitle>
            {note !== undefined && <span {...stylex.props(styles.note)}>{note}</span>}
            <Button
              variant="ghost"
              size="icon"
              aria-label={action_close()}
              onClick={onClose}
              className={stylex.props(styles.close).className}
            >
              <XIcon aria-hidden {...stylex.props(styles.glyph)} />
            </Button>
          </div>
        </div>
        {over && (
          <div data-slot="folio-rise-tools" {...stylex.props(styles.tools)}>
            {tools}
          </div>
        )}
        <div
          data-slot="folio-rise-body"
          {...stylex.props(styles.body, lines && styles.lines, flush && styles.flush)}
        >
          {children}
        </div>
        {foot !== undefined && foot !== null && foot !== false && (
          <div
            data-slot="folio-rise-foot"
            data-acting={footActing || undefined}
            {...stylex.props(styles.foot, footActing && styles.footActing)}
          >
            {foot}
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}

/** the contents as the page of a phone: a line each, with what it holds and the way in */
export function RiseLines({ children, label }: { children: ReactNode; label: string }) {
  return (
    <nav aria-label={label} data-slot="folio-lines" {...stylex.props(styles.list)}>
      {children}
    </nav>
  )
}

export function RiseLine({
  name,
  figure,
  mark,
  onPick,
  id,
}: {
  name: ReactNode
  figure?: ReactNode
  mark?: ReactNode
  /** missing for one that is only read */
  onPick?: (() => void) | undefined
  id?: string
}) {
  const words = (
    <>
      <span {...stylex.props(styles.lineName)}>{name}</span>
      {mark}
      <span {...stylex.props(styles.lineFigure)}>{figure}</span>
    </>
  )
  return onPick === undefined ? (
    <div data-slot="folio-line" data-line={id} {...stylex.props(styles.line)}>
      {words}
    </div>
  ) : (
    <button
      type="button"
      data-slot="folio-line"
      data-line={id}
      onClick={onPick}
      {...stylex.props(styles.line)}
    >
      {words}
      <ChevronRightIcon aria-hidden {...stylex.props(styles.chevron)} />
    </button>
  )
}
