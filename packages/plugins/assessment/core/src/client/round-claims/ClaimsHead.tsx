import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowLeftIcon, DownloadIcon } from 'lucide-react'
import { PageLink, usePageQueryState } from '@qualy/web-runtime'
import { Button } from '@qualy/ui/button'
import { FolioHead } from '@qualy/ui/folio'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { type Part, PartKeys, PartStrip } from '../table/PartBar.tsx'
import type { TableMoves } from '../table/use-place.ts'
import type { ColumnWords } from '../table/use-column-words.ts'
import { CAME_FROM, type CameFrom } from './reads.ts'
import { Seek } from './Seek.tsx'
import type { ClaimsGo } from './use-claims-go.ts'
import type { RoundClaims } from './use-round-claims.ts'
import * as m from '#messages'

// The head of the sheet: which claims these are and the way back to where
// somebody came from, the field that finds one, the key that takes a copy of
// them, and how all of them stand.

const styles = stylex.create({
  trail: { display: 'inline-flex', minWidth: 0, maxWidth: '100%', alignItems: 'center', gap: 10 },
  back: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 5,
    marginInlineStart: -4,
    paddingInline: 4,
    borderRadius: 5,
    color: tokens.foreground,
    textDecorationLine: { default: 'none', ':hover': 'underline' },
    textUnderlineOffset: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  glyph: { width: 14, height: 14 },
  path: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' },
  line: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 6,
    rowGap: 4,
    minHeight: 28,
  },
  grow: { flexGrow: 1 },
  narrowed: { fontSize: 13, color: tokens.surfaceMutedForeground },
  many: { fontWeight: 600, color: tokens.foreground, fontVariantNumeric: 'tabular-nums' },
  clear: {
    height: 28,
    marginInlineEnd: -8,
    paddingInline: 8,
    fontSize: 13,
    fontWeight: 400,
    color: tokens.surfaceMutedForeground,
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 25%, transparent)`,
    textUnderlineOffset: 4,
  },
  strip: { marginBlockStart: 8, marginBlockEnd: 4 },
})

const LED_FROM: Readonly<
  Record<CameFrom, { readonly page: `${string}/${string}`; readonly word: () => string }>
> = {
  roster: { page: 'assessment/batch-results', word: () => m.records_backToRoster() },
  statistics: { page: 'assessment/batch-statistics', word: () => m.records_backToStatistics() },
}

/**
 * The way back to the page somebody came from, as they left it: what it was
 * narrowed to and where they were in it came along in the address.
 */
export function WayBack({ batchId }: { batchId: string }) {
  const [from] = usePageQueryState('from')
  const [left] = usePageQueryState('back')
  const came = CAME_FROM.find((one) => one === from)
  if (came === undefined) return null
  const { page, word } = LED_FROM[came]
  return (
    <PageLink
      page={page}
      params={{ batchId }}
      search={Object.fromEntries(new URLSearchParams(left))}
      data-testid="way-back"
      {...stylex.props(styles.back)}
    >
      <ArrowLeftIcon aria-hidden {...stylex.props(styles.glyph)} />
      {word()}
    </PageLink>
  )
}

export function ClaimsHead({
  work,
  go,
  moves,
  words,
  title,
  path,
  barLabel,
  parts,
  chosen,
  onToggle,
  narrowed,
  onClear,
  onExport,
}: {
  work: RoundClaims
  go: ClaimsGo
  moves: TableMoves
  words: ColumnWords
  title: string
  /** the groups the question stands in, outermost first */
  path: readonly string[]
  /** what the keys narrow the list by, for whoever hears them */
  barLabel: string
  parts: readonly Part[]
  chosen: readonly string[]
  onToggle: (key: string) => void
  /** how many are left where something narrows the list; null where nothing does */
  narrowed: number | null
  onClear: () => void
  onExport: (() => void) | undefined
}) {
  const [from] = usePageQueryState('from')
  const crumb: ReactNode =
    from === '' && path.length === 0 ? undefined : (
      <span {...stylex.props(styles.trail)}>
        <WayBack batchId={work.batch.id} />
        {path.length > 0 && <span {...stylex.props(styles.path)}>{path.join(' / ')}</span>}
      </span>
    )
  return (
    <FolioHead
      page={m.records_tab()}
      title={title}
      {...(crumb === undefined ? {} : { crumb })}
      contentsLabel={m.records_contents()}
      tools={
        <>
          <Seek work={work} go={go} moves={moves} />
          <Button variant="outline" disabled={onExport === undefined} onClick={onExport}>
            <DownloadIcon aria-hidden />
            {m.records_export()}
          </Button>
        </>
      }
    >
      <div {...stylex.props(styles.line)}>
        <PartKeys label={barLabel} parts={parts} chosen={chosen} onToggle={onToggle} />
        <span {...stylex.props(styles.grow)} />
        {narrowed !== null && (
          <>
            <span role="status" data-testid="narrowed" {...stylex.props(styles.narrowed)}>
              {m.queue_narrowed()}{' '}
              <span {...stylex.props(styles.many)}>{words.count(narrowed)}</span>{' '}
              {m.records_unitWord()}
            </span>
            <Button
              variant="ghost"
              onClick={onClear}
              className={stylex.props(styles.clear).className}
            >
              {m.queue_clear()}
            </Button>
          </>
        )}
      </div>
      <div {...stylex.props(styles.strip)}>
        <PartStrip parts={parts} chosen={chosen} />
      </div>
    </FolioHead>
  )
}
