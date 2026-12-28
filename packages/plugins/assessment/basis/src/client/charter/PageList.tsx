import * as stylex from '@stylexjs/stylex'
import { CheckIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Content } from '../api.ts'
import * as m from '#messages'

const styles = stylex.create({
  head: {
    margin: 0,
    paddingBlock: '18px 6px',
    paddingInline: { default: 24, [breakpoints.phone]: 16 },
    fontSize: 13,
    lineHeight: '20px',
    fontWeight: 600,
    color: tokens.surfaceMutedForeground,
  },
  list: { margin: 0, padding: 0, paddingBlockEnd: 28, listStyle: 'none' },
  page: {
    display: 'flex',
    minHeight: { default: 42, [breakpoints.phone]: 52 },
    alignItems: 'center',
    gap: 10,
    paddingInline: { default: 24, [breakpoints.phone]: 16 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 13.5,
  },
  seat: { display: 'grid', width: 20, flexShrink: 0, placeItems: 'center start' },
  ok: { width: 15, height: 15, color: tokens.successForeground },
  dot: {
    width: 7,
    height: 7,
    marginInlineStart: 4,
    borderRadius: 4,
    backgroundColor: marks.due,
  },
  name: {
    padding: 0,
    borderWidth: 0,
    borderRadius: 4,
    font: 'inherit',
    color: 'inherit',
    backgroundColor: 'transparent',
    textDecorationLine: { default: 'none', ':hover': 'underline' },
    textUnderlineOffset: 3,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  spring: { flexGrow: 1 },
  unclear: { fontSize: 13, color: tokens.warningForeground },
})

/** the pages a model read, each to be held against its picture by somebody */
export function PageList({
  pages,
  busy,
  onOpen,
  onConfirm,
}: {
  readonly pages: Content['pages']
  readonly busy: boolean
  readonly onOpen: (page: number) => void
  readonly onConfirm: (page: number, confirmed: boolean) => void
}) {
  const read = pages.filter((page) => page.read)
  if (read.length === 0) return null
  return (
    <section aria-label={m.pages_title()}>
      <h3 {...stylex.props(styles.head)}>{m.pages_title()}</h3>
      <ul {...stylex.props(styles.list)}>
        {read.map(({ number, confirmed, unclear }) => (
          <li key={number} data-testid="page-line" {...stylex.props(styles.page)}>
            <span {...stylex.props(styles.seat)}>
              {confirmed ? (
                <CheckIcon
                  role="img"
                  aria-label={m.proof_settled()}
                  strokeWidth={2.4}
                  {...stylex.props(styles.ok)}
                />
              ) : (
                <span role="img" aria-label={m.proof_open()} {...stylex.props(styles.dot)} />
              )}
            </span>
            <button type="button" onClick={() => onOpen(number)} {...stylex.props(styles.name)}>
              {m.page_name({ page: number })}
            </button>
            {unclear && !confirmed && (
              <span {...stylex.props(styles.unclear)}>{m.page_unclear()}</span>
            )}
            <span {...stylex.props(styles.spring)} />
            <Button
              variant={confirmed ? 'ghost' : 'outline'}
              size="sm"
              disabled={busy}
              onClick={() => onConfirm(number, !confirmed)}
            >
              {confirmed ? m.page_unconfirm() : m.page_confirm()}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}
