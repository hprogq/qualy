import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon } from 'lucide-react'
import { HandLine } from '@qualy/ui/folio'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

/** too little room beside the name of the list for it */
const CLOSE = '@container folio-name (max-width: 339.98px)'

const styles = stylex.create({
  notice: {
    // the line beside the page says the same: here it is said where it moves nothing
    display: { default: 'inline-flex', [CLOSE]: 'none' },
    alignItems: 'center',
    gap: 8,
    fontSize: 13.5,
    lineHeight: '22px',
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
  },
  dot: { width: 7, height: 7, flexShrink: 0, borderRadius: 4, backgroundColor: marks.due },
  go: {
    marginInlineStart: 4,
    padding: 0,
    borderWidth: 0,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: 'color-mix(in oklab, currentColor 32%, transparent)',
    fontFamily: 'inherit',
    fontSize: 'inherit',
    lineHeight: 'inherit',
    fontWeight: 500,
    color: tokens.foreground,
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 2px 0 0 ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  chevron: { width: 16, height: 16, color: tokens.mutedForeground },
})

/** beside the name of the list: something was brought in and waits, and the way to it */
export function PendingNotice({
  words,
  onGo,
}: {
  readonly words: string
  readonly onGo: () => void
}) {
  return (
    <span data-testid="pending-notice" {...stylex.props(styles.notice)}>
      <span aria-hidden {...stylex.props(styles.dot)} />
      {words}
      <button type="button" onClick={onGo} {...stylex.props(styles.go)}>
        {m.pending_go()}
      </button>
    </span>
  )
}

/** the same over the list in the hand, where the whole line is the way */
export function PendingLine({
  words,
  onGo,
}: {
  readonly words: string
  readonly onGo: () => void
}) {
  return (
    <HandLine
      data-testid="pending-notice"
      lead={<span aria-hidden {...stylex.props(styles.dot)} />}
      name={words}
      end={<ChevronRightIcon aria-hidden {...stylex.props(styles.chevron)} />}
      onOpen={onGo}
    />
  )
}
