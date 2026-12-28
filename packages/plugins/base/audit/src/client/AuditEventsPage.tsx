'use client'
import { TrailFilter } from './TrailHand.tsx'
import { AtWidth } from '@qualy/ui/at-width'
import {
  ContentsGap,
  ContentsHeading,
  ContentsLine,
  ContentsWaits,
  FolioPage,
} from '@qualy/ui/folio'
import { ScreenFill, usePageTitle } from '@qualy/web-runtime'
import { ActDrawer } from './ActDrawer.tsx'
import { ActsSheet } from './ActsSheet.tsx'
import { SIGN_INS } from './reads.ts'
import { SignInsSheet } from './SignInsSheet.tsx'
import { useTrail } from './use-trail.ts'
import * as m from '#messages'

// What was done, and who came in: the trail by the part of the product beside
// the page, and on it the days, the acts and the one that is open.

export default function AuditEventsPage() {
  usePageTitle(m.events_title())
  const trail = useTrail()
  const { place, summary, show, open } = trail
  const areas = summary.data?.areas ?? []
  const all = areas.reduce((sum, { many }) => sum + many, 0)
  return (
    <>
      <ScreenFill />
      <FolioPage
        title={m.events_title()}
        note={m.trail_days()}
        opened={place.view}
        lines={
          <>
            <ContentsLine
              id="all"
              tall
              strong
              name={m.acts_title()}
              {...(summary.data === undefined ? {} : { figure: m.trail_many({ count: all }) })}
              chosen={place.view === ''}
              onPick={() => show('')}
            />
            <ContentsLine
              id={SIGN_INS}
              name={m.signIns_title()}
              {...(summary.data === undefined
                ? {}
                : { figure: m.trail_many({ count: summary.data.signIns }) })}
              chosen={place.view === SIGN_INS}
              onPick={() => show(SIGN_INS)}
            />
            {(areas.length > 0 || summary.isPending) && (
              <>
                <ContentsGap />
                <ContentsHeading>{m.trail_byArea()}</ContentsHeading>
                {summary.isPending && <ContentsWaits />}
                {areas.map(({ id, name, many }) => (
                  <ContentsLine
                    key={id}
                    id={id}
                    name={name}
                    figure={m.trail_many({ count: many })}
                    chosen={place.view === id}
                    onPick={() => show(id)}
                  />
                ))}
              </>
            )}
          </>
        }
      >
        {place.view === SIGN_INS ? (
          <SignInsSheet trail={trail} />
        ) : (
          <ActsSheet
            key={place.view}
            trail={trail}
            title={
              place.view === ''
                ? m.acts_title()
                : (areas.find(({ id }) => id === place.view)?.name ?? m.acts_title())
            }
          />
        )}
      </FolioPage>
      {/* over whichever list is narrowed by it */}
      <AtWidth below={768}>
        <TrailFilter trail={trail} />
      </AtWidth>
      <ActDrawer eventId={place.act} onOpen={open} onClose={() => open('')} />
    </>
  )
}
