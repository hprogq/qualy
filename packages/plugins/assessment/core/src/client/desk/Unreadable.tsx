import * as stylex from '@stylexjs/stylex'
import { RotateCwIcon } from 'lucide-react'
import * as commonMessages from '@qualy/web-i18n/messages'
import { Button } from '@qualy/ui/button'
import { Spinner } from '@qualy/ui/spinner'

// A part of the page that could not be read says so in its own place, with
// the way to ask again: what is not known is never drawn as if there were
// none of it.

const styles = stylex.create({
  line: { display: 'flex', alignItems: 'center', gap: 12, minHeight: 48, fontSize: 14 },
})

export interface AskAgain {
  readonly retrying: boolean
  readonly retry: () => void
}

export function Unreadable({ says, again }: { says: string; again: AskAgain }) {
  return (
    <div role="status" {...stylex.props(styles.line)}>
      <span>{says}</span>
      <Button
        variant="outline"
        size="sm"
        aria-busy={again.retrying || undefined}
        onClick={() => {
          if (!again.retrying) again.retry()
        }}
      >
        {again.retrying ? <Spinner aria-hidden /> : <RotateCwIcon aria-hidden />}
        {commonMessages.action_retry()}
      </Button>
    </div>
  )
}
