import * as stylex from '@stylexjs/stylex'
import { DownloadIcon, PlusIcon, UploadIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { FolioHead } from '@qualy/ui/folio'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { pathOf } from '../claims/model.ts'
import { type Part, PartKeys, PartStrip } from '../table/PartBar.tsx'
import type { ColumnWords } from '../table/use-column-words.ts'
import type { TableMoves } from '../table/use-place.ts'
import { Deadline } from './Deadline.tsx'
import type { OfficeDeed } from './deeds.ts'
import { OfficeSeek } from './OfficeSeek.tsx'
import { sheetTitle } from './head-words.ts'
import type { OfficeGo } from './use-office-go.ts'
import type { Office } from './use-office.ts'
import * as m from '#messages'

// The head of the sheet: which question's records these are, the field that
// finds one, what may be done here, until when, and how all of them stand.

const styles = stylex.create({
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
    marginInlineEnd: 10,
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

export function OfficeHead({
  work,
  go,
  moves,
  words,
  parts,
  chosen,
  onToggle,
  narrowed,
  onExport,
  onDeed,
}: {
  work: Office
  go: OfficeGo
  moves: TableMoves
  words: ColumnWords
  parts: readonly Part[]
  chosen: readonly string[]
  onToggle: (state: string) => void
  /** how many are left where something narrows the list; null where nothing does */
  narrowed: number | null
  onExport: (() => void) | undefined
  onDeed: (deed: OfficeDeed) => void
}) {
  const { place, item, groups, may } = work
  const acts = place.view === 'acts'
  const path = item === undefined ? [] : pathOf(item, groups)
  return (
    <FolioHead
      page={m.record_tab()}
      title={sheetTitle(work)}
      {...(path.length === 0 ? {} : { crumb: path.join(' / ') })}
      contentsLabel={m.office_contents()}
      ruled={acts}
      tools={
        <>
          <OfficeSeek work={work} go={go} moves={moves} />
          {!acts && (
            <Button variant="outline" disabled={onExport === undefined} onClick={onExport}>
              <DownloadIcon aria-hidden />
              {m.records_export()}
            </Button>
          )}
          {!acts && may && (
            <>
              <Button
                variant="outline"
                onClick={() => onDeed({ kind: 'import', itemId: place.itemId })}
              >
                <UploadIcon aria-hidden />
                {m.office_import()}
              </Button>
              <Button onClick={() => onDeed({ kind: 'record', itemId: place.itemId, people: [] })}>
                <PlusIcon aria-hidden />
                {m.office_record()}
              </Button>
            </>
          )}
        </>
      }
    >
      {acts ? null : (
        <>
          <div {...stylex.props(styles.line)}>
            {parts.length > 0 && (
              <PartKeys
                label={m.office_byState()}
                parts={parts}
                chosen={chosen}
                onToggle={onToggle}
              />
            )}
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
                  onClick={go.clear}
                  className={stylex.props(styles.clear).className}
                >
                  {m.queue_clear()}
                </Button>
              </>
            )}
            <Deadline work={work} />
          </div>
          <div {...stylex.props(styles.strip)}>
            <PartStrip parts={parts} chosen={chosen} />
          </div>
        </>
      )}
    </FolioHead>
  )
}
