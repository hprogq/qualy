import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '../theme/tokens.stylex.ts'

// The tokens are read once, at the root of the document. Said again on an
// element, they are read again there, and follow the scheme that element is in.
const again = stylex.createTheme(tokens, {
  background: 'var(--q-background)',
  foreground: 'var(--q-foreground)',
  surface: 'var(--q-surface)',
  surfaceMuted: 'var(--q-surface-muted)',
  surfaceInset: 'var(--q-surface-inset)',
  surfaceElevated: 'var(--q-surface-elevated)',
  desk: 'var(--q-desk)',
  border: 'var(--q-border)',
  divider: 'var(--q-divider)',
  input: 'var(--q-input)',
  focusRing: 'var(--q-focus-ring)',
  primary: 'var(--q-primary)',
  primaryForeground: 'var(--q-primary-foreground)',
  danger: 'var(--q-danger)',
  dangerSurface: 'var(--q-danger-surface)',
  warning: 'var(--q-warning)',
  warningForeground: 'var(--q-warning-foreground)',
  success: 'var(--q-success)',
  successForeground: 'var(--q-success-foreground)',
  mutedForeground: 'var(--q-muted-foreground)',
  surfaceMutedForeground: 'var(--q-surface-muted-foreground)',
  selectedBorder: 'var(--q-selected-border)',
  selectedSurface: 'var(--q-selected-surface)',
  hoverSurface: 'var(--q-hover-surface)',
  generatedFrom: 'var(--q-generated-from)',
  generatedVia: 'var(--q-generated-via)',
  generatedTo: 'var(--q-generated-to)',
  radiusSm: 'var(--q-radius-sm)',
  radiusMd: 'var(--q-radius-md)',
  radiusLg: 'var(--q-radius-lg)',
  radiusPill: 'var(--q-radius-pill)',
  elevation1: 'var(--q-elevation-1)',
  elevation2: 'var(--q-elevation-2)',
  elevation3: 'var(--q-elevation-3)',
  scrim: 'var(--q-scrim)',
  lightOnly: 'var(--q-light-only)',
  darkOnly: 'var(--q-dark-only)',
})

const styles = stylex.create({ scope: { display: 'contents' } })

/**
 * A part of a page in a scheme of its own, whatever the rest of it is in: a
 * picture of how something looks in the dark, on a light page.
 */
export function SchemeScope({ dark, children }: { dark: boolean; children: ReactNode }) {
  const { className } = stylex.props(again, styles.scope)
  return <div className={`${dark ? 'dark' : 'light'} ${className ?? ''}`}>{children}</div>
}
