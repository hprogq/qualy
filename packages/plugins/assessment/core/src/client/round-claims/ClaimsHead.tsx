import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowLeftIcon, DownloadIcon } from 'lucide-react'
import { PageLink } from '@qualy/web-runtime'
import { Button } from '@qualy/ui/button'
import { FolioHead } from '@qualy/ui/folio'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { type Part, PartLines } from '@qualy/web-table/part-bar'
import type { TableMoves } from '@qualy/web-table/use-place'
import type { ColumnWords } from '@qualy/web-table/use-column-words'
import { Seek } from './Seek.tsx'
import { type CameFromPage, useCameFrom } from './use-came-from.ts'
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
})

/** the way back to the page somebody came from, as they left it */
function WayBack({ batchId, from }: { batchId: string; from: CameFromPage }) {
  return (
    <PageLink
      page={from.page}
      params={{ batchId }}
      search={from.search}
      data-testid="way-back"
      {...stylex.props(styles.back)}
    >
      <ArrowLeftIcon aria-hidden {...stylex.props(styles.glyph)} />
      {from.word}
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
  /** none while the list is not here yet */
  parts: readonly Part[] | null
  chosen: readonly string[]
  onToggle: (key: string) => void
  /** how many are left where something narrows the list; null where nothing does */
  narrowed: number | null
  onClear: () => void
  onExport: (() => void) | undefined
}) {
  const from = useCameFrom()
  const crumb: ReactNode =
    from === null && path.length === 0 ? undefined : (
      <span {...stylex.props(styles.trail)}>
        {from !== null && <WayBack batchId={work.batch.id} from={from} />}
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
      <PartLines label={barLabel} parts={parts} chosen={chosen} onToggle={onToggle}>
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
      </PartLines>
    </FolioHead>
  )
}
