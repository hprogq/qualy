import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import { AtWidth } from '@qualy/ui/at-width'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useDocumentNow } from '@qualy/web-runtime'
import { BatchCard } from '../batch/BatchCard.tsx'
import { agendaOf, type HeroFrame } from '../batch/hero.ts'
import type { Running } from './model.ts'

// the card shows one running batch and says which; up to this many the
// others are a pair of arrows away, past it they are a name to pick
const ARROWS_UP_TO = 4

const styles = stylex.create({
  list: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
  },
  // Several rounds under way, on a phone: one card at a time with the next
  // one showing its edge, so there is something to pull at. Snapped, so a
  // flick lands on a card rather than between two.
  deck: {
    display: 'flex',
    gap: 12,
    overflowX: 'auto',
    scrollSnapType: 'x mandatory',
    marginInline: `calc(${layout.pageGutter} * -1)`,
    paddingInline: layout.pageGutter,
    // A track that scrolls sideways clips top and bottom too, and what it
    // was clipping was the cards' own shadow. The padding is that shadow's
    // reach - it falls 12 below the card and blurs 24, less 8 of spread,
    // so 28 under and 4 over - and the margin hands the room straight back
    // to the page, leaving the cards where they were.
    marginTop: -6,
    paddingTop: 6,
    marginBottom: -28,
    paddingBottom: 28,
    scrollbarWidth: 'none',
    '::-webkit-scrollbar': { display: 'none' },
  },
  deckCard: {
    flexGrow: 0,
    flexShrink: 0,
    // the screen's width less its two gutters, whatever the screen and
    // whatever the gutter: the card was drawn 358 wide on a 390 phone,
    // which is that measure, and a fixed 358 on any other phone is a card
    // that misses one edge
    flexBasis: '100%',
    scrollSnapAlign: 'center',
  },
  deckDots: { display: 'flex', justifyContent: 'center', gap: 6 },
  deckDot: {
    width: 6,
    height: 6,
    borderRadius: '9999px',
    backgroundColor: `color-mix(in oklch, ${tokens.foreground} 15%, transparent)`,
  },
  deckDotHere: { backgroundColor: tokens.foreground },
})

/** the rounds under way: every one of them in a row on a phone, one at a time on a desk */
export function RunningRounds({
  running,
  agendas,
}: {
  running: Running['running']['items']
  agendas: Running['items']
}) {
  const now = useDocumentNow()
  // Which running batch the card shows. Remembered against the set it was
  // chosen from: a different set starts again at the first, rather than at
  // a position that meant something only in the old one. A batch whose
  // status is running but whose first stage has not arrived is scheduled,
  // not running, and is not the card's.
  const runningKey = running.map((row) => row.id).join('\n')
  const [hero, setHero] = useState<{
    key: string
    index: number
    entered: 'forward' | 'backward' | null
  }>({ key: '', index: 0, entered: null })
  const heroIndex = hero.key === runningKey ? Math.min(hero.index, running.length - 1) : 0
  const shown = running[heroIndex]
  const step = (by: 1 | -1) =>
    setHero({
      key: runningKey,
      index: (heroIndex + by + running.length) % running.length,
      entered: by === 1 ? 'forward' : 'backward',
    })
  const frame: HeroFrame =
    running.length <= 1
      ? { kind: 'single' }
      : running.length <= ARROWS_UP_TO
        ? {
            kind: 'arrows',
            index: heroIndex,
            total: running.length,
            onPrevious: () => step(-1),
            onNext: () => step(1),
          }
        : {
            kind: 'picker',
            options: running.map((row) => ({ id: row.id, name: row.name })),
            onPick: (id) =>
              setHero({
                key: runningKey,
                index: Math.max(
                  0,
                  running.findIndex((row) => row.id === id),
                ),
                entered: 'forward',
              }),
          }
  return (
    <>
      <AtWidth below={768}>
        {
          // On a phone every running round is a card in a row that
          // snaps, rather than one card with a way to step between
          // them: a thumb already knows how to do this, and arrows
          // would be two more targets on the busiest part of the page.
          running.length > 0 && (
            <div {...stylex.props(styles.list)}>
              <div {...stylex.props(styles.deck)}>
                {running.map((one) => (
                  <div key={one.id} {...stylex.props(styles.deckCard)}>
                    <BatchCard
                      row={one}
                      agenda={agendaOf(agendas, one.id)}
                      frame={{ kind: 'single' }}
                      now={now}
                    />
                  </div>
                ))}
              </div>
              {/* one card is not a choice, so it gets no marks */}
              {running.length > 1 && (
                <div aria-hidden {...stylex.props(styles.deckDots)}>
                  {running.map((one, index) => (
                    <span
                      key={one.id}
                      {...stylex.props(styles.deckDot, index === heroIndex && styles.deckDotHere)}
                    />
                  ))}
                </div>
              )}
            </div>
          )
        }
      </AtWidth>
      <AtWidth from={768}>
        {shown !== undefined && (
          // keyed by the batch, so a change of batch is a new card
          // arriving rather than the old one's words swapped in place
          <BatchCard
            key={shown.id}
            row={shown}
            agenda={agendaOf(agendas, shown.id)}
            frame={frame}
            now={now}
            entered={hero.entered}
          />
        )}
      </AtWidth>
    </>
  )
}
