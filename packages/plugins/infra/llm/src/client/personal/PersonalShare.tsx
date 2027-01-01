import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '@qualy/web-runtime/when'
import type { PersonalView } from '../../api.ts'
import { Share } from '../Share.tsx'
import * as m from '#messages'

const styles = stylex.create({
  free: {
    margin: 0,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
})

/** what one person has used, over how many days, and when there is some again */
export function PersonalShare({ share }: { share: PersonalView }) {
  const when = useWhen()
  // a share of what does not hold them says nothing
  if (share.unlimited !== null) return <p {...stylex.props(styles.free)}>{m.usage_unlimited()}</p>
  return (
    <Share
      share={share}
      says={
        !share.spent
          ? m.usage_days({ days: share.days })
          : share.backOn === null
            ? m.usage_full()
            : m.usage_back({ day: when.day(Date.parse(share.backOn)) })
      }
    />
  )
}
