import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { MinusIcon, PlusIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Content } from '../api.ts'
import { Bar, PaperSide } from './Bar.tsx'
import { type Mark, PaperPage } from './PaperPage.tsx'
import { pictureUrl } from './use-paper.ts'
import * as m from '#messages'

// The file as it came in, page under page, with the places on it that are
// spoken of beside it.

const styles = stylex.create({
  stack: {
    display: 'grid',
    boxSizing: 'border-box',
    gridTemplateColumns: 'minmax(0, 1fr)',
    gap: 16,
    minWidth: '100%',
    padding: '18px 22px 40px',
  },
  zoomed: (share: number) => ({ width: `${String(share)}%` }),
  zoom: {
    width: 46,
    fontSize: 13,
    textAlign: 'center',
    color: tokens.surfaceMutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
})

const ZOOMS = [75, 100, 125, 150, 200] as const

/** a page somebody wants to see, said once more each time it is asked for */
export interface Wanted {
  readonly page: number
  readonly turn: number
}

export function Papers({
  charterId,
  content,
  marks,
  wanted,
  keys,
  onPage,
}: {
  readonly charterId: string
  readonly content: Content
  /** what is marked on a page */
  readonly marks: (page: number) => readonly Mark[]
  readonly wanted: Wanted | null
  /** what may be done with the page in sight, beside the zoom */
  readonly keys?: (page: number) => ReactNode
  /** which page is in sight */
  readonly onPage?: (page: number) => void
}) {
  const { edition, pages } = content
  const [at, setAt] = useState(1)
  const [zoom, setZoom] = useState<(typeof ZOOMS)[number]>(100)
  const scroll = useRef<HTMLDivElement | null>(null)
  const see = useCallback(
    (page: number) => {
      setAt(page)
      onPage?.(page)
    },
    [onPage],
  )

  useEffect(() => {
    if (wanted === null) return
    const box = scroll.current
    const page = box?.querySelector<HTMLElement>(`[data-page-no="${String(wanted.page)}"]`)
    if (!box || !page) return
    const down = page.getBoundingClientRect().top - box.getBoundingClientRect().top
    // a place already in sight is left where it is
    const mark = page.querySelector<HTMLElement>('[data-mark]')
    const seen = mark?.getBoundingClientRect()
    const frame = box.getBoundingClientRect()
    if (seen !== undefined && seen.top >= frame.top && seen.bottom <= frame.bottom) return
    const markDown = seen === undefined ? 0 : seen.top - page.getBoundingClientRect().top
    const lead = markDown > frame.height * 0.6 ? markDown - frame.height * 0.3 : 0
    box.scrollTo({ top: box.scrollTop + down + lead - 18, behavior: 'smooth' })
  }, [wanted])

  const step = (by: 1 | -1) => ZOOMS[ZOOMS.indexOf(zoom) + by]
  const [smaller, larger] = [step(-1), step(1)]
  return (
    <PaperSide
      ref={scroll}
      across={zoom > 100}
      onScroll={({ currentTarget: box }) => {
        const middle = box.getBoundingClientRect().top + box.clientHeight * 0.4
        const seen = [...box.querySelectorAll<HTMLElement>('[data-page-no]')].findLast(
          (page) => page.getBoundingClientRect().top <= middle,
        )
        const page = Number(seen?.dataset['pageNo'] ?? 1)
        if (page !== at) see(page)
      }}
      bar={
        <Bar
          work={false}
          title={m.paper_title()}
          note={m.paper_at({ page: at, of: Math.max(pages.length, 1) })}
        >
          {keys?.(at) ?? (
            <>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={m.zoom_out()}
                disabled={smaller === undefined}
                onClick={() => smaller !== undefined && setZoom(smaller)}
              >
                <MinusIcon aria-hidden />
              </Button>
              <span {...stylex.props(styles.zoom)}>{m.zoom_share({ share: zoom / 100 })}</span>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={m.zoom_in()}
                disabled={larger === undefined}
                onClick={() => larger !== undefined && setZoom(larger)}
              >
                <PlusIcon aria-hidden />
              </Button>
            </>
          )}
        </Bar>
      }
    >
      <div {...stylex.props(styles.stack, zoom !== 100 && styles.zoomed(zoom))}>
        {pages.map(({ number, width, height }) => (
          <PaperPage
            key={number}
            number={number}
            width={width}
            height={height}
            src={pictureUrl(
              { charterId, editionId: edition.id },
              number,
              zoom > 100 ? '2400' : '1200',
            )}
            marks={marks(number)}
          />
        ))}
      </div>
    </PaperSide>
  )
}
