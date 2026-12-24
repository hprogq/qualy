import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLocale } from '@qualy/web-i18n'
import * as m from '#messages'
import { useBatchZone } from '../../batch/zone.ts'
import { EntryStanding } from '../../entry/EntryStanding.tsx'
import type { EntryDto } from '../../entry/model.ts'
import { LineParts } from '../../entry/workspace/LineText.tsx'
import type { LedgerAct, LedgerLineView } from '../ledger.ts'
import { ledgerStyles } from './styles.ts'
import { dayOf, two, UNCOUNTED } from './words.ts'

// One claim behind a question's amount, with whatever happened to it last.

const styles = stylex.create({
  // one claim: a row of the columns above
  line: {
    display: 'grid',
    gridColumn: '1 / -1',
    gridTemplateColumns: 'subgrid',
    alignItems: 'center',
    rowGap: 4,
    minHeight: 34,
    paddingBlock: 8,
    paddingInline: 12,
    borderWidth: 0,
    borderTopWidth: { default: 1, ':first-child': 0 },
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
    backgroundColor: 'transparent',
    textAlign: 'start',
    fontSize: 12.5,
    color: 'inherit',
  },
  // what happened to it takes a line of its own; where it stands takes one
  // on a phone even when nothing else does
  lineTwoRows: { gridTemplateRows: 'auto auto' },
  lineTwoRowsNarrow: { gridTemplateRows: { default: 'auto', [breakpoints.phone]: 'auto auto' } },
  lineFirst: {
    gridColumn: '1',
    gridRow: '1',
    display: 'flex',
    minWidth: 0,
    flexWrap: { default: 'nowrap', [breakpoints.phone]: 'wrap' },
    alignItems: 'baseline',
    columnGap: 8,
    rowGap: 2,
  },
  // nothing to say of where it stands: the words take its column too
  lineWide: { gridColumn: { default: '1 / 3', [breakpoints.phone]: '1' } },
  lineLead: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    fontWeight: 500,
    color: tokens.foreground,
  },
  lineSub: {
    flexShrink: 1,
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  // where it stands and what last happened to it: at a desk each goes to its
  // own column; on a phone they are one line that wraps, standing first
  lineMeta: {
    display: { default: 'contents', [breakpoints.phone]: 'flex' },
    gridColumn: '1',
    gridRow: '2',
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 8,
    rowGap: 4,
  },
  lineChip: {
    gridColumn: '2',
    gridRow: '1 / -1',
    justifySelf: 'start',
    display: 'flex',
    minWidth: 0,
    maxWidth: '100%',
    // past the very narrowest screen a chip is cut rather than let over the figure
    overflow: 'hidden',
    borderRadius: 6,
  },
  // what last happened, the files, and a reviewer's words, on one line at a
  // desk; on a phone the words take a line of their own
  lineSecond: {
    gridColumn: '1',
    gridRow: '2',
    display: { default: 'flex', [breakpoints.phone]: 'contents' },
    minWidth: 0,
    flexWrap: 'nowrap',
    alignItems: 'center',
    columnGap: 8,
    rowGap: 4,
    fontSize: 11.5,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  lineFacts: {
    display: 'flex',
    flexShrink: 0,
    maxWidth: '100%',
    minWidth: 0,
    alignItems: 'center',
    gap: 8,
  },
  lineKeep: {
    flexShrink: { default: 0, [breakpoints.phone]: 1 },
    minWidth: 0,
    maxWidth: '100%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  lineRule: { width: 1, height: 10, flexShrink: 0, backgroundColor: tokens.border },
  lineRuleWide: { display: { default: 'block', [breakpoints.phone]: 'none' } },
  lineNote: {
    display: { default: 'block', [breakpoints.phone]: '-webkit-box' },
    flexBasis: { default: 'auto', [breakpoints.phone]: '100%' },
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: { default: 'nowrap', [breakpoints.phone]: 'normal' },
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 2,
    lineHeight: 1.5,
  },
  lineNoteWaits: { color: tokens.warningForeground },
  lineFigure: {
    gridColumn: { default: '3', [breakpoints.phone]: '2' },
    gridRow: '1 / -1',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-end',
    gap: 2,
  },
  lineValue: {
    textAlign: 'end',
    fontSize: 13,
    fontWeight: 500,
    whiteSpace: 'nowrap',
    fontVariantNumeric: 'tabular-nums',
  },
  // what a claim still on its way would come to: said, but not as if it counted
  lineWould: {
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  lineWouldWord: {
    // a longer word gives a line to itself rather than widen every figure
    maxWidth: '6.5rem',
    fontSize: 10.5,
    lineHeight: 1.3,
    textAlign: 'end',
    textWrap: 'balance',
    color: tokens.mutedForeground,
  },
  // the account's word for a claim, beside the chips of claims still its
  // owner's: the chip's own size, with the outline of what ended uncounted
  lineTag: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    height: 20,
    paddingInline: 7,
    borderRadius: 6,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
    fontSize: 12,
    fontWeight: 500,
    lineHeight: 1,
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
})

/** what last happened to a claim, in the words the filing page lists it with */
const ACT_SAID = {
  asked: m.entries_actAsked,
  returned: m.entries_actReturned,
  refused: m.entries_actRejected,
  recorded: m.entries_actRecorded,
  approved: m.entries_actApproved,
  submitted: m.entries_actSubmitted,
  revoked: m.entries_actRevoked,
  // given up by its owner, in the word its chip on the same line uses
  abandoned: m.result_actAbandoned,
  saved: m.entries_actSaved,
} as const satisfies Record<LedgerAct, unknown>

/**
 * One claim: which it is, where it stands, what last happened to it, and
 * what it came to - or, off the account, what it would once approved, while
 * the account still moves. A reviewer's words ride on the row, so the
 * reason a claim came back is read without opening it.
 */
export function LineRow({
  line,
  fallback,
  closed,
  onEntryOpen,
}: {
  line: LedgerLineView
  /** what to call a claim that says nothing of itself this reader can see */
  fallback: string
  /** the account has stopped moving: a claim on its way will not arrive */
  closed: boolean
  onEntryOpen: ((entryId: string) => void) | undefined
}) {
  const locale = useLocale()
  const zone = useBatchZone()
  const tagKind = UNCOUNTED.has(line.standing) ? line.standing : null
  const claim = line.claim
  const when = dayOf(claim?.actAt ?? line.at, locale, zone)
  const off = line.standing === 'open'
  // the account's own word where it says more than the claim's state does:
  // not counted, refused, given up, taken back
  // on an account that has stopped moving, a claim that never got there says
  // where it stopped, not what it is waiting for
  const stopped =
    !closed || !off || claim === null
      ? null
      : claim.asked
        ? 'unsupplied'
        : claim.status === 'needs_revision'
          ? 'unrevised'
          : claim.status === 'draft'
            ? 'unsent'
            : 'undecided'
  // the account's own words sit in the same column as the claim's chip, so
  // they are drawn as one: its size, and the outline it gives what ended
  // without counting
  const standing =
    tagKind !== null ? (
      <span data-line-tag={tagKind} {...stylex.props(styles.lineTag)}>
        {m.result_lineTag({ kind: tagKind })}
      </span>
    ) : stopped !== null ? (
      <span data-stopped={stopped} {...stylex.props(styles.lineTag)}>
        {m.result_stopped({ kind: stopped })}
      </span>
    ) : claim === null ? null : (
      <EntryStanding
        status={claim.status as EntryDto['status']}
        {...(claim.source === null ? {} : { source: claim.source })}
        revised={claim.revised}
        asked={claim.asked}
        openRound={claim.openRound as EntryDto['openRound']}
      />
    )
  const note = claim?.note ?? null
  // what it would come to once approved, while the account still moves
  const would = off && !closed && line.wouldCents !== null
  const unsent = claim?.status === 'draft'
  const data = {
    'data-line': line.key,
    'data-line-kind': line.kind,
    'data-standing': line.standing,
    'data-revoked': line.revoked ? 'true' : undefined,
    'data-entry': line.entryId ?? undefined,
    'data-act': claim?.act,
    'data-files': claim === null ? undefined : String(claim.files),
    'data-note': note?.kind,
  }
  const second =
    when !== null || (claim !== null && claim.files > 0) || note !== null ? (
      <span {...stylex.props(styles.lineSecond, standing === null && styles.lineWide)}>
        {/* when and how many files travel together, so a line that wraps
            never leaves the rule between them at its end */}
        {(when !== null || (claim !== null && claim.files > 0)) && (
          <span {...stylex.props(styles.lineFacts)}>
            {when !== null && (
              <span {...stylex.props(styles.lineKeep)}>
                {claim === null ? when : m.entries_when({ when, action: ACT_SAID[claim.act]() })}
              </span>
            )}
            {claim !== null && claim.files > 0 && (
              <>
                {when !== null && <span aria-hidden {...stylex.props(styles.lineRule)} />}
                <span {...stylex.props(styles.lineKeep)}>
                  {m.entries_files({ count: claim.files })}
                </span>
              </>
            )}
          </span>
        )}
        {note !== null && (
          <>
            <span aria-hidden {...stylex.props(styles.lineRule, styles.lineRuleWide)} />
            <span
              title={note.text}
              {...stylex.props(
                styles.lineNote,
                note.kind !== 'refusal' && !closed && styles.lineNoteWaits,
              )}
            >
              {note.kind === 'return'
                ? m.entries_noteReturned({ text: note.text })
                : note.kind === 'ask'
                  ? m.entries_noteAsked({ text: note.text })
                  : note.text}
            </span>
          </>
        )}
      </span>
    ) : null
  // one set of parts, which the columns lay out: at a desk the standing has a
  // column of its own; on a phone it leads the second line, which wraps
  const cells = (
    <>
      <span {...stylex.props(styles.lineFirst, standing === null && styles.lineWide)}>
        <span {...stylex.props(styles.lineLead)}>
          {line.parts.length === 0 ? fallback : <LineParts parts={line.parts.slice(0, 1)} />}
        </span>
        {line.parts.length > 1 && (
          <span {...stylex.props(styles.lineSub)}>
            <LineParts parts={line.parts.slice(1)} />
          </span>
        )}
      </span>
      {(standing !== null || second !== null) && (
        <span {...stylex.props(styles.lineMeta)}>
          {standing !== null && (
            <span data-testid="ledger-line-standing" {...stylex.props(styles.lineChip)}>
              {standing}
            </span>
          )}
          {second}
        </span>
      )}
      <span
        data-testid="ledger-line-figure"
        data-would={would ? two(line.wouldCents ?? 0) : undefined}
        data-counts-once={would ? (unsent ? 'submitted' : 'approved') : undefined}
        {...stylex.props(styles.lineFigure)}
      >
        {off ? (
          would && (
            <>
              <span {...stylex.props(styles.lineValue, styles.lineWould)}>
                {two(line.wouldCents ?? 0)}
              </span>
              {/* a draft has to be handed in first, as its question's row says */}
              <span {...stylex.props(styles.lineWouldWord)}>
                {(unsent ? m.result_ifSubmitted : m.entry_scoreIfApproved)()}
              </span>
            </>
          )
        ) : (
          <span
            {...stylex.props(
              styles.lineValue,
              (line.cents === 0 || tagKind !== null) && ledgerStyles.zero,
              line.cents < 0 && ledgerStyles.negative,
            )}
          >
            {two(line.cents)}
          </span>
        )}
      </span>
    </>
  )
  const shape = [
    styles.line,
    second !== null ? styles.lineTwoRows : standing !== null && styles.lineTwoRowsNarrow,
  ]
  const entryId = line.entryId
  return entryId !== null && onEntryOpen !== undefined ? (
    <button
      type="button"
      data-testid="ledger-line"
      {...data}
      onClick={() => onEntryOpen(entryId)}
      {...stylex.props(shape, ledgerStyles.pressable)}
    >
      {cells}
    </button>
  ) : (
    // a claim this reader cannot open still takes the reader's place when the
    // list goes on past it
    <div tabIndex={-1} {...data} {...stylex.props(shape)}>
      {cells}
    </div>
  )
}
