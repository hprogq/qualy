import * as stylex from '@stylexjs/stylex'
import { FileLockIcon, FileXIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Nothing } from '@qualy/ui/nothing'
import type { Edition } from '../api.ts'
import { Unlock } from '../library/Unlock.tsx'
import { useImportActs } from '../library/use-import-acts.ts'
import { lockedWords, unreadableWords } from '../words/reading-words.ts'
import * as m from '#messages'

const styles = stylex.create({
  // it stands in the middle of the sheet, which is a column or not
  ground: { display: 'flex', minHeight: '100%', flexGrow: 1, flexDirection: 'column' },
})

/** an edition nobody can read yet: how far its file has got, or what it waits for */
export function ArrivingPane({
  charterId,
  edition,
  dropping,
  onDrop,
}: {
  readonly charterId: string
  readonly edition: Edition
  readonly dropping: boolean
  readonly onDrop: () => void
}) {
  const { unlock, again, busy } = useImportActs({ charterId })
  const { state, reason, pagesRead, pagesTotal } = edition
  const drop = (
    <Button variant="ghost" disabled={busy || dropping} onClick={onDrop}>
      {m.act_drop()}
    </Button>
  )
  return (
    <div data-testid="charter-arriving" data-state={state} {...stylex.props(styles.ground)}>
      {state === 'locked' ? (
        <Nothing fills icon={FileLockIcon} title={m.way_locked()} says={lockedWords(reason)}>
          {reason !== 'office' && (
            <Unlock busy={busy} onUnlock={(password) => unlock.mutate(password)} />
          )}
          {drop}
        </Nothing>
      ) : state === 'unreadable' ? (
        <Nothing
          fills
          icon={FileXIcon}
          title={m.way_unreadable()}
          says={unreadableWords(reason, edition.fileName)}
        >
          {reason?.startsWith('gave-up') && (
            <Button variant="outline" disabled={busy} onClick={() => again.mutate()}>
              {m.act_readAgain()}
            </Button>
          )}
          {drop}
        </Nothing>
      ) : (
        <Nothing
          fills
          state="working"
          title={state === 'waiting' ? m.waits() : m.state_reading()}
          says={
            state === 'reading' && pagesTotal !== null
              ? m.reads_pages({ done: Math.min(pagesRead + 1, pagesTotal), of: pagesTotal })
              : m.arriving_says()
          }
        />
      )}
    </div>
  )
}
