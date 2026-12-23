import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ScrollArea } from '@qualy/ui/scroll-area'

import { AsideFrame } from '../batch/AsideFrame.tsx'

const styles = stylex.create({
  // What stands in the column is one person described rather than a list of
  // places. It scrolls by itself, so the list under the facts stays where it
  // is while the work scrolls.
  columnRoom: { minHeight: 0, flexGrow: 1, flexShrink: 1, flexBasis: '0%' },
  // Beside the column the work scrolls inside its own room; over a head it
  // is part of a page the shell scrolls.
  work: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
  },
  workBeside: { minHeight: 0 },
})

function WorkRoom({ beside, children }: { beside: boolean; children: ReactNode }) {
  return beside ? (
    <ScrollArea
      scrollsFrom="desktop"
      scrollbars="y"
      xstyle={[styles.work, styles.workBeside]}
      viewportProps={{ 'data-testid': 'participant-work' }}
    >
      {children}
    </ScrollArea>
  ) : (
    <div data-testid="participant-work" {...stylex.props(styles.work)}>
      {children}
    </div>
  )
}

/** The same room for the first streamed frame and a loaded account. */
export function ParticipantAccountLayout({
  aside,
  label,
  pending = false,
  children,
}: {
  aside?: ReactNode
  label?: string | undefined
  pending?: boolean
  children: ReactNode
}) {
  return (
    <AsideFrame
      testId="participant-account"
      asideTestId="participant-column"
      label={label}
      pending={pending}
      {...(aside === undefined
        ? {}
        : {
            aside: (
              <ScrollArea scrollbars="y" fill xstyle={styles.columnRoom}>
                {aside}
              </ScrollArea>
            ),
          })}
    >
      <WorkRoom beside={aside !== undefined}>{children}</WorkRoom>
    </AsideFrame>
  )
}
