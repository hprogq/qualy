import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { RoleDto } from './dto.ts'
import { codeNames } from './words.ts'
import * as m from '#messages'

// Which role somebody is brought in as: each with what it lets them do here
// and which steps of review it is the role of, and the ones that cannot be
// given with why.

const styles = stylex.create({
  field: { display: 'flex', flexDirection: 'column', gap: 8 },
  name: { fontSize: 14, lineHeight: '20px', fontWeight: 500 },
  key: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    height: { default: 38, [breakpoints.phone]: 46 },
    alignItems: 'center',
    gap: 8,
    paddingInline: 12,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: tokens.radiusMd,
    textAlign: 'start',
    backgroundColor: tokens.surface,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  empty: { color: tokens.mutedForeground },
  said: {
    minWidth: 0,
    flexGrow: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  glyph: { width: 15, height: 15, flexShrink: 0, color: tokens.mutedForeground },
  about: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 14,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  window: { gap: 0, padding: 6, maxHeight: 384, overflowY: 'auto' },
  one: {
    display: 'block',
    boxSizing: 'border-box',
    width: '100%',
    paddingBlock: 9,
    paddingInline: 11,
    borderRadius: 8,
    textAlign: 'start',
    backgroundColor: {
      default: 'transparent',
      ':hover:not(:disabled)': tokens.hoverSurface,
      ':focus-visible': tokens.hoverSurface,
    },
    outline: 'none',
    cursor: { default: 'pointer', ':disabled': 'default' },
  },
  chosen: { backgroundColor: tokens.surfaceMuted },
  head: { display: 'flex', alignItems: 'baseline', gap: 12, lineHeight: '20px' },
  roleName: { fontWeight: 600 },
  off: { color: tokens.mutedForeground },
  use: {
    minWidth: 0,
    marginInlineStart: 'auto',
    textAlign: 'end',
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  due: { color: tokens.warningForeground },
  codes: {
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
})

const whyNot = ({ refusal }: RoleDto): string | null => {
  switch (refusal) {
    case null:
      return null
    case 'beyond-batch':
      return m.access_roleBeyondBatch()
    case 'authority':
      return m.access_roleAuthority()
    default:
      return m.access_roleUnavailable()
  }
}
const usedIn = ({ steps }: RoleDto): string =>
  steps.length === 0
    ? m.access_roleUnused()
    : m.access_roleUsed({ steps: steps.join(m.records_pause()) })

export function RoleField({
  roles,
  role,
  onChoose,
}: {
  roles: readonly RoleDto[]
  role: RoleDto | null
  onChoose: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  // the ones that can be given first, and among them those that review here
  const ordered = roles.toSorted(
    (one, other) =>
      Number(one.refusal !== null) - Number(other.refusal !== null) ||
      Number(one.steps.length === 0) - Number(other.steps.length === 0),
  )
  return (
    <div {...stylex.props(styles.field)}>
      <span id="grant-role" {...stylex.props(styles.name)}>
        {m.access_columnRole()}
      </span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            data-testid="choose-role"
            aria-labelledby="grant-role grant-role-said"
            {...stylex.props(styles.key)}
          >
            <span
              id="grant-role-said"
              {...stylex.props(styles.said, role === null && styles.empty)}
            >
              {role?.name ?? m.access_pickRole()}
            </span>
            <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph)} />
          </button>
        </PopoverTrigger>
        <PopoverContent
          aria-label={m.access_columnRole()}
          align="start"
          width="target"
          fitViewport
          xstyle={styles.window}
        >
          {ordered.length === 0 && <span {...stylex.props(styles.off)}>{m.access_noRoles()}</span>}
          {ordered.map((one) => {
            const why = whyNot(one)
            return (
              <button
                key={one.id}
                type="button"
                data-role={one.id}
                aria-pressed={one.id === role?.id}
                disabled={why !== null}
                onClick={() => {
                  onChoose(one.id)
                  setOpen(false)
                }}
                {...stylex.props(styles.one, one.id === role?.id && styles.chosen)}
              >
                <span {...stylex.props(styles.head)}>
                  <span {...stylex.props(styles.roleName, why !== null && styles.off)}>
                    {one.name}
                  </span>
                  <span {...stylex.props(styles.use, why !== null && styles.due)}>
                    {why ?? usedIn(one)}
                  </span>
                </span>
                <span {...stylex.props(styles.codes)}>
                  {codeNames(one.codes).join(m.records_pause())}
                </span>
              </button>
            )
          })}
        </PopoverContent>
      </Popover>
      {role !== null && (
        <div {...stylex.props(styles.about)}>
          <span>{codeNames(role.codes).join(m.records_pause())}</span>
          <span {...stylex.props(role.steps.length === 0 && styles.due)}>{usedIn(role)}</span>
        </div>
      )}
    </div>
  )
}
