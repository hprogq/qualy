import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon, PlusIcon, SearchIcon } from 'lucide-react'
import { InLevel, FolioKey } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { Bone } from '@qualy/ui/outline'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useComing } from '@qualy/ui/use-coming'
import { usePageTitle } from '@qualy/web-runtime'
import { Front } from './Front.tsx'
import { Groups, GroupsOutline } from './Groups.tsx'
import {
  answered,
  type FrontRounds,
  inFrontOf,
  manyOf,
  othersThan,
  type Round,
  type Search,
} from './round.ts'
import { RoundTimes } from './RoundTimes.tsx'
import { SeekRounds } from './SeekRounds.tsx'
import type { Drawn } from './view.ts'
import * as m from '#messages'

// The page on a phone: the same things on the middle line, one under another,
// going by as one. Its stages are a line that opens the whole of them, and
// the others come after it in the groups they have at a desk.

const styles = stylex.create({
  page: { position: 'relative', display: 'flex', flexDirection: 'column', paddingBlockEnd: 20 },
  // the circles of the ring go out behind the name of the page as well
  head: {
    position: 'relative',
    zIndex: 1,
    display: 'flex',
    minHeight: 44,
    alignItems: 'center',
    paddingInlineStart: 18,
    paddingInlineEnd: 7,
  },
  title: {
    flexGrow: 1,
    margin: 0,
    fontSize: 21,
    lineHeight: '30px',
    fontWeight: 600,
    letterSpacing: '-0.016em',
  },
  seek: { paddingBlock: '6px 10px', paddingInline: 18 },
  first: { position: 'relative', overflowX: 'clip' },
  stages: {
    display: 'flex',
    boxSizing: 'border-box',
    width: `calc(100% - 2 * ${layout.pageGutter})`,
    minHeight: 54,
    alignItems: 'center',
    gap: 12,
    marginInline: layout.pageGutter,
    padding: 0,
    borderWidth: 0,
    borderBlockStartWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.divider,
    fontFamily: 'inherit',
    fontSize: 15,
    lineHeight: '22px',
    fontWeight: 500,
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  stagesWait: { cursor: 'default' },
  pieces: { display: 'flex', flexShrink: 0, gap: 3.5 },
  piece: { width: 6, height: 13, borderRadius: 1.5 },
  // of very many stages the pieces give way, and the words tell how many there are
  pieceThin: { width: 3 },
  over: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 32%, transparent)` },
  now: { backgroundColor: tokens.foreground },
  ahead: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 15%, transparent)` },
  words: { minWidth: 0, flexGrow: 1 },
  on: { width: 16, height: 16, flexShrink: 0, color: tokens.mutedForeground },
  others: {
    display: 'flex',
    flexDirection: 'column',
    paddingInline: layout.pageGutter,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  found: { borderBlockStartWidth: 0 },
})

const TONE = { ended: styles.over, current: styles.now, future: styles.ahead } as const

/** as many stages as have a piece of the usual width */
const WIDE_PIECES = 10

function Stages({ round }: { round: Round }) {
  const { timeline } = round
  const coming = useComing()
  if (timeline.length === 0) return null
  const here = timeline.findIndex(({ status }) => status === 'current')
  return (
    <RoundTimes round={round}>
      {(key) => (
        <button type="button" {...key} {...stylex.props(styles.stages, coming(4))}>
          <span aria-hidden {...stylex.props(styles.pieces)}>
            {timeline.slice(0, 24).map((stage) => (
              <i
                key={stage.phaseId}
                {...stylex.props(
                  styles.piece,
                  timeline.length > WIDE_PIECES && styles.pieceThin,
                  TONE[stage.status],
                )}
              />
            ))}
          </span>
          <span {...stylex.props(styles.words)}>
            {here === -1
              ? m.times_aboutCount({ count: timeline.length })
              : m.times_place({ index: here + 1, count: timeline.length })}
          </span>
          <ChevronRightIcon aria-hidden {...stylex.props(styles.on)} />
        </button>
      )}
    </RoundTimes>
  )
}

export function HandHead({
  seeking,
  onSeeking,
  onNew,
}: {
  /** missing where there is nothing to look among */
  seeking?: boolean | undefined
  onSeeking?: (() => void) | undefined
  onNew?: (() => void) | undefined
}) {
  const title = usePageTitle(m.batch_title())
  return (
    <header {...stylex.props(styles.head)}>
      <h1 ref={title} {...stylex.props(styles.title)}>
        {m.batch_title()}
      </h1>
      <InLevel value>
        {onSeeking !== undefined && (
          <FolioKey
            icon={SearchIcon}
            label={m.batch_search()}
            aria-pressed={seeking === true}
            onClick={onSeeking}
          />
        )}
        {onNew !== undefined && (
          <FolioKey icon={PlusIcon} label={m.batch_new()} data-testid="new-round" onClick={onNew} />
        )}
      </InLevel>
    </header>
  )
}

export function RoundsHand({
  rounds,
  search,
  onNew,
  empty,
}: {
  rounds: FrontRounds
  search: Search
  onNew?: (() => void) | undefined
  empty: ReactNode
}) {
  const { sought, found, failed, onSeek } = search
  const [asked, setAsked] = useState(false)
  const inFront = inFrontOf(rounds)
  const others = inFront === undefined ? undefined : othersThan(inFront, rounds)
  const many = others === undefined ? 0 : manyOf(others)
  const seeking = many > 0 && (asked || sought !== '')
  const head = (
    <HandHead
      seeking={seeking}
      onSeeking={
        many === 0
          ? undefined
          : () => {
              setAsked(!seeking)
              if (seeking) onSeek('')
            }
      }
      onNew={onNew}
    />
  )
  if (inFront === undefined || others === undefined) {
    return (
      <div {...stylex.props(styles.page)}>
        {head}
        {empty}
      </div>
    )
  }
  return (
    <div data-testid="rounds-hand" {...stylex.props(styles.page)}>
      {head}
      {seeking && (
        <div {...stylex.props(styles.seek)}>
          <SeekRounds whole autoFocus={asked} sought={sought} onSeek={onSeek} />
        </div>
      )}
      {seeking && answered(search) ? (
        found === undefined ? (
          failed
        ) : manyOf(found) === 0 ? (
          <Nothing
            state="narrowed"
            title={m.batch_emptySearch()}
            says={m.batch_emptySearchHint()}
          />
        ) : (
          <div {...stylex.props(styles.others, styles.found)}>
            <Groups others={found} sought={sought} found hand />
          </div>
        )
      ) : (
        <>
          <div {...stylex.props(styles.first)}>
            <Front round={inFront} hand />
            <Stages round={inFront} />
          </div>
          {many > 0 && (
            <div {...stylex.props(styles.others)}>
              <Groups others={others} frontEnded={inFront.status === 'archived'} hand />
            </div>
          )}
        </>
      )}
    </div>
  )
}

const nothing = () => undefined

/** the same before any of the rounds is known, laid out as it was the last time */
export function HandOutline({
  drawn: { beside, creates },
  children,
}: {
  drawn: Drawn
  /** what stands for the round in front */
  children: ReactNode
}) {
  return (
    <div {...stylex.props(styles.page)}>
      <HandHead
        seeking={false}
        onSeeking={beside === 0 ? undefined : nothing}
        onNew={creates ? nothing : undefined}
      />
      <div {...stylex.props(styles.first)}>
        {children}
        <div {...stylex.props(styles.stages, styles.stagesWait)}>
          <Bone w={168} h={13} />
        </div>
      </div>
      {beside !== 0 && (
        <div {...stylex.props(styles.others)}>
          <GroupsOutline hand {...(beside === 'side' ? {} : { few: beside })} />
        </div>
      )}
    </div>
  )
}
