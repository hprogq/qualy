import { Fragment, memo, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ListChecksIcon, ScissorsIcon } from 'lucide-react'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { type Block, blocksOf, tableOf } from '../../../charters/clause-parts.ts'
import { TableText } from '../../kit/ClauseText.tsx'
import { FoundWords } from '../../kit/FoundWords.tsx'
import { cutsIn } from './cuts.ts'
import type { DoubtAt } from './doubts.ts'
import type { Seat } from './layout.ts'
import { RowWriter, type WriterKeys } from './RowWriter.tsx'
import type { Row } from './state.ts'
import { paper } from './widths.stylex.ts'
import * as m from '#messages'

// One clause as it stands in the text: its number hanging before its words,
// and what it says as it was set in the file. Whoever may write on it does
// so right where they read it.

const styles = stylex.create({
  row: {
    position: 'relative',
    boxSizing: 'border-box',
    display: 'grid',
    marginInlineEnd: -12,
    paddingBlock: { default: 4.5, [breakpoints.phone]: 6 },
    paddingInline: 12,
    borderRadius: 8,
    scrollMarginBlock: 76,
    // hundreds of them stand under one another, and a few are in sight
    contentVisibility: 'auto',
    containIntrinsicSize: 'auto 34px',
  },
  // the numbers of a phone take less room, and what stands under them is not as far in
  seat: (from: number, room: number, fromHand: number, roomHand: number) => ({
    marginInlineStart: { default: from - 12, [breakpoints.phone]: fromHand - 12 },
    gridTemplateColumns: {
      default: room === 0 ? 'minmax(0, 1fr)' : `${String(room)}px minmax(0, 1fr)`,
      [breakpoints.phone]:
        roomHand === 0 ? 'minmax(0, 1fr)' : `${String(roomHand)}px minmax(0, 1fr)`,
    },
  }),
  top: { marginBlockStart: 7 },
  // what hangs over it is seen, and it is drawn whether it is in sight or not
  shown: { contentVisibility: 'visible', zIndex: 2 },
  hot: { backgroundColor: tokens.hoverSurface },
  chosen: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 7%, transparent)` },
  joinedOver: { borderStartStartRadius: 0, borderStartEndRadius: 0 },
  joinedUnder: { borderEndStartRadius: 0, borderEndEndRadius: 0 },
  number: {
    justifySelf: 'start',
    maxWidth: '100%',
    height: 'fit-content',
    padding: 0,
    borderWidth: 0,
    borderRadius: 4,
    font: 'inherit',
    fontVariantNumeric: 'tabular-nums',
    textAlign: 'start',
    overflowWrap: 'anywhere',
    color: { default: tokens.surfaceMutedForeground, ':hover': tokens.foreground },
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  numberTop: { fontWeight: 600, color: tokens.foreground },
  // which paragraph it is: said beside it, and no number of its own
  count: { justifySelf: 'end', marginInlineEnd: 14, fontSize: 12.5, color: tokens.mutedForeground },
  plain: { cursor: 'default' },
  // what a line in full-width brackets begins with is air
  bracket: { marginInlineStart: -7 },
  // one of a few letters is never broken, and may stand into the room before the words
  short: { maxWidth: 'none', whiteSpace: 'nowrap' },
  words: { minWidth: 0, overflowWrap: 'anywhere' },
  line: { display: 'block', minHeight: '1lh', textWrap: 'var(--q-tidy-wrap)' },
  // which paragraphs of the file it was made of stands at its end
  sourced: { display: 'flex', alignItems: 'baseline', gap: 18 },
  body: { minWidth: 0, flexGrow: 1 },
  source: {
    flexShrink: 0,
    fontSize: 13,
    color: tokens.surfaceMutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  writes: { cursor: 'text' },
  names: { fontWeight: 600 },
  preamble: { textIndent: '2em' },
  heading: {
    display: 'flex',
    margin: 0,
    fontSize: 16,
    lineHeight: '26px',
    fontWeight: 600,
    columnGap: 12,
  },
  headingInner: { fontSize: 15, lineHeight: '25px' },
  headingRow: { marginBlockStart: 22, marginBlockEnd: 3 },
  headingFirst: { marginBlockStart: 0 },
  doubt: {
    borderRadius: 3,
    fontStyle: 'normal',
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 26%, transparent)`,
    boxShadow: `0 0 0 2px color-mix(in oklab, ${tokens.warning} 26%, transparent)`,
    cursor: 'pointer',
  },
  doubtNone: { display: 'inline-block', width: 9, height: '1em', verticalAlign: '-0.12em' },
  doubtNow: {
    outlineWidth: 2,
    outlineStyle: 'solid',
    outlineColor: tokens.warning,
    outlineOffset: 2,
  },
  cut: {
    display: 'flex',
    width: '100%',
    height: 28,
    alignItems: 'center',
    gap: 7,
    marginBlock: 1,
    paddingBlock: 0,
    paddingInline: 2,
    borderWidth: 0,
    borderRadius: 7,
    fontSize: 13,
    lineHeight: '20px',
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  cutLine: { flexGrow: 1, height: 1, backgroundColor: tokens.border },
  margin: {
    position: 'absolute',
    insetInlineStart: 'calc(100% + 26px)',
    insetBlockStart: 5,
    display: { default: 'none', [paper.roomy]: 'flex' },
    alignItems: 'center',
    gap: 7,
    fontSize: 12.5,
    lineHeight: '24px',
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
  },
})

/** what of a clause somebody writes on, and where the caret begins */
export interface Writing {
  readonly uid: string
  /** its number, what it is called, or a stretch of its words by where it begins */
  readonly on: 'label' | 'topic' | 'cell' | number
  readonly at: number
  /** which cell, where it is one of a table */
  readonly cell?: readonly [row: number, column: number]
}

/** everything a clause asks of the text it stands in */
export interface RowHand {
  readonly choose: (uid: string, how: 'only' | 'upTo' | 'also') => void
  readonly write: (writing: Writing | null) => void
  readonly say: (uid: string, change: Partial<Pick<Row, 'label' | 'topic' | 'body'>>) => void
  readonly cut: (uid: string, body: string | null, at: number) => void
  readonly back: (uid: string, body: string) => void
  readonly level: (uid: string, body: string, by: 1 | -1, on: number, at: number) => void
  readonly step: (uid: string, body: string, to: -1 | 1) => void
  readonly undo: () => void
  readonly ask: (doubtId: string) => void
}

const Words = ({
  text,
  from,
  find,
  doubts,
  now,
  window,
}: {
  readonly text: string
  /** where these letters begin in the whole of the clause */
  readonly from: number
  /** words somebody looks for */
  readonly find: readonly string[]
  readonly doubts: readonly DoubtAt[]
  readonly now: string | null
  /** what hangs from the place that is asked about */
  readonly window: ((place: ReactNode) => ReactNode) | undefined
}): ReactNode => {
  const here = doubts
    .filter(({ from: begins, to }) => begins >= from && to <= from + text.length)
    .toSorted((a, b) => a.from - b.from)
  if (here.length === 0) return <FoundWords text={text} words={find} />
  let at = 0
  const pieces: ReactNode[] = []
  for (const { doubt, from: begins, to } of here) {
    const [start, end] = [begins - from, to - from]
    if (start < at) continue
    const own = doubt.id === now
    const mark = (
      <em
        data-doubt={doubt.id}
        data-now={own || undefined}
        {...stylex.props(styles.doubt, start === end && styles.doubtNone, own && styles.doubtNow)}
      >
        {text.slice(start, end)}
      </em>
    )
    pieces.push(
      <Fragment key={doubt.id}>
        <FoundWords text={text.slice(at, start)} words={find} />
        {own && window !== undefined ? window(mark) : mark}
      </Fragment>,
    )
    at = end
  }
  return (
    <>
      {pieces}
      <FoundWords text={text.slice(at)} words={find} />
    </>
  )
}

/** a text with some of its words set to be seen first */
const Bold = ({ text, words }: { readonly text: string; readonly words: readonly string[] }) => {
  for (const [n, one] of words.entries()) {
    const at = one === '' ? -1 : text.indexOf(one)
    if (at === -1) continue
    const rest = words.slice(n + 1)
    return (
      <>
        <Bold text={text.slice(0, at)} words={rest} />
        <b>{one}</b>
        <Bold text={text.slice(at + one.length)} words={rest} />
      </>
    )
  }
  return text
}

export const ClauseRow = memo(function ClauseRow({
  row,
  seat,
  name,
  top,
  first,
  names,
  preamble,
  find,
  hot,
  chosen,
  writing,
  cutting,
  doubts,
  now,
  window,
  tools,
  cited,
  count = null,
  source = '',
  bold,
  hand,
}: {
  readonly row: Row
  readonly seat: Seat
  /** what it is called among all of them, for whoever cannot see where it stands */
  readonly name: string
  /** it stands in no other clause */
  readonly top: boolean
  readonly first: boolean
  /** its words only name what stands under it */
  readonly names: boolean
  /** a paragraph before the first number, set as one */
  readonly preamble: boolean
  /** words somebody looks for */
  readonly find: readonly string[]
  readonly hot: boolean
  /** and whether those over it and under it are chosen as well */
  readonly chosen: false | { readonly over: boolean; readonly under: boolean }
  readonly writing: Writing | null
  /** somebody is about to say where it is cut */
  readonly cutting: boolean
  readonly doubts: readonly DoubtAt[]
  readonly now: string | null
  readonly window: ((place: ReactNode) => ReactNode) | undefined
  readonly tools: ReactNode
  /** how many questions go by it, said beside it where that is wanted */
  readonly cited: number
  /** which paragraph of its file it is, in a text without numbers */
  readonly count?: number | null
  /** which paragraphs of its file it was made of */
  readonly source?: string
  /** words in it that something was made of */
  readonly bold?: readonly string[] | undefined
  /** missing where it is only read */
  readonly hand: RowHand | null
}) {
  const { uid, kind, depth, label, topic, topicDrafted, body } = row
  const ownTopic = topicDrafted ? '' : topic
  const section = kind === 'section'
  const writes = hand !== null
  const blocks = blocksOf(body)

  const inBody = doubts.filter(({ on }) => on === 'body')
  const topicWords = (words: string): ReactNode => (
    <Words
      text={words}
      from={0}
      find={find}
      doubts={doubts.filter(({ on }) => on === 'topic')}
      now={now}
      window={window}
    />
  )

  const keysOf = (block: Block): WriterKeys => {
    const whole = (words: string) => body.slice(0, block.from) + words + body.slice(block.to)
    return {
      onCut: (words, at) => hand?.cut(uid, whole(words), block.from + at),
      ...(block.from === 0 && ownTopic === ''
        ? { onBack: (words) => hand?.back(uid, whole(words)) }
        : {}),
      onLevel: (words, by) => hand?.level(uid, whole(words), by, block.from, words.length),
      onOut: (words, to) => hand?.step(uid, whole(words), to),
      onUndo: () => hand?.undo(),
    }
  }

  const textBlock = (block: Block & { kind: 'text' }, at: number): ReactNode => {
    if (writing !== null && writing.on === block.from) {
      return (
        <RowWriter
          key={`writes-${String(at)}`}
          words={block.text}
          at={writing.at}
          label={m.row_words({ name })}
          onDone={(words) =>
            hand?.say(uid, { body: body.slice(0, block.from) + words + body.slice(block.to) })
          }
          onLeave={() => hand?.write(null)}
          {...keysOf(block)}
        />
      )
    }
    let from = block.from
    return (
      <Fragment key={at}>
        {block.text.split('\n').map((line, n) => {
          const begins = from
          from += line.length + 1
          return (
            <span
              key={n}
              data-from={begins}
              {...stylex.props(
                styles.line,
                writes && styles.writes,
                names && n === 0 && styles.names,
                preamble && styles.preamble,
              )}
            >
              {bold === undefined ? (
                <Words
                  text={line}
                  from={begins}
                  find={find}
                  doubts={inBody}
                  now={now}
                  window={window}
                />
              ) : (
                <Bold text={line} words={bold} />
              )}
            </span>
          )
        })}
      </Fragment>
    )
  }

  const tableBlock = (block: Block & { kind: 'table' }, at: number): ReactNode => (
    <TableText
      key={at}
      rows={block.rows}
      find={find}
      {...(writes
        ? {
            cell: (y: number, x: number, words: string): ReactNode =>
              writing !== null &&
              writing.on === 'cell' &&
              writing.at === block.from &&
              writing.cell?.[0] === y &&
              writing.cell[1] === x ? (
                <RowWriter
                  words={words}
                  at={words.length}
                  label={m.row_cell({ row: y + 1, column: x + 1 })}
                  oneLine
                  onDone={(said) => {
                    // cells that are one say the same in each of them
                    const rows = block.rows.map((cells, r) =>
                      cells.map((cell, c) => (r === y && c === x ? said.trim() : cell)),
                    )
                    const own = tableOf(rows)
                    hand?.say(uid, { body: body.slice(0, block.from) + own + body.slice(block.to) })
                  }}
                  onLeave={() => hand?.write(null)}
                />
              ) : (
                <span
                  data-cell={`${String(block.from)}:${String(y)}:${String(x)}`}
                  {...stylex.props(styles.line, styles.writes)}
                >
                  <FoundWords text={words} words={find} />
                </span>
              ),
          }
        : {})}
    />
  )

  /** the same words sentence by sentence, with a place to cut between each two */
  const cuts = (): ReactNode => {
    const places = cutsIn(body)
    return [0, ...places].map((begins, n) => (
      <Fragment key={begins}>
        {n > 0 && (
          <button
            type="button"
            data-testid="row-cut"
            onClick={() => hand?.cut(uid, null, begins)}
            {...stylex.props(styles.cut)}
          >
            <ScissorsIcon size={14} aria-hidden />
            {m.row_cutHere()}
            <span aria-hidden {...stylex.props(styles.cutLine)} />
          </button>
        )}
        <span {...stylex.props(styles.line)}>
          {body.slice(begins, places[n] ?? body.length).trim()}
        </span>
      </Fragment>
    ))
  }

  const topicLine = (): ReactNode =>
    writing?.on === 'topic' ? (
      <RowWriter
        words={ownTopic}
        at={writing.at}
        label={m.row_topic({ name })}
        oneLine
        onDone={(words) => hand?.say(uid, { topic: words.trim() })}
        onLeave={() => hand?.write(null)}
        onUndo={() => hand?.undo()}
      />
    ) : (
      <span data-topic="" {...stylex.props(styles.line, styles.names, writes && styles.writes)}>
        {topicWords(ownTopic)}
      </span>
    )

  const number =
    writing?.on === 'label' ? (
      <span {...stylex.props(styles.words)}>
        <RowWriter
          words={label}
          at={label.length}
          label={m.row_number({ name })}
          oneLine
          onDone={(words) => hand?.say(uid, { label: words.trim() })}
          onLeave={() => hand?.write(null)}
        />
      </span>
    ) : (
      (label !== '' || count !== null) && (
        <button
          type="button"
          data-number=""
          tabIndex={writes ? 0 : -1}
          aria-label={m.row_choose({ name })}
          aria-pressed={chosen !== false}
          {...stylex.props(
            styles.number,
            top && label !== '' && styles.numberTop,
            !writes && styles.plain,
            /^[（〔【]/u.test(label) && styles.bracket,
            label.length <= 6 && styles.short,
            label === '' && styles.count,
          )}
        >
          {label || count}
        </button>
      )
    )
  const over = hot || chosen !== false || writing !== null || cutting || now !== null
  const Heading = depth === 0 ? 'h3' : 'h4'
  return (
    <div
      data-testid="clause"
      data-clause={uid}
      data-kind={kind}
      data-depth={depth}
      data-chosen={chosen !== false || undefined}
      {...stylex.props(
        styles.row,
        section
          ? styles.seat(0, 0, 0, 0)
          : styles.seat(
              seat.from,
              seat.room,
              Math.min(3, seat.deep) * 12,
              // letters are larger there
              Math.min(Math.round(seat.room * 1.12), 80),
            ),
        top && !first && styles.top,
        section && styles.headingRow,
        section && first && styles.headingFirst,
        over && styles.shown,
        hot && styles.hot,
        chosen !== false && styles.chosen,
        chosen !== false && chosen.over && styles.joinedOver,
        chosen !== false && chosen.under && styles.joinedUnder,
      )}
    >
      {section ? (
        <Heading {...stylex.props(styles.heading, depth > 0 && styles.headingInner)}>
          {number}
          <span {...stylex.props(styles.words)}>
            {writing?.on === 'topic' ? (
              topicLine()
            ) : (
              <span data-topic="" {...stylex.props(styles.line, writes && styles.writes)}>
                {topicWords(topic)}
              </span>
            )}
          </span>
        </Heading>
      ) : (
        <>
          {number}
          <div {...stylex.props(styles.words, source !== '' && styles.sourced)}>
            <div {...stylex.props(styles.body)}>
              {ownTopic !== '' && topicLine()}
              {cutting
                ? cuts()
                : body === '' && ownTopic === ''
                  ? textBlock({ kind: 'text', text: '', from: 0, to: 0 }, 0)
                  : body !== '' &&
                    blocks.map((block, at) =>
                      block.kind === 'text' ? textBlock(block, at) : tableBlock(block, at),
                    )}
            </div>
            {source !== '' && <span {...stylex.props(styles.source)}>{source}</span>}
          </div>
        </>
      )}
      {cited > 0 && (
        <span {...stylex.props(styles.margin)}>
          <ListChecksIcon size={14} aria-hidden />
          {m.clause_uses({ count: cited })}
        </span>
      )}
      {over && tools}
    </div>
  )
})
