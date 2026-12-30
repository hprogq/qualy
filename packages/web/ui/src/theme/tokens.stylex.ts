import * as stylex from '@stylexjs/stylex'

// The StyleX face of the Qualy semantic tokens. Every value points at the
// stable --q-* custom property defined in styles/tokens.css, so light/dark
// keeps flipping on the .dark root class and StyleX components never learn
// a second theming mechanism. Consumers import this group instead of
// hardcoding colors, radii or any widget library's variable names.
export const tokens = stylex.defineVars({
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
  /** a `display` for what only one scheme shows; `none` in the other */
  lightOnly: 'var(--q-light-only)',
  darkOnly: 'var(--q-dark-only)',
})
