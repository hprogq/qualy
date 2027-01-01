import { useId } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Switch } from '@qualy/ui/switch'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { PersonalView } from '../../api.ts'
import { PersonalShare } from './PersonalShare.tsx'
import * as m from '#messages'

const styles = stylex.create({
  line: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    // the switch keeps room around it for a thumb; what is seen of it ends with the lines above
    marginInlineEnd: -7,
  },
  under: { marginBlockStart: 12 },
  alone: {
    margin: 0,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
  says: {
    margin: 0,
    marginBlockStart: 4,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
})

/** how much of theirs somebody has used, and whether a limit of their own holds them at all */
export function PersonLimits({
  share,
  pending,
  onLimit,
}: {
  share: PersonalView
  pending: boolean
  onLimit: (limited: boolean) => void
}) {
  const label = useId()
  if (share.unlimited === 'manager')
    return <p {...stylex.props(styles.alone)}>{m.usage_manager()}</p>
  const free = share.unlimited !== null
  return (
    <>
      {!free && <PersonalShare share={share} />}
      <div {...stylex.props(styles.line, !free && styles.under)}>
        <span id={label}>{m.usage_free()}</span>
        <Switch
          aria-labelledby={label}
          checked={free}
          disabled={pending}
          onCheckedChange={(next) => onLimit(!next)}
        />
      </div>
      {free && <p {...stylex.props(styles.says)}>{m.exempted_note()}</p>}
    </>
  )
}
