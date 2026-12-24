import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, ChevronRightIcon } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useList, useLocale } from '@qualy/web-i18n'
import * as m from '#messages'
import { useBatchZone } from '../../batch/zone.ts'
import { LineParts } from '../../entry/workspace/LineText.tsx'
import type { FilingShut, LedgerItemView, LedgerLineView } from '../ledger.ts'
import { LineRow } from './LedgerLineRow.tsx'
import { INDENT } from './room.ts'
import { ledgerStyles } from './styles.ts'
import { dayOf, madeOf, ruleOf, tagOf, two } from './words.ts'

// A question of an account: what it came to, where that came from, and the
// claims behind it when it is opened.

/** a question lists this many claims before pointing to the rest */
const LINES_SHOWN = 6
const REDUCE = '@media (prefers-reduced-motion: reduce)'

const styles = stylex.create({
  item: {
    display: 'flex',
    flexDirection: 'column',
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
  },
  itemFirst: { borderTopWidth: 0 },
  // what a row is and what it came to, then where that came from and the rule
  row: {
    display: 'grid',
    width: '100%',
    gridTemplateColumns: 'minmax(0, 1fr) auto',
    // each figure on the line of the words it belongs to, however many
    // lines a long title takes
    alignItems: 'baseline',
    columnGap: 14,
    rowGap: 4,
    paddingBlock: 10,
    paddingInlineEnd: { default: 16, [breakpoints.phone]: 12 },
    borderWidth: 0,
    backgroundColor: 'transparent',
    textAlign: 'start',
    color: 'inherit',
    font: 'inherit',
  },
  // the title and its mark flow as words do: a long title wraps and the mark
  // follows its last word rather than squeezing it into a column
  titleCell: { display: 'block', minWidth: 0 },
  itemTitle: {
    overflowWrap: 'anywhere',
    fontSize: 14,
    lineHeight: 1.45,
    fontWeight: 500,
  },
  quiet: { color: tokens.surfaceMutedForeground },
  struck: {
    color: tokens.mutedForeground,
    textDecorationLine: 'line-through',
    textDecorationColor: `color-mix(in oklab, ${tokens.mutedForeground} 50%, transparent)`,
  },
  tag: {
    display: 'inline-flex',
    flexShrink: 0,
    verticalAlign: 'middle',
    alignItems: 'center',
    height: 18,
    paddingInline: 6,
    borderRadius: 5,
    fontSize: 11,
    fontWeight: 500,
    whiteSpace: 'nowrap',
  },
  titleTag: { marginInlineStart: 8 },
  tagNeutral: { backgroundColor: tokens.surfaceMuted, color: tokens.surfaceMutedForeground },
  tagAttention: {
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 18%, transparent)`,
    color: tokens.warningForeground,
  },
  value: {
    textAlign: 'end',
    fontSize: 14,
    fontWeight: 600,
    whiteSpace: 'nowrap',
    fontVariantNumeric: 'tabular-nums',
  },
  valueZero: { fontWeight: 400, color: tokens.mutedForeground },
  // one line at a desk, cut short if it must; on a phone it wraps, and the
  // chevron rides on the last word
  madeCell: {
    display: { default: 'flex', [breakpoints.phone]: 'block' },
    minWidth: 0,
    alignItems: 'center',
    gap: 6,
    fontSize: 12.5,
    lineHeight: 1.5,
    color: tokens.mutedForeground,
  },
  made: {
    display: { default: 'block', [breakpoints.phone]: 'inline' },
    minWidth: 0,
    overflow: { default: 'hidden', [breakpoints.phone]: 'visible' },
    textOverflow: 'ellipsis',
    whiteSpace: { default: 'nowrap', [breakpoints.phone]: 'normal' },
  },
  // the rule a claim's own line sets its parts apart with
  madeRule: {
    display: 'inline-block',
    width: 1,
    height: 10,
    marginInline: 4,
    verticalAlign: 'middle',
    backgroundColor: tokens.border,
  },
  chevron: {
    display: 'inline-block',
    width: 12,
    height: 12,
    flexShrink: 0,
    verticalAlign: 'middle',
    color: tokens.mutedForeground,
    transitionProperty: 'transform',
    transitionDuration: { default: '200ms', [REDUCE]: '0s' },
  },
  chevronOpen: { transform: 'rotate(180deg)' },
  markBeside: { display: { default: 'flex', [breakpoints.phone]: 'none' }, flexShrink: 0 },
  markTail: { display: { default: 'none', [breakpoints.phone]: 'inline' }, whiteSpace: 'nowrap' },
  rule: {
    textAlign: 'end',
    fontSize: 12,
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  // the claims under a question, opened in place
  fold: {
    display: 'grid',
    gridTemplateRows: '0fr',
    transitionProperty: 'grid-template-rows',
    transitionDuration: { default: '200ms', [REDUCE]: '0s' },
    transitionTimingFunction: 'cubic-bezier(0.4, 0, 0.2, 1)',
  },
  foldOpen: { gridTemplateRows: '1fr' },
  foldInner: { minHeight: 0, overflow: 'hidden' },
  foldSeat: { paddingBottom: 12, paddingInlineEnd: { default: 16, [breakpoints.phone]: 12 } },
  // A question's claims share three columns - what each one is, where it
  // stands, and its figure - so every chip and every figure lines up however
  // long the word in it is: each column is as wide as the widest of its
  // kind, and what a claim is gives way. On a phone there are two: where a
  // claim stands leads its second line, and the figure keeps its column.
  lines: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'minmax(0, 1fr) auto auto',
      [breakpoints.phone]: 'minmax(0, 1fr) auto',
    },
    columnGap: { default: 12, [breakpoints.phone]: 8 },
    overflow: 'hidden',
    borderRadius: tokens.radiusMd,
    backgroundColor: `color-mix(in oklab, ${tokens.surfaceMuted} 55%, ${tokens.surface})`,
  },
  more: {
    gridColumn: '1 / -1',
    display: 'flex',
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 34,
    borderWidth: 0,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
    backgroundColor: 'transparent',
    fontSize: 12.5,
    fontWeight: 500,
    color: tokens.surfaceMutedForeground,
  },
  moreIcon: { width: 12, height: 12 },
})

/**
 * One question: what it is and what it came to, then where that came from.
 *
 * Read on the account, several claims open in place under it; a single
 * claim is the row itself, and pressing it goes to that claim, since
 * listing one claim under a row that already names it would say the same
 * thing twice. Claims that are not on the account - undecided, unsent, or
 * waiting on the participant - are reached from it too: from the fold when
 * the question has lines to open, from the row itself when it has none.
 *
 * Read claim by claim, a question with several claims opens in place and
 * the fold holds all of them; a question with one claim is that claim, and
 * pressing the row opens it where the reader is, since a fold would only
 * repeat the row. Nothing on the row leads away.
 */
export function ItemRow({
  item,
  first,
  reader,
  closed,
  shut,
  open,
  fold,
  onToggle,
  onEntryOpen,
  onItemOpen,
  onAdd,
}: {
  item: LedgerItemView
  first: boolean
  reader: 'owner' | 'staff'
  /** the account has stopped moving: nothing waits on anybody */
  closed: boolean
  /** why the stages keep the question shut to the reader, if they do */
  shut: FilingShut | null
  open: boolean
  fold: 'account' | 'claims'
  onToggle: (id: string) => void
  onEntryOpen: ((entryId: string) => void) | undefined
  onItemOpen: ((itemId: string) => void) | undefined
  /** filing another claim on the question, where the reader may right now */
  onAdd: (() => void) | null
}) {
  const locale = useLocale()
  const zone = useBatchZone()
  const list = useList()
  const panelId = useId()
  const inPlace = fold === 'claims'
  const waitingOn = item.waitingOn
  const toItem = onItemOpen === undefined ? null : () => onItemOpen(item.id)
  // the claims waiting on the participant: the one claim itself, or the
  // question on the filing page when there are several
  const toWaiting =
    inPlace || closed || item.voided || item.facts.asked + item.facts.returned === 0
      ? null
      : waitingOn !== null && onEntryOpen !== undefined
        ? () => onEntryOpen(waitingOn)
        : toItem
  const toAside = inPlace ? null : item.aside > 0 ? (toWaiting ?? toItem) : null
  // read in place, the fold holds every claim: those still on their way
  // first, what waits on the participant leading, then the account's own
  const claims = inPlace
    ? [...item.open, ...item.lines.filter((line) => line.kind !== 'derived')]
    : item.lines
  // read claim by claim, the one claim a question holds, where the reader
  // holds it and it can be opened
  const sole =
    inPlace && claims.length === 1 && claims[0]!.claim !== null && claims[0]!.entryId !== null
      ? claims[0]
      : undefined
  // read claim by claim, the fold's foot is the way to file another
  const toAdd = inPlace && !item.voided ? onAdd : null
  // a withdrawn question is one line that says so, and nothing opens under
  // it; one claim opens by itself unless the fold has more to give
  const expandable =
    !item.voided &&
    (inPlace
      ? claims.length >= 2 ||
        (claims.length === 1 && (sole === undefined || onEntryOpen === undefined || toAdd !== null))
      : item.lines.length >= 2 || (item.lines.length === 1 && toAside !== null))
  const only = item.lines.length === 1 ? item.lines[0] : undefined
  const pressed = sole ?? only
  const follow =
    !expandable &&
    !item.voided &&
    pressed !== undefined &&
    pressed.entryId !== null &&
    onEntryOpen !== undefined
      ? pressed.entryId
      : null
  // nothing on the account yet, and claims to go to
  const lead = item.lines.length === 0 ? toAside : null
  // on a closed account the counts still say where each claim stopped, but
  // no mark says one is waiting to be handled or decided
  const tag = closed ? null : tagOf(item)
  const rule = ruleOf(item)
  const made = madeOf(item, tag, reader, closed, shut, list, (at) => dayOf(at, locale, zone))
  const nothing = item.lines.length === 0 && item.cents === 0
  const inset = { paddingInlineStart: 16 + item.depth * INDENT }
  // what pressing the row does, drawn after the line under its name: opens in
  // place, or opens the claim
  const mark = expandable ? (
    <ChevronDownIcon {...stylex.props(styles.chevron, open && styles.chevronOpen)} />
  ) : follow !== null || lead !== null ? (
    <ChevronRightIcon {...stylex.props(styles.chevron)} />
  ) : null
  const lineData =
    pressed === undefined
      ? {}
      : {
          'data-line-kind': pressed.kind,
          'data-standing': pressed.standing,
          'data-revoked': pressed.revoked ? 'true' : undefined,
          'data-entry': pressed.entryId ?? undefined,
        }
  const cells = (
    <>
      <span {...stylex.props(styles.titleCell)}>
        <span
          {...stylex.props(styles.itemTitle, nothing && styles.quiet, item.voided && styles.struck)}
        >
          {item.title}
        </span>
        {tag !== null && (
          <span
            data-tag={tag.kind}
            {...stylex.props(
              styles.tag,
              styles.titleTag,
              tag.attention ? styles.tagAttention : styles.tagNeutral,
            )}
          >
            {m.result_tag({ kind: tag.kind, count: tag.count, reader })}
          </span>
        )}
      </span>
      <span
        data-testid="ledger-value"
        {...stylex.props(
          styles.value,
          item.cents === 0 && styles.valueZero,
          item.cents < 0 && ledgerStyles.negative,
        )}
      >
        {/* a withdrawn question is not scored at all, which a zero would not say */}
        {item.voided ? '—' : two(item.cents)}
      </span>
      <span {...stylex.props(styles.madeCell)}>
        <span data-made={made.kind} {...stylex.props(styles.made)}>
          {made.identity == null ? (
            made.said
          ) : (
            <>
              {made.said} {/* the rule stays with the claim's words when the line wraps */}
              <span aria-hidden {...stylex.props(styles.madeRule)} />
              {'\u00a0'}
              <LineParts parts={made.identity} />
            </>
          )}
          {/* on a phone the mark rides on the last word, never on a line of its own */}
          {mark !== null && (
            <span aria-hidden {...stylex.props(styles.markTail)}>
              {'\u00a0'}
              {mark}
            </span>
          )}
        </span>
        {/* at a desk it stands after the words, which are cut short before it is */}
        {mark !== null && (
          <span aria-hidden {...stylex.props(styles.markBeside)}>
            {mark}
          </span>
        )}
      </span>
      <span data-rule={rule?.kind} {...stylex.props(styles.rule)}>
        {rule === null ? '' : m.result_rule(rule)}
      </span>
    </>
  )
  return (
    <div
      data-testid="ledger-item"
      data-item={item.id}
      data-value={two(item.cents)}
      data-lines={item.lines.length}
      data-voided={item.voided ? 'true' : undefined}
      {...stylex.props(styles.item, first && styles.itemFirst)}
    >
      {expandable ? (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => onToggle(item.id)}
          {...stylex.props(styles.row, ledgerStyles.pressable)}
          style={inset}
        >
          {cells}
        </button>
      ) : follow !== null ? (
        <button
          type="button"
          data-testid="ledger-line"
          {...lineData}
          onClick={() => onEntryOpen?.(follow)}
          {...stylex.props(styles.row, ledgerStyles.pressable)}
          style={inset}
        >
          {cells}
        </button>
      ) : lead !== null ? (
        <button
          type="button"
          data-testid="ledger-lead"
          onClick={lead}
          {...stylex.props(styles.row, ledgerStyles.pressable)}
          style={inset}
        >
          {cells}
        </button>
      ) : (
        <div {...lineData} {...stylex.props(styles.row)} style={inset}>
          {cells}
        </div>
      )}
      {expandable && (
        <Lines
          id={panelId}
          item={item}
          claims={claims}
          open={open}
          reader={reader}
          inPlace={inPlace}
          closed={closed}
          onEntryOpen={onEntryOpen}
          toItem={inPlace ? null : toItem}
          toWaiting={toWaiting}
          toAdd={toAdd}
        />
      )}
    </div>
  )
}

/**
 * A question's claims, opened under it: the first few, then the way to what
 * the fold does not hold. On the account that is the claims waiting on the
 * participant, the rest of a long list, or the claims not on the account at
 * all, each a way to the page that holds them; read in place it is only the
 * rest of the list, drawn where it is.
 */
function Lines({
  id,
  item,
  claims,
  open,
  reader,
  inPlace,
  closed,
  onEntryOpen,
  toItem,
  toWaiting,
  toAdd,
}: {
  id: string
  item: LedgerItemView
  /** what the fold lists, in order */
  claims: readonly LedgerLineView[]
  open: boolean
  reader: 'owner' | 'staff'
  /** every claim is here and the list goes on in place */
  inPlace: boolean
  /** the account has stopped moving: a claim on its way will not arrive */
  closed: boolean
  onEntryOpen: ((entryId: string) => void) | undefined
  toItem: (() => void) | null
  toWaiting: (() => void) | null
  /** filing another claim on the question, on the page where that is done */
  toAdd: (() => void) | null
}) {
  const [whole, setWhole] = useState(false)
  const seat = useRef<HTMLDivElement>(null)
  const long = claims.length > LINES_SHOWN
  const all = !inPlace && long ? toItem : null
  const shown = long && !(inPlace && whole) ? claims.slice(0, LINES_SHOWN) : claims
  const hidden = claims.length - shown.length
  const waiting = item.facts.asked + item.facts.returned
  // the waiting claims lead to the question's page as well; a second way
  // there would only repeat it
  const rest = !inPlace && all === null && toWaiting === null && item.aside > 0 ? toItem : null
  const goOn = () => {
    // the reader's place moves to the first claim that was not there before,
    // found by what it is rather than by where it falls among the rows
    const next = claims[LINES_SHOWN]?.key
    setWhole(true)
    requestAnimationFrame(() =>
      [...(seat.current?.querySelectorAll<HTMLElement>('[data-line]') ?? [])]
        .find((row) => row.dataset['line'] === next)
        ?.focus({ preventScroll: true }),
    )
  }
  return (
    <div
      id={id}
      data-testid="ledger-lines"
      data-open={open}
      // folded, the claims are drawn but out of reach, so the fold can open
      // as a movement rather than an appearance
      inert={!open}
      {...stylex.props(styles.fold, open && styles.foldOpen)}
    >
      <div {...stylex.props(styles.foldInner)}>
        <div
          {...stylex.props(styles.foldSeat)}
          style={{ paddingInlineStart: 16 + item.depth * INDENT }}
        >
          <div ref={seat} {...stylex.props(styles.lines)}>
            {shown.map((line) => (
              <LineRow
                key={line.key}
                line={line}
                fallback={item.title}
                closed={closed}
                onEntryOpen={onEntryOpen}
              />
            ))}
            {inPlace && hidden > 0 && (
              <button
                type="button"
                data-testid="ledger-more"
                data-follow="expand"
                data-count={hidden}
                onClick={goOn}
                {...stylex.props(styles.more, ledgerStyles.pressable)}
              >
                {m.result_showRest({ count: hidden })}
                <ChevronDownIcon aria-hidden {...stylex.props(styles.moreIcon)} />
              </button>
            )}
            {toWaiting !== null && (
              <button
                type="button"
                data-testid="ledger-more"
                data-follow="todo"
                data-count={waiting}
                onClick={toWaiting}
                {...stylex.props(styles.more, ledgerStyles.pressable)}
              >
                {m.result_follow({ kind: 'todo', count: waiting, reader })}
                <ChevronRightIcon aria-hidden {...stylex.props(styles.moreIcon)} />
              </button>
            )}
            {all !== null && (
              <button
                type="button"
                data-testid="ledger-more"
                data-follow="all"
                data-count={item.lines.length}
                onClick={all}
                {...stylex.props(styles.more, ledgerStyles.pressable)}
              >
                {m.result_more({ count: item.lines.length, reader })}
                <ChevronRightIcon aria-hidden {...stylex.props(styles.moreIcon)} />
              </button>
            )}
            {rest !== null && (
              <button
                type="button"
                data-testid="ledger-more"
                data-follow="rest"
                data-count={item.aside}
                onClick={rest}
                {...stylex.props(styles.more, ledgerStyles.pressable)}
              >
                {m.result_follow({ kind: 'rest', count: item.aside, reader })}
                <ChevronRightIcon aria-hidden {...stylex.props(styles.moreIcon)} />
              </button>
            )}
            {toAdd !== null && (
              <button
                type="button"
                data-testid="ledger-more"
                data-follow="add"
                onClick={toAdd}
                {...stylex.props(styles.more, ledgerStyles.pressable)}
              >
                {m.result_addAway()}
                <ChevronRightIcon aria-hidden {...stylex.props(styles.moreIcon)} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
