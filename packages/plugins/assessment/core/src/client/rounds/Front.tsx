import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowRightIcon } from 'lucide-react'
import { useComing } from '@qualy/ui/use-coming'
import { PageLink } from '@qualy/web-runtime'
import { useStand } from '../times/stand.ts'
import { Broken } from './Broken.tsx'
import { Counts } from './Counts.tsx'
import { front } from './front.styles.ts'
import { FrontDial } from './FrontDial.tsx'
import { type Round, stagesIn } from './round.ts'
import * as m from '#messages'

// The round in front of the others: how long its stage has left, what it is
// called, how much waits in it, and the one key of the page, which is the way
// in. All of it stands on the middle line of the sheet.

export function Front({ round, hand = false }: { round: Round; hand?: boolean }) {
  const stand = useStand(stagesIn(round), round.status, round.timezone)
  const coming = useComing()
  return (
    <article
      aria-label={round.name}
      data-testid="front-round"
      data-round={round.id}
      data-status={round.status}
      {...stylex.props(front.front, hand && front.frontHand)}
    >
      <FrontDial round={round} stand={stand} hand={hand} />
      <div {...stylex.props(front.words, hand && front.wordsHand)}>
        <h2 title={round.name} {...stylex.props(front.name, hand && front.nameHand, coming(1))}>
          <Broken name={round.name} />
        </h2>
        <Counts round={round} large xstyle={[front.counts, hand && front.countsHand, coming(2)]} />
        <PageLink
          page="assessment/batch"
          params={{ batchId: round.id }}
          data-testid="enter-round"
          {...stylex.props(front.key, hand && front.keyHand, coming(3))}
        >
          {m.rounds_enter()}
          <ArrowRightIcon aria-hidden {...stylex.props(front.arrow)} />
        </PageLink>
      </div>
    </article>
  )
}

/** the same room with nothing of a round in it yet */
export function FrontRoom({ hand = false, children }: { hand?: boolean; children: ReactNode }) {
  return <div {...stylex.props(front.front, hand && front.frontHand)}>{children}</div>
}
