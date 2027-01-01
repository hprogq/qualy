import * as stylex from '@stylexjs/stylex'
import { sheaf } from '@qualy/ui/sheaf/widths.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// The forms a visitor sets a password in before they are signed in, on the
// doorstep's own scale: a size up from a form inside the product.

export const doorstep = stylex.create({
  panel: { display: 'flex', flexDirection: 'column' },
  hint: {
    margin: 0,
    marginTop: 8,
    fontSize: 15,
    lineHeight: '26px',
    color: tokens.surfaceMutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: 'clamp(12px, calc(var(--sheaf-tall) * 0.0205), 18px)',
    marginTop: 'clamp(16px, calc(var(--sheaf-tall) * 0.031), 28px)',
  },
  field: { display: 'flex', flexDirection: 'column', gap: 8 },
  label: { fontSize: { default: 14, [sheaf.hand]: 15 }, lineHeight: '20px', fontWeight: 500 },
  input: {
    boxSizing: 'border-box',
    width: '100%',
    height: { default: 50, [sheaf.hand]: 52 },
    paddingInline: 16,
    borderWidth: 0,
    outline: 'none',
    borderRadius: { default: 12, [sheaf.hand]: 14 },
    backgroundColor: tokens.surface,
    boxShadow: {
      default: `inset 0 0 0 1px ${tokens.border}`,
      ':focus': `inset 0 0 0 1px color-mix(in oklab, ${tokens.foreground} 70%, transparent), 0 0 0 4px color-mix(in oklab, ${tokens.foreground} 7%, transparent)`,
    },
    fontFamily: 'inherit',
    // a phone zooms towards a field that is written in smaller
    fontSize: { default: 15, [breakpoints.touch]: 16 },
    color: tokens.foreground,
    transitionProperty: 'box-shadow',
    transitionDuration: '150ms',
  },
  inputRefused: {
    boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${tokens.danger} 60%, transparent), 0 0 0 4px color-mix(in oklab, ${tokens.danger} 8%, transparent)`,
  },
  refusal: { margin: 0, fontSize: 13, lineHeight: '20px', color: tokens.danger },
  primary: {
    display: 'flex',
    height: { default: 57, [sheaf.hand]: 56 },
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    borderWidth: 0,
    borderRadius: { default: 14, [sheaf.hand]: 15 },
    backgroundColor: {
      default: tokens.primary,
      ':hover:not(:disabled)': `color-mix(in oklab, ${tokens.primary} 88%, ${tokens.background})`,
    },
    fontFamily: 'inherit',
    fontSize: { default: 16, [sheaf.hand]: 16.5 },
    fontWeight: 600,
    color: tokens.primaryForeground,
    cursor: { default: 'pointer', ':disabled': 'default' },
    opacity: { default: 1, ':disabled': 0.4 },
    transitionProperty: 'opacity, background-color',
    transitionDuration: '150ms',
    textDecoration: 'none',
  },
})
