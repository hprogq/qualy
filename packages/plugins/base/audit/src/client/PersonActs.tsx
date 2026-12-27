'use client'
import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { FolioBody } from '@qualy/ui/folio'
import { Segmented } from '@qualy/ui/screen'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { PersonContext } from '@qualy/ui-contract'
import { ActLog } from './ActLog.tsx'
import { PERSON } from './person.ts'
import * as m from '#messages'

// Somebody's part of the trail, as a side of them: what was done to their
// account, or what they did.

const styles = stylex.create({
  which: {
    paddingBlock: 14,
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
})

export default function PersonActs({ context: { userId } }: { context: PersonContext }) {
  const [view, setView] = useState<'about' | 'by'>('about')
  return (
    <FolioBody data-testid="person-acts">
      <div {...stylex.props(styles.which)}>
        <Segmented
          label={m.userEvents_view()}
          value={view}
          onChange={setView}
          options={[
            { value: 'about', label: m.userEvents_about() },
            { value: 'by', label: m.userEvents_by() },
          ]}
        />
      </div>
      <ActLog
        key={view}
        {...(view === 'by' ? { by: userId } : { kind: PERSON, id: userId })}
        // what was done to them is all about them: their name on every line says nothing
        unnamed={view === 'about'}
        none={view === 'by' ? m.userEvents_emptyBy() : m.userEvents_emptyAbout()}
      />
    </FolioBody>
  )
}
