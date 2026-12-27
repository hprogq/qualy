import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// The forms a visitor sets a password in before they are signed in, on the
// doorstep's own scale: a size up from a form inside the product.

export const doorstep = stylex.create({
  panel: { display: 'flex', flexDirection: 'column' },
  title: { margin: 0, fontSize: 24, fontWeight: 600, letterSpacing: '-0.025em' },
  hint: {
    margin: 0,
    marginTop: 8,
    fontSize: 14.5,
    lineHeight: 1.6,
    color: tokens.mutedForeground,
    textWrap: 'pretty',
  },
  form: { display: 'flex', flexDirection: 'column', gap: 18, marginTop: 24 },
  field: { display: 'flex', flexDirection: 'column', gap: 8 },
  label: { fontSize: 13.5, fontWeight: 500 },
  input: {
    boxSizing: 'border-box',
    width: '100%',
    height: 44,
    paddingInline: 14,
    borderWidth: 0,
    outline: 'none',
    borderRadius: 11,
    backgroundColor: tokens.background,
    boxShadow: {
      default: `inset 0 0 0 1px ${tokens.border}`,
      ':focus': `inset 0 0 0 1px color-mix(in oklab, ${tokens.foreground} 70%, transparent), 0 0 0 4px color-mix(in oklab, ${tokens.foreground} 7%, transparent)`,
    },
    fontFamily: 'inherit',
    fontSize: 14.5,
    color: tokens.foreground,
    transitionProperty: 'box-shadow',
    transitionDuration: '150ms',
  },
  inputRefused: {
    boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${tokens.danger} 60%, transparent), 0 0 0 4px color-mix(in oklab, ${tokens.danger} 8%, transparent)`,
  },
  refusal: { margin: 0, fontSize: 13, color: tokens.danger },
  primary: {
    display: 'flex',
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
    borderWidth: 0,
    borderRadius: 12,
    backgroundColor: tokens.primary,
    boxShadow: '0 1px 2px rgb(0 0 0 / 0.12)',
    fontFamily: 'inherit',
    fontSize: 15,
    fontWeight: 500,
    color: tokens.primaryForeground,
    cursor: { default: 'pointer', ':disabled': 'default' },
    opacity: { default: 1, ':disabled': 0.4 },
    transitionProperty: 'opacity',
    transitionDuration: '150ms',
    textDecoration: 'none',
  },
})
