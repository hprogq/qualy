import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Maximize2Icon, Minimize2Icon, MinusIcon, PlusIcon, XIcon } from 'lucide-react'
import * as commonMessages from '@qualy/web-i18n/messages'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { OtherReader, SameAgain } from './OtherReader.tsx'
import type { Paper } from './papers.ts'
import { PaperView } from './PaperPane.tsx'
import { showPaper } from './show-paper.ts'
import * as m from '#messages'

// Where the papers lie, beside the claim they came with: all of them one
// under the other, at the size the reader set. Another claim of the same
// person opens here as well, in a tab of its own, and what was being read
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
  tabMany: { flexShrink: 0, fontSize: 13, fontWeight: 400, color: tokens.mutedForeground },
  shut: { width: 24, height: 24, flexShrink: 0, marginInlineStart: 3, marginInlineEnd: -6 },
  shutGlyph: { width: 13, height: 13 },
  numbers: {
    display: 'flex',
    minWidth: 0,
    flexShrink: 1,
    gap: 2,
    marginInlineStart: -8,
    overflowX: 'auto',
    scrollbarWidth: 'none',
  },
  number: {
    minWidth: 28,
    height: 30,
    flexShrink: 0,
    paddingInline: 7,
    fontSize: 13,
    fontWeight: 400,
    fontVariantNumeric: 'tabular-nums',
  },
  numberOn: { fontWeight: 600, backgroundColor: tokens.surface, boxShadow: tokens.elevation1 },
  tools: { display: 'flex', flexShrink: 0, alignItems: 'center', marginInlineStart: 'auto' },
  zoom: {
    width: 46,
    flexShrink: 0,
    fontSize: 13,
    textAlign: 'center',
    color: tokens.surfaceMutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  body: { position: 'relative', minHeight: 0, flexGrow: 1, flexShrink: 1, flexBasis: '0%' },
  sheet: {
    position: 'absolute',
    inset: 0,
    overflow: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
  },
  papers: { paddingBlockStart: 14, paddingBlockEnd: 24, paddingInline: 18 },
  away: { visibility: 'hidden' },
  other: { position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column' },
  otherSheet: {
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
  },
  none: { margin: 0, padding: 18, color: tokens.mutedForeground },
})

/** the sizes the papers can be shown at */
const ZOOMS = [0.5, 1, 1.5, 2, 3] as const
export type Zoom = (typeof ZOOMS)[number]

/** how the papers are shown, kept from one claim to the next */
export interface PaperLook {
  readonly zoom: Zoom
  readonly wide: boolean
}

/** which paper is being read: the last whose head has gone past the middle of the pane */
const useReading = (pane: HTMLElement | null, many: number) => {
  const [n, setN] = useState(1)
  useEffect(() => {
    if (pane === null || many < 2) return
    let frame = 0
    const look = () => {
      frame = 0
      const middle = pane.getBoundingClientRect().top + pane.clientHeight / 2
      const past = [...pane.querySelectorAll<HTMLElement>('[data-paper]')].filter(
        (paper) => paper.getBoundingClientRect().top <= middle,
      )
      // at the very end it is the last, however short it is
      const end = pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 2 && pane.scrollTop > 0
      setN(end ? many : Math.max(1, past.length))
    }
    const later = () => {
      if (frame === 0) frame = requestAnimationFrame(look)
    }
    look()
    pane.addEventListener('scroll', later, { passive: true })
    return () => {
      pane.removeEventListener('scroll', later)
      cancelAnimationFrame(frame)
    }
  }, [pane, many])
  return n
}

export function Middle({
  papers,
  other,
  showing,
  look,
  instanceId,
  batchName,
  onShow,
  onShut,
  onLook,
  onSameAgain,
}: {
  papers: readonly Paper[]
  /** the other claim that stands open, and what it is called */
  other: { readonly entryId: string; readonly name: string } | null
  showing: 'papers' | 'other'
  look: PaperLook
  instanceId: string
  batchName: string
  onShow: (showing: 'papers' | 'other') => void
  onShut: () => void
  onLook: (look: PaperLook) => void
  /** where a refusal for being filed twice is on offer */
  onSameAgain: (() => void) | undefined
}) {
  const [pane, setPane] = useState<HTMLDivElement | null>(null)
  const reading = useReading(pane, papers.length)
  const at = ZOOMS.indexOf(look.zoom)
  const zoomTo = (zoom: Zoom | undefined) => zoom !== undefined && onLook({ ...look, zoom })
  // what was in the middle of the pane stays there as the papers grow
  const was = useRef(look.zoom)
  useLayoutEffect(() => {
    if (pane === null || was.current === look.zoom) return
    const by = look.zoom / was.current
    was.current = look.zoom
    pane.scrollTop = (pane.scrollTop + pane.clientHeight / 2) * by - pane.clientHeight / 2
    pane.scrollLeft = (pane.scrollLeft + pane.clientWidth / 2) * by - pane.clientWidth / 2
  }, [pane, look.zoom])
  const onPapers = showing === 'papers' || other === null
  return (
    <div data-testid="bench-middle" {...stylex.props(styles.pane, look.wide && styles.wide)}>
      <div {...stylex.props(styles.bar)}>
        <div role="tablist" aria-label={m.bench_middle()} {...stylex.props(styles.tabs)}>
          <span {...stylex.props(styles.tab, styles.tabFirst, onPapers && styles.tabOn)}>
            <button
              type="button"
              role="tab"
              aria-selected={onPapers}
              onClick={() => onShow('papers')}
              {...stylex.props(styles.tabKey)}
            >
              {m.bench_papers()}
              <span {...stylex.props(styles.tabMany)}>{papers.length}</span>
            </button>
          </span>
          {other !== null && (
            <span {...stylex.props(styles.tab, !onPapers && styles.tabOn)}>
              <button
                type="button"
                role="tab"
                aria-selected={!onPapers}
                title={other.name}
                onClick={() => onShow('other')}
                {...stylex.props(styles.tabKey)}
              >
                <span {...stylex.props(styles.tabName)}>{other.name}</span>
              </button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={m.bench_shutOther({ name: other.name })}
                title={commonMessages.action_close()}
                onClick={onShut}
                className={stylex.props(styles.shut).className}
              >
                <XIcon aria-hidden {...stylex.props(styles.shutGlyph)} />
              </Button>
            </span>
          )}
        </div>
        {onPapers && papers.length > 1 && (
          <div {...stylex.props(styles.numbers)}>
            {papers.map(({ n }) => (
              <Button
                key={n}
                variant="ghost"
                aria-label={m.bench_toPaper({ n })}
                aria-current={n === reading || undefined}
                onClick={() => showPaper(n)}
                className={stylex.props(styles.number, n === reading && styles.numberOn).className}
              >
                {n}
              </Button>
            ))}
          </div>
        )}
        <div {...stylex.props(styles.tools)}>
          {onPapers && papers.length > 0 && (
            <>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={m.bench_zoomOut()}
                title={m.bench_zoomOut()}
                disabled={at === 0}
                onClick={() => zoomTo(ZOOMS[at - 1])}
              >
                <MinusIcon aria-hidden />
              </Button>
              <span role="status" {...stylex.props(styles.zoom)}>
                {m.bench_zoomed({ percent: look.zoom * 100 })}
              </span>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={m.bench_zoomIn()}
                title={m.bench_zoomIn()}
                disabled={at === ZOOMS.length - 1}
                onClick={() => zoomTo(ZOOMS[at + 1])}
              >
                <PlusIcon aria-hidden />
              </Button>
            </>
          )}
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
              zoom={look.zoom}
              added={paper.added}
            />
          ))}
          {papers.length === 0 && <p {...stylex.props(styles.none)}>{m.bench_noFiles()}</p>}
        </div>
        {other !== null && (
          <div
            role="region"
            aria-label={other.name}
            inert={onPapers}
            {...stylex.props(styles.other, onPapers && styles.away)}
          >
            <div key={other.entryId} {...stylex.props(styles.otherSheet)}>
              <OtherReader instanceId={instanceId} entryId={other.entryId} batchName={batchName} />
            </div>
            {onSameAgain !== undefined && <SameAgain onRefuse={onSameAgain} />}
          </div>
        )}
      </div>
    </div>
  )
}
