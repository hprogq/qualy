import * as stylex from '@stylexjs/stylex'
import { SearchIcon } from 'lucide-react'
import { noAutofill } from '@qualy/ui/autofill'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// Where a name is looked for among many, on the pages before signing in.

const styles = stylex.create({
  search: {
    display: 'flex',
    height: 44,
    alignItems: 'center',
    gap: 8,
    marginTop: 24,
    paddingInline: 13,
    borderRadius: 12,
    backgroundColor: tokens.surfaceMuted,
    color: tokens.mutedForeground,
  },
  input: {
    flex: 1,
    minWidth: 0,
    height: 42,
    borderWidth: 0,
    outline: 'none',
    backgroundColor: 'transparent',
    fontFamily: 'inherit',
    fontSize: 'var(--q-input-fz)',
    color: tokens.foreground,
  },
  none: {
    margin: 0,
    marginTop: 8,
    paddingBlock: 20,
    textAlign: 'center',
    fontSize: 13.5,
    color: tokens.mutedForeground,
  },
})

export function SearchField({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <label {...stylex.props(styles.search)}>
      <SearchIcon size={16} aria-hidden />
      <input
        {...noAutofill}
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        {...stylex.props(styles.input)}
      />
    </label>
  )
}

/** that nothing is called what was looked for */
export function NoMatch({ children }: { children: string }) {
  return (
    <p role="status" {...stylex.props(styles.none)}>
      {children}
    </p>
  )
}
