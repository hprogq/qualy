import { useWhen } from '@qualy/web-runtime/when'
import type { ShareView } from '../../api.ts'
import { Share } from '../Share.tsx'
import * as m from '#messages'

/** what one person has used, over how many days, and when there is some again */
export function PersonalShare({ share }: { share: ShareView }) {
  const when = useWhen()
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
