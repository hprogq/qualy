import * as stylex from '@stylexjs/stylex'
import { ClockIcon } from 'lucide-react'
import { LayoutGroup, motion, useReducedMotion } from 'motion/react'
import { type ReactNode, useMemo, useState } from 'react'
import { Button } from '@qualy/ui/button'
import { Sift, SiftRow } from '@qualy/ui/reveal'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import { type EntryDto, type ItemDto, recordedOnly } from '../model.ts'
import type { Standing, StructureRow } from '../standing.ts'
import { AddRow } from './AddRow.tsx'
import { ClaimToolbar, type Order } from './ClaimToolbar.tsx'
import { EntryRow } from './EntryRow.tsx'
import { FileKey } from './FileKey.tsx'
import { PaneBadge, PaneHead } from './PaneHead.tsx'
import { Tray } from './Tray.tsx'
import { useLineWords } from './calc.ts'
import { ROOMY_PANE, useWidthOf, type WorkspaceMode } from './layout.ts'
import {
  badgeOf,
  entryLineOf,
  type Filing,
  type Outline,
  type Viewer,
  voidedWithItem,
} from './model.ts'
import { paneStyles } from './pane-styles.ts'
import { useClaimFilter } from './use-claim-filter.ts'
import { useToolbarShape } from './use-toolbar-shape.ts'

// One question, opened: where it sits, what it pays, the way to file into it,
// and every claim under it - filtered, searched and read a page at a time.
//
// Owner and staff read the same pane. What differs is the key in the header:
// the owner's "file one" where filing is open, somebody checking the account
// whatever the server offers them instead.

const PAGE = 20

/** a pane wide enough for the claims' desk shape (ROOMY_PANE), asked of the pane */
const ROOMY_QUERY = '@container item-pane (min-width: 720px)'

const styles = stylex.create({
  root: {
    display: 'flex',
    minHeight: '100%',
    flexGrow: 1,
    flexDirection: 'column',
    // what the two shapes are chosen by before the pane is measured
    containerType: 'inline-size',
    containerName: 'item-pane',
  },
  card: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
    backgroundColor: tokens.background,
  },
  // positioned, so a row on its way out can leave the flow and still be drawn
  rows: {
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    margin: 0,
    padding: 0,
    listStyle: 'none',
  },
  // At a desk every row shares one set of columns, so the chips stand in one
  // line down the list: what a claim is takes the width of the longest one
  // (never more than 560px, cut beyond), where it stands takes all that is
  // left with its chip in the middle - halfway between the words and the
  // figure - and the figure takes the widest of its kind. A chip is never
  // squeezed: the words give way first.
  rowsDesk: {
    display: 'grid',
    gridTemplateColumns: 'fit-content(560px) minmax(max-content, 1fr) auto 14px',
    columnGap: 14,
  },
  rowSeatDesk: {
    display: 'grid',
    gridColumn: '1 / -1',
    gridTemplateColumns: 'subgrid',
  },
  noMatch: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 10,
    paddingInline: 16,
    paddingBlock: 32,
    fontSize: 13.5,
    color: tokens.mutedForeground,
  },
  more: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    paddingBlock: 10,
    fontSize: 12.5,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  // the claims' own inset, by the same measure as their rows: the pane's
  // width, not the window's
  insetRoomy: { paddingInline: 28 },
  insetCompact: { paddingInline: 16 },
  insetByRoom: { paddingInline: { default: 16, [ROOMY_QUERY]: 28 } },
  // the two shapes, while the pane's width is the stylesheet's to answer
  compactOnly: { display: { default: 'contents', [ROOMY_QUERY]: 'none' } },
  roomyOnly: { display: { default: 'none', [ROOMY_QUERY]: 'contents' } },
  note: {
    display: 'flex',
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingInline: 16,
    fontSize: 12.5,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  noteStrong: { fontWeight: 600, color: tokens.surfaceMutedForeground },
})

export function ItemPane({
  viewer,
  mode,
  outline,
  row,
  item,
  entries,
  standing,
  scored,
  filing,
  busy,
  selectedEntryId,
  awaitingMe,
  unreadEntries,
  headerAction,
  onEntry,
  onFile,
  onGoto,
  onRequirements,
}: {
  viewer: Viewer
  mode: WorkspaceMode
  outline: Outline
  row: StructureRow
  item: ItemDto
  /** every claim under it this reader may read, those that ended without counting included */
  entries: readonly EntryDto[]
  standing: Standing | null
  scored: boolean
  /** the owner's way in, as the server and the question allow it */
  filing: Filing | null
  busy: boolean
  selectedEntryId: string
  /** claims whose open round waits on this staff reader's own decision */
  awaitingMe?: ReadonlySet<string>
  /** the owner's claims holding news they have not read */
  unreadEntries?: ReadonlySet<string>
  /** somebody else's key for this question, where the owner's is not the one */
  headerAction?: ReactNode
  onEntry: (entry: EntryDto) => void
  onFile: () => void
  onGoto: (id: string) => void
  /** opens the question's requirements where they are not a column of their own */
  onRequirements: () => void
}) {
  const still = useReducedMotion() === true
  // the toolbar and the rows lay out by the room the pane is given, not by
  // the window: at a desk inside a narrower page the pane is narrow too
  // Until the pane has been measured - in html a server drew, and for the
  // one layout pass before a pane's first paint - it carries both shapes,
  // and a container query on the pane shows the one its width is for.
  const [paneRef, paneWidth] = useWidthOf()
  const measured = paneWidth !== null
  const roomy = measured && paneWidth >= ROOMY_PANE
  const filter = useClaimFilter({ viewer, item, entries, unread: unreadEntries })
  const [search, setSearch] = useState('')
  const [order, setOrder] = useState<Order>('newest')
  const [limit, setLimit] = useState(PAGE)

  const lineWords = useLineWords()
  const lines = useMemo(
    () =>
      new Map(
        entries.map((entry) => [entry.id, entryLineOf(entry, item, standing, lineWords)] as const),
      ),
    [entries, item, standing, lineWords],
  )
  const { row: chipRow, wide, mark } = useToolbarShape({ paneWidth, roomy, filter })
  const needle = search.trim().toLowerCase()
  const filtered = entries
    .filter(filter.test)
    .filter((entry) => needle === '' || (lines.get(entry.id)?.words.includes(needle) ?? false))
    .sort((a, b) => {
      const at = (entry: EntryDto) => Date.parse(lines.get(entry.id)?.at ?? entry.createdAt)
      const newer = at(b) - at(a) || Date.parse(b.createdAt) - Date.parse(a.createdAt)
      return order === 'oldest' ? -newer : newer
    })
  const shown = filtered.slice(0, limit)
  const listed = entries.filter((entry) => entry.status !== 'voided')

  const voided = item.status === 'voided'
  /** the toolbar in one shape or the other: a row, or the narrower one where the filters wrap */
  const toolbarIn = (inRow: boolean) => (
    <ClaimToolbar
      wide={inRow}
      phone={mode === 'phone'}
      // measured only in the shape the pane is in
      row={inRow === wide ? chipRow : undefined}
      mark={mark}
      filter={filter}
      search={search}
      order={order}
      onNarrow={() => setLimit(PAGE)}
      onSearch={setSearch}
      onOrder={setOrder}
    />
  )

  const inset = !measured ? styles.insetByRoom : roomy ? styles.insetRoomy : styles.insetCompact
  /** a part drawn in the shape the pane is in, or in both until it is measured */
  const shaped = (part: (roomy: boolean) => ReactNode) =>
    measured ? (
      part(roomy)
    ) : (
      <>
        <div {...stylex.props(styles.compactOnly)}>{part(false)}</div>
        <div {...stylex.props(styles.roomyOnly)}>{part(true)}</div>
      </>
    )
  const addLabel = (filing?.declared === true ? m.entry_declare : m.entry_new)()
  const mayAdd = filing !== null && filing.mayAdd && entries.length > 0

  return (
    <div
      ref={paneRef}
      {...stylex.props(styles.root)}
      data-testid="item-pane"
      data-item={item.id}
      data-roomy={roomy}
    >
      <PaneHead
        outline={outline}
        row={row}
        item={item}
        scored={scored}
        action={
          headerAction ??
          (filing !== null && filing.mayAdd ? (
            // on a phone the owner's key stands in the bar at the foot, where
            // the thumb is; everything else keeps its seat beside the title.
            // While a stage has shut filing there is no key at all: why is
            // said once, where the next claim would start
            mode === 'phone' || filing.shut ? null : (
              <FileKey filing={filing} busy={busy} onPress={onFile} />
            )
          ) : (
            <PaneBadge word={badgeOf(item, filing)} />
          ))
        }
        onGoto={onGoto}
        onRequirements={onRequirements}
      />

      <div {...stylex.props(styles.card)}>
        {entries.length > 0 && shaped((roomyShape) => toolbarIn(roomyShape && (!measured || wide)))}
        {/* A filter or a search narrows this list in place: rows that leave
            fade out of the way and the rest close up, and a claim that
            arrives fades in where it belongs, so the list reads as the same
            list changing rather than another one replacing it. What follows
            the list moves with it, or the rows closing up would slide over
            it on their way. */}
        <LayoutGroup>
          {shown.length > 0 &&
            shaped((roomyShape) => (
              <ul {...stylex.props(styles.rows, roomyShape && styles.rowsDesk)}>
                <Sift>
                  {shown.map((entry) => (
                    <SiftRow
                      key={entry.id}
                      className={
                        roomyShape ? stylex.props(styles.rowSeatDesk).className : undefined
                      }
                    >
                      <EntryRow
                        entry={entry}
                        line={lines.get(entry.id)!}
                        compact={!roomyShape}
                        selected={entry.id === selectedEntryId}
                        awaitingMe={awaitingMe?.has(entry.id) ?? false}
                        unread={unreadEntries?.has(entry.id) ?? false}
                        withItem={voidedWithItem(entry, item)}
                        onOpen={() => onEntry(entry)}
                      />
                    </SiftRow>
                  ))}
                </Sift>
              </ul>
            ))}
          {/* nothing shown because of a search, as against nothing there to
              show: a question with no claims at all is the only empty one */}
          {entries.length > 0 && filtered.length === 0 && (
            <div {...stylex.props(styles.noMatch)} data-testid="entries-no-match">
              {m.entries_noMatch()}
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  filter.clear()
                  setSearch('')
                }}
              >
                {m.entries_clearFilter()}
              </Button>
            </div>
          )}
          {filtered.length > limit && (
            <Trailing still={still}>
              <div {...stylex.props(styles.more, inset)} data-testid="entries-more">
                <span>{m.entries_shownOf({ shown: shown.length, total: filtered.length })}</span>
                <span {...stylex.props(paneStyles.spacer)} />
                <Button variant="outline" size="sm" onClick={() => setLimit((now) => now + PAGE)}>
                  {m.entries_showMore({ count: Math.min(PAGE, filtered.length - limit) })}
                </Button>
              </div>
            </Trailing>
          )}
          {mayAdd && (
            <Trailing still={still}>
              <AddRow filing={filing} label={addLabel} busy={busy} inset={inset} onFile={onFile} />
            </Trailing>
          )}
          {/* a question the office records, with nothing standing under it
              but a record taken back: what the empty question would have
              said, after the one that ended */}
          {recordedOnly(item) && !voided && entries.length > 0 && filter.live === 0 && (
            <Trailing still={still}>
              <p data-testid="entries-record-pending" {...stylex.props(paneStyles.heldRow, inset)}>
                <ClockIcon aria-hidden {...stylex.props(paneStyles.heldIcon)} />
                {(viewer === 'owner' ? m.entries_recordedHint : m.paper_emptyRecordedHint)()}
              </p>
            </Trailing>
          )}
          {filing !== null && filing.full && listed.length > 0 && (
            <Trailing still={still}>
              <div {...stylex.props(styles.note)} data-testid="entries-full">
                {m.myEntries_addFull()}
                {item.maxEntries !== null && (
                  <b {...stylex.props(styles.noteStrong)}>
                    {listed.length} / {item.maxEntries}
                  </b>
                )}
              </div>
            </Trailing>
          )}
        </LayoutGroup>
        {entries.length === 0 && (
          <Tray
            viewer={viewer}
            keyed={mode !== 'phone'}
            item={item}
            filing={filing}
            busy={busy}
            label={addLabel}
            onFile={onFile}
          />
        )}
      </div>
    </div>
  )
}

/**
 * A row after the claims - the way to start another, why it cannot start,
 * the rest of a long list - moving to its new place in the same beat as the
 * claims closing up above it, where it would otherwise jump there at once
 * and have them slide over it.
 */
function Trailing({ still, children }: { still: boolean; children: ReactNode }) {
  return (
    <motion.div
      layout={still ? false : 'position'}
      // the beat of a sifted row, so the two arrive together
      transition={{ duration: still ? 0 : 0.2, ease: [0.4, 0, 0.2, 1] }}
    >
      {children}
    </motion.div>
  )
}
