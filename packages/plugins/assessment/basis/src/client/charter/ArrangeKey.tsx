import * as stylex from '@stylexjs/stylex'
import { XIcon } from 'lucide-react'
import { generated } from '@qualy/ui/generated'
import { IconKey } from '@qualy/ui/icon-key'
import { Spinner } from '@qualy/ui/spinner'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Sparkle } from '../kit/Sparkle.tsx'
import * as m from '#messages'

// Asks a model to put a text without numbers in order. It floats at the foot
// of the text, there whenever somebody wants it, and says once why they might.

const styles = stylex.create({
  seat: {
    position: 'absolute',
    zIndex: 3,
    insetBlockEnd: 26,
    insetInlineEnd: 28,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-end',
    gap: 12,
    pointerEvents: 'none',
  },
  key: {
    display: 'inline-flex',
    height: 42,
    alignItems: 'center',
    gap: 7,
    paddingInline: 17,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: 21,
    fontSize: 14,
    fontWeight: 600,
    backgroundColor: { default: tokens.surface, ':hover': tokens.surfaceInset },
    boxShadow: {
      default: '0 8px 22px -10px rgb(0 0 0 / 0.28)',
      ':focus-visible': `0 0 0 2px ${tokens.focusRing}`,
    },
    outline: 'none',
    cursor: { default: 'pointer', ':disabled': 'default' },
    pointerEvents: 'auto',
  },
  says: {
    position: 'relative',
    display: 'flex',
    width: 284,
    boxSizing: 'border-box',
    alignItems: 'flex-start',
    gap: 6,
    paddingBlock: 11,
    paddingInline: '16px 8px',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: 14,
    fontSize: 13.5,
    lineHeight: '21px',
    backgroundColor: tokens.surface,
    boxShadow: '0 12px 30px -14px rgb(0 0 0 / 0.34)',
    pointerEvents: 'auto',
    '::after': {
      content: '""',
      position: 'absolute',
      insetBlockEnd: -6,
      insetInlineEnd: 46,
      width: 10,
      height: 10,
      borderBlockEndWidth: 1,
      borderInlineEndWidth: 1,
      borderBlockEndStyle: 'solid',
      borderInlineEndStyle: 'solid',
      borderBlockEndColor: tokens.border,
      borderInlineEndColor: tokens.border,
      backgroundColor: tokens.surface,
      transform: 'rotate(45deg)',
    },
  },
  words: { flexGrow: 1, textWrap: 'var(--q-tidy-wrap)' },
  shut: { width: 24, height: 22 },
})

export function ArrangeKey({
  says,
  working,
  busy,
  onAsk,
  onShut,
}: {
  /** why somebody might want it, or what became of it */
  readonly says?: string | undefined
  /** a model is at it */
  readonly working: boolean
  readonly busy: boolean
  readonly onAsk: () => void
  readonly onShut: () => void
}) {
  return (
    <div {...stylex.props(styles.seat)}>
      {says !== undefined && (
        <div role="status" data-testid="arrange-says" {...stylex.props(styles.says)}>
          <span {...stylex.props(styles.words)}>{says}</span>
          <IconKey label={m.arrange_shut()} onClick={onShut} xstyle={styles.shut}>
            <XIcon size={14} aria-hidden />
          </IconKey>
        </div>
      )}
      <button
        type="button"
        data-testid="arrange"
        disabled={working || busy}
        onClick={onAsk}
        {...stylex.props(styles.key)}
      >
        {working ? <Spinner aria-label="" /> : <Sparkle says={false} />}
        <span {...stylex.props(generated.ink)}>
          {working ? m.arrange_working() : m.arrange_title()}
        </span>
      </button>
    </div>
  )
}
