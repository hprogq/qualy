import * as stylex from '@stylexjs/stylex'
import { DownloadIcon, PlusIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { FolioHead } from '@qualy/ui/folio'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { type Part, PartKeys, PartStrip } from '../table/PartBar.tsx'
import type { TableMoves } from '../table/use-place.ts'
import type { ColumnWords } from '../table/use-column-words.ts'
import { MissingNumbers } from './MissingNumbers.tsx'
import { isSought } from './reads.ts'
import { RosterSeek } from './RosterSeek.tsx'
import type { RosterGo } from './use-roster-go.ts'
import type { Roster } from './use-roster.ts'
import { wholeName, unitOpen } from './units.ts'
import * as m from '#messages'

// The head of the sheet: which unit's people these are, the field that finds
// one of them, what may be done with the list, and how all of them have got
// on.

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

export function RosterHead({
  work,
  go,
  moves,
  words,
  parts,
  chosen,
  onOpen,
  onExport,
  onAdd,
}: {
  work: Roster
  go: RosterGo
  moves: TableMoves
  words: ColumnWords
  parts: readonly Part[]
  chosen: readonly string[]
  onOpen: (personId: string) => void
  onExport: () => void
  /** none for a reader who adds nobody */
  onAdd: ((numbers?: readonly string[]) => void) | undefined
}) {
  const { place, people } = work
  const changes = place.tab === 'changes'
  const unit = unitOpen(work)
  const page = people.data
  const title = changes ? m.people_changes() : (unit?.name ?? wholeName(work))
  return (
    <FolioHead
      page={m.participantResults_tab()}
      title={title}
      {...(unit === null || unit.above.length === 0 ? {} : { crumb: unit.above.join(' / ') })}
      contentsLabel={m.people_units()}
      ruled={changes}
      tools={
        <>
          <RosterSeek work={work} go={go} moves={moves} onOpen={onOpen} />
          {!changes && (
            <>
              <Button variant="outline" disabled={page === undefined} onClick={onExport}>
                <DownloadIcon aria-hidden />
                {m.records_export()}
              </Button>
              {onAdd !== undefined && (
                <Button onClick={() => onAdd()}>
                  <PlusIcon aria-hidden />
                  {m.roster_addTitle()}
                </Button>
              )}
            </>
          )}
        </>
      }
    >
      {changes ? null : (
        <>
          <div {...stylex.props(styles.line)}>
            {parts.length > 0 && (
              <PartKeys
                label={m.people_byState()}
                parts={parts}
                chosen={chosen}
                onToggle={(state) =>
                  place.tab === 'people'
                    ? moves.toggle('state', state)
                    : go.update(
                        { tab: '', kind: '', f: JSON.stringify({ state: [state] }), page: '' },
                        { history: 'replace' },
                      )
                }
              />
            )}
            <span {...stylex.props(styles.grow)} />
            <MissingNumbers missing={page?.missing ?? []} onAdd={onAdd} />
            {isSought(place) && place.tab === 'people' && page !== undefined && (
              <>
                <span role="status" data-testid="narrowed" {...stylex.props(styles.narrowed)}>
                  {m.queue_narrowed()}{' '}
                  <span {...stylex.props(styles.many)}>{words.count(page.total)}</span>{' '}
                  {m.people_word()}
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
          </div>
          {parts.length > 0 && (
            <div {...stylex.props(styles.strip)}>
              <PartStrip parts={parts} chosen={chosen} />
            </div>
          )}
        </>
      )}
    </FolioHead>
  )
}
