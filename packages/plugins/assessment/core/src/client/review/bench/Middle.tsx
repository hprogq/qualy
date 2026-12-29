import { useEffect, useId, useLayoutEffect, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Maximize2Icon, Minimize2Icon, XIcon } from 'lucide-react'
import * as commonMessages from '@qualy/web-i18n/messages'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { ReviewPiece } from '../../../surfaces.ts'
import { OpenPiece } from './OpenPiece.tsx'
import { OtherClaim, SameAgain } from './OtherClaim.tsx'
import type { ReviewDto } from '../dto.ts'
import type { Lit } from './lit.ts'
import type { PaperZoom } from './paper-zoom.ts'
import { PaperNumbers } from './PaperNumbers.tsx'
import type { Paper } from './papers.ts'
import { PaperView } from './PaperPane.tsx'
import { PAPER_ASKED, showPaper } from './show-paper.ts'
import type { OpenClaim } from './use-claim.ts'
import { ZoomKeys } from './ZoomKeys.tsx'
import * as m from '#messages'

// Where the papers lie, beside the claim they came with: all of them one
// under the other, at the size the reader set. Another claim of the same
// person opens here as well, and so does what the claim is judged by where it
// has to be read at length, each in a tab of its own; what was being read
// stays where it was.

const styles = stylex.create({
  pane: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
    borderInlineStartWidth: 1,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.divider,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 5%, ${tokens.background})`,
  },
  // over the claim and the rules, for a paper that has to be read closely
  wide: { position: 'absolute', inset: 0, zIndex: 5, borderInlineStartWidth: 0 },
  bar: {
    display: 'flex',
    boxSizing: 'border-box',
    height: 46,
    flexShrink: 0,
    alignItems: 'center',
    gap: 20,
    paddingInlineStart: 18,
    paddingInlineEnd: 10,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  // it is known by its name and by what it owns, and takes no room
  list: { position: 'absolute' },
  tabs: { display: 'flex', minWidth: 0, height: 46, flexShrink: 1, gap: 20 },
  tab: {
    display: 'flex',
    minWidth: 0,
    height: 46,
    flexShrink: 1,
    alignItems: 'center',
    color: tokens.surfaceMutedForeground,
  },
  tabFirst: { flexShrink: 0 },
  tabOn: {
    fontWeight: 600,
    color: tokens.foreground,
    boxShadow: `inset 0 -2px 0 ${tokens.foreground}`,
  },
  tabKey: {
    display: 'flex',
    minWidth: 0,
    height: 44,
    alignItems: 'center',
    gap: 7,
    padding: 0,
    borderRadius: 6,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  tabName: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  shut: { width: 24, height: 24, flexShrink: 0, marginInlineStart: 3, marginInlineEnd: -6 },
  shutGlyph: { width: 13, height: 13 },
  tools: { display: 'flex', flexShrink: 0, alignItems: 'center', marginInlineStart: 'auto' },
  body: { position: 'relative', minHeight: 0, flexGrow: 1, flexShrink: 1, flexBasis: '0%' },
  sheet: {
    position: 'absolute',
    inset: 0,
    overflow: 'auto',
    overscrollBehavior: 'contain',
    // two fingers on the glass are the papers' own to hear
    touchAction: 'pan-x pan-y',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
  },
  papers: { paddingBlockStart: 14, paddingBlockEnd: 24, paddingInline: 18 },
  away: { visibility: 'hidden' },
  // what is opened there keeps its own head, and scrolls under it
  piece: { position: 'absolute', inset: 0, display: 'flex', minHeight: 0, flexDirection: 'column' },
  other: { position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column' },
  none: { margin: 0, padding: 18, color: tokens.mutedForeground },
})

/** which of its tabs is in front: the papers, another claim, or a piece by its key */
export type Showing = 'papers' | 'other' | { readonly piece: string }

/** how the papers are shown, kept from one claim to the next */
export interface PaperLook {
  /** they have the whole of the bench */
  readonly wide: boolean
}

/** a paper is at the top of the pane once its head is this near to it */
const AT_THE_TOP = 24

/**
 * Which paper is being read. The first at the start of them and the last at
 * their end, however short they are: in between it is the last whose head has
 * gone past a line that goes down the pane as the papers go up. One that was
 * asked for by its number stays the one until the reader moves on.
 */
const useReading = (pane: HTMLElement | null, many: number) => {
  const [n, setN] = useState(1)
  useEffect(() => {
    if (pane === null || many < 2) return
    let frame = 0
    let asked: number | null = null
    const look = () => {
      frame = 0
      if (asked !== null) return setN(asked)
      const left = pane.scrollHeight - pane.clientHeight
      const gone = left <= 0 ? 0 : Math.min(1, pane.scrollTop / left)
      const line = pane.getBoundingClientRect().top + Math.max(AT_THE_TOP, gone * pane.clientHeight)
      const past = [...pane.querySelectorAll<HTMLElement>('[data-paper]')].filter(
        (paper) => paper.getBoundingClientRect().top <= line,
      )
      setN(Math.max(1, past.length))
    }
    const later = () => {
      if (frame === 0) frame = requestAnimationFrame(look)
    }
    const choose = ({ detail }: CustomEvent<number>) => {
      asked = detail
      later()
    }
    const moves = () => {
      asked = null
    }
    look()
    pane.addEventListener('scroll', later, { passive: true })
    pane.addEventListener(PAPER_ASKED, choose as EventListener)
    // before the number that is pressed next is heard as one that was asked for
    for (const way of ['wheel', 'pointerdown', 'keydown'] as const)
      window.addEventListener(way, moves, { capture: true, passive: true })
    return () => {
      pane.removeEventListener('scroll', later)
      pane.removeEventListener(PAPER_ASKED, choose as EventListener)
      for (const way of ['wheel', 'pointerdown', 'keydown'] as const)
        window.removeEventListener(way, moves, { capture: true })
      cancelAnimationFrame(frame)
    }
  }, [pane, many])
  return n
}

/** a tab beside the papers', and the key that takes it away */
function Tab({
  id,
  name,
  on,
  shutName,
  onPick,
  onShut,
}: {
  id: string
  name: string
  on: boolean
  shutName: string
  onPick: () => void
  onShut: () => void
}) {
  return (
    <span {...stylex.props(styles.tab, on && styles.tabOn)}>
      <button
        id={id}
        type="button"
        role="tab"
        aria-selected={on}
        title={name}
        onClick={onPick}
        {...stylex.props(styles.tabKey)}
      >
        <span {...stylex.props(styles.tabName)}>{name}</span>
      </button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={shutName}
        title={commonMessages.action_close()}
        onClick={onShut}
        className={stylex.props(styles.shut).className}
      >
        <XIcon aria-hidden {...stylex.props(styles.shutGlyph)} />
      </Button>
    </span>
  )
}

export function Middle({
  papers,
  lit,
  other,
  review,
  worth,
  pieces,
  showing,
  look,
  zoom,
  batchName,
  onShow,
  onShut,
  onShutPiece,
  onLook,
  onSameAgain,
  onRead,
}: {
  papers: readonly Paper[]
  /** places in them that stand out */
  lit: Lit
  /** the other claim that stands open, and what it is called */
  other: OpenClaim['other']
  /** the claim that is judged, and what it comes to as it is determined now */
  review: ReviewDto
  worth: string
  /** and whatever of what the claim is judged by was opened, in the order it was */
  pieces: readonly ReviewPiece[]
  showing: Showing
  look: PaperLook
  zoom: PaperZoom
  /** the round it is in */
  batchName: string
  onShow: (showing: Showing) => void
  onShut: () => void
  onShutPiece: (key: string) => void
  onLook: (look: PaperLook) => void
  /** where a refusal for being filed twice is on offer */
  onSameAgain: (() => void) | undefined
  /** told which paper is being read, as they go by; null while another claim is */
  onRead: (n: number | null) => void
}) {
  const own = useId()
  const [pane, setPane] = useState<HTMLDivElement | null>(null)
  const [piecePane, setPiecePane] = useState<HTMLDivElement | null>(null)
  const reading = useReading(pane, papers.length)
  const front =
    typeof showing === 'string' ? undefined : pieces.find(({ key }) => key === showing.piece)
  const onOther = showing === 'other' && other !== null
  const onPapers = front === undefined && !onOther
  // before it is painted: it has the size the claim before it was read at
  const sized = front?.sized === true ? piecePane : pane
  useLayoutEffect(() => (sized === null ? undefined : zoom.attach(sized)), [sized, zoom])
  const read = onPapers ? reading : null
  useEffect(() => onRead(read), [read, onRead])
  return (
    <div data-testid="bench-middle" {...stylex.props(styles.pane, look.wide && styles.wide)}>
      <div {...stylex.props(styles.bar)}>
        <div {...stylex.props(styles.tabs)}>
          {/* a list of tabs has nothing else in it, and these have a key each that shuts them */}
          <span
            role="tablist"
            aria-label={m.bench_middle()}
            aria-owns={[
              'papers',
              ...(other === null ? [] : ['other']),
              ...pieces.map(({ key }) => `piece-${key}`),
            ]
              .map((tab) => `${own}-${tab}`)
              .join(' ')}
            {...stylex.props(styles.list)}
          />
          <span {...stylex.props(styles.tab, styles.tabFirst, onPapers && styles.tabOn)}>
            <button
              id={`${own}-papers`}
              type="button"
              role="tab"
              aria-selected={onPapers}
              onClick={() => onShow('papers')}
              {...stylex.props(styles.tabKey)}
            >
              {m.bench_papers()}
            </button>
          </span>
          {other !== null && (
            <Tab
              id={`${own}-other`}
              name={other.name}
              on={onOther}
              shutName={m.bench_shutOther({ name: other.name })}
              onPick={() => onShow('other')}
              onShut={onShut}
            />
          )}
          {pieces.map(({ key, name }) => (
            <Tab
              key={key}
              id={`${own}-piece-${key}`}
              name={name}
              on={front?.key === key}
              shutName={m.bench_shutOther({ name })}
              onPick={() => onShow({ piece: key })}
              onShut={() => onShutPiece(key)}
            />
          ))}
        </div>
        {onPapers && papers.length > 1 && <PaperNumbers papers={papers} reading={reading} />}
        <div {...stylex.props(styles.tools)}>
          {(front?.sized === true || (onPapers && papers.length > 0)) && <ZoomKeys zoom={zoom} />}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={(look.wide ? m.bench_narrow : m.bench_wide)()}
            title={m.bench_withKey({
              name: (look.wide ? m.bench_narrow : m.bench_wide)(),
              key: 'F',
            })}
            aria-pressed={look.wide}
            onClick={() => onLook({ ...look, wide: !look.wide })}
          >
            {look.wide ? <Minimize2Icon aria-hidden /> : <Maximize2Icon aria-hidden />}
          </Button>
        </div>
      </div>
      <div {...stylex.props(styles.body)}>
        <div
          ref={setPane}
          data-papers=""
          role="region"
          aria-label={m.bench_papers()}
          inert={!onPapers}
          {...stylex.props(styles.sheet, styles.papers, !onPapers && styles.away)}
        >
          {papers.map((paper) => (
            <PaperView
              key={paper.id}
              id={paper.id}
              n={paper.n}
              numbered={papers.length > 1}
              of={paper.of}
              added={paper.added}
              lit={lit.get(paper.id) ?? []}
            />
          ))}
          {papers.length === 0 && <p {...stylex.props(styles.none)}>{m.bench_noFiles()}</p>}
        </div>
        {other !== null && (
          <div
            role="region"
            aria-label={other.name}
            inert={!onOther}
            {...stylex.props(styles.other, !onOther && styles.away)}
          >
            <OtherClaim
              key={other.claim.entryId}
              {...other}
              review={review}
              batchName={batchName}
              worth={worth}
              papers={papers}
              onOwnPaper={(n) => {
                onShow('papers')
                showPaper(n)
              }}
            />
            {onSameAgain !== undefined && <SameAgain onRefuse={onSameAgain} />}
          </div>
        )}
        {pieces.map(({ key, name, sized: grows }) => (
          <div
            key={key}
            ref={front?.key === key && grows === true ? setPiecePane : undefined}
            role="region"
            aria-label={name}
            data-testid="bench-piece"
            inert={front?.key !== key}
            {...stylex.props(styles.piece, front?.key !== key && styles.away)}
          >
            <OpenPiece review={review} piece={key} />
          </div>
        ))}
      </div>
    </div>
  )
}
