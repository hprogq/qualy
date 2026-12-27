'use client'
import * as stylex from '@stylexjs/stylex'
import { usePageQueryState, usePageRouteParams } from '@qualy/web-runtime'
import { SectionHead } from '@qualy/ui/screen'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { ActLog } from './ActLog.tsx'
import { PERSON } from './person.ts'
import * as m from '#messages'

// One person's part of the trail, as a section of their record: what was
// done to their account, and what they did. Everything the trail keeps -
// who did it, from where, refused attempts too - for whoever may read the
// trail at all; the person's own account shows them a plainer account of
// the first half.

const styles = stylex.create({
  page: { display: 'flex', flexDirection: 'column', gap: 12 },
})

export default function UserAuditPage() {
  const { userId } = usePageRouteParams('userId')
  // kept in the address, so a reload or a link keeps which half is read
  const [view, setView] = usePageQueryState('view')
  const by = view === 'by'
  return (
    <div {...stylex.props(styles.page)} data-testid="user-audit" data-view={by ? 'by' : 'about'}>
      <SectionHead
        title={m.userEvents_title()}
        actions={
          <ToggleGroup
            aria-label={m.userEvents_view()}
            value={by ? 'by' : 'about'}
            onValueChange={(next) => {
              if (next !== '') setView(next === 'by' ? 'by' : '')
            }}
          >
            <ToggleGroupItem value="about">{m.userEvents_about()}</ToggleGroupItem>
            <ToggleGroupItem value="by">{m.userEvents_by()}</ToggleGroupItem>
          </ToggleGroup>
        }
      />
      <ActLog
        key={by ? 'by' : 'about'}
        inset
        {...(by ? { by: userId } : { kind: PERSON, id: userId })}
        // what was done to them is all about them: their name on every line says nothing
        unnamed={!by}
        none={(by ? m.userEvents_emptyBy : m.userEvents_emptyAbout)()}
      />
    </div>
  )
}
