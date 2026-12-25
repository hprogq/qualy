import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useDeadlineNow } from '../batch/deadline-clock.ts'
import { turnOf } from '../batch/stage-window.ts'
import { useWhen } from '../batch/when.ts'
import { spanWord } from '../claims/words.ts'
import type { Office } from './use-office.ts'
import * as m from '#messages'

// Until when the office may record, or why it may not now, as the round is
// planned.

const styles = stylex.create({
  line: {
    display: 'inline-flex',
    flexWrap: 'wrap',
    columnGap: 8,
    fontSize: 13,
    lineHeight: '20px',
    fontVariantNumeric: 'tabular-nums',
  },
  quiet: { color: tokens.mutedForeground },
})

/** less than this left is said louder */
const SOON = 24 * 3_600_000

export function Deadline({ work: { window, batch } }: { work: Pick<Office, 'window' | 'batch'> }) {
  const when = useWhen()
  const at = window === undefined ? null : turnOf(window)
  const now = useDeadlineNow(at)
  // a round put away records nothing, and says so over the whole page
  if (window === undefined || batch.status === 'archived') return null
  const said = (words: string, beside?: string, soon = false) => (
    <span data-testid="office-deadline" data-window={window.kind} {...stylex.props(styles.line)}>
      <span>{words}</span>
      {beside !== undefined && <span {...stylex.props(soon ? null : styles.quiet)}>{beside}</span>}
    </span>
  )
  switch (window.kind) {
    case 'closes':
      return said(
        m.office_closes({ at: when.until(window.at) }),
        window.at > now ? m.claims_timeLeft({ left: spanWord(window.at - now) }) : undefined,
        window.at - now < SOON,
      )
    case 'closes-with':
      return said(m.office_closesWith({ phase: window.endStage }))
    case 'stays-open':
      return said(m.office_staysOpen())
    case 'opens':
      return said(m.office_shut(), m.office_opens({ at: when.moment(window.at) }))
    case 'opens-with':
      return said(m.office_shut(), m.office_opensWith({ phase: window.opener }))
    case 'ended':
      return said(m.office_ended())
    default:
      return said(m.office_unplanned())
  }
}
