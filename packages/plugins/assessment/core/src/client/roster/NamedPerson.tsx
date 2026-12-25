import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Marked } from '../table/Marked.tsx'

const styles = stylex.create({
  who: {
    display: 'block',
    minWidth: 0,
    maxWidth: '100%',
    padding: 0,
    textAlign: 'start',
    borderRadius: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  inline: { display: 'flex', alignItems: 'baseline', gap: 8 },
  name: { display: 'block', fontWeight: 500 },
  number: {
    display: 'block',
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
})

/** somebody by their name and number, which opens everything there is about them */
export function NamedPerson({
  name,
  number,
  sought,
  inline = false,
  onOpen,
}: {
  name: string
  number: string | null
  sought: string
  /** the number beside the name instead of under it */
  inline?: boolean
  onOpen: () => void
}) {
  return (
    <button
      type="button"
      data-testid="open-person"
      onClick={onOpen}
      {...stylex.props(styles.who, inline && styles.inline)}
    >
      <span {...stylex.props(styles.name)}>
        <Marked text={name} sought={sought} />
      </span>
      <span {...stylex.props(styles.number)}>
        <Marked text={number ?? ''} sought={sought} />
      </span>
    </button>
  )
}
