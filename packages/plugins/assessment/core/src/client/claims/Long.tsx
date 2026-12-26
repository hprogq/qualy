import type { ReactNode } from 'react'
import type { StyleXStyles } from '@stylexjs/stylex'
import { Folded } from '@qualy/ui/folded'
import * as commonMessages from '@qualy/web-i18n/messages'

/** words somebody wrote, of which more than a few lines wait behind a press */
export function Long({
  text,
  lines,
  room,
  before,
  xstyle,
}: {
  text: string
  /** the lines shown until it is unfolded */
  lines: number
  /** how many characters a line holds, more or less (see `Folded`) */
  room: number
  before?: ReactNode
  xstyle?: StyleXStyles
}) {
  return (
    <Folded
      text={text}
      lines={lines}
      room={room}
      before={before}
      xstyle={xstyle}
      words={{ more: commonMessages.action_unfold(), less: commonMessages.action_fold() }}
    />
  )
}
