import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Marked } from '@qualy/web-table/marked'
import type { StaffPersonDto } from './dto.ts'
import * as m from '#messages'

const styles = stylex.create({
  who: {
    display: 'flex',
    minWidth: 0,
    maxWidth: '100%',
    alignItems: 'baseline',
    gap: 8,
    padding: 0,
    textAlign: 'start',
    borderRadius: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  under: { flexDirection: 'column', alignItems: 'flex-start', gap: 0 },
  name: { flexShrink: 0, maxWidth: '100%', fontWeight: 500 },
  cut: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  number: {
    maxWidth: '100%',
    fontSize: 13,
    lineHeight: '18px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  tag: {
    flexShrink: 0,
    alignSelf: 'center',
    paddingInline: 6,
    borderRadius: 5,
    backgroundColor: tokens.surfaceMuted,
    fontSize: 12,
    lineHeight: '19px',
    color: tokens.surfaceMutedForeground,
  },
})

/** a word beside a name that sets somebody apart */
export function StaffTag({ children }: { children: string }) {
  return <span {...stylex.props(styles.tag)}>{children}</span>
}

/** somebody by name and number, which opens what there is about them */
export function StaffName({
  person,
  sought,
  under = false,
  onOpen,
}: {
  person: StaffPersonDto
  sought: string
  /** the number under the name instead of beside it */
  under?: boolean
  onOpen: () => void
}) {
  return (
    <button
      type="button"
      data-testid="open-person"
      onClick={onOpen}
      {...stylex.props(styles.who, under && styles.under)}
    >
      <span {...stylex.props(styles.name, styles.cut)}>
        <Marked text={person.name} sought={sought} />
      </span>
      {person.businessNo !== null && (
        <span {...stylex.props(styles.number, styles.cut)}>
          <Marked text={person.businessNo} sought={sought} />
        </span>
      )}
      {person.self && !under && <StaffTag>{m.access_self()}</StaffTag>}
      {!person.enabled && !under && <StaffTag>{m.access_disabled()}</StaffTag>}
    </button>
  )
}
