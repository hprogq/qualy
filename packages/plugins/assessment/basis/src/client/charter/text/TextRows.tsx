import { type ReactNode, useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { placesOf } from '../../../charters/places.ts'
import { headsOthers, isTop } from '../../../charters/tree.ts'
import type { Doubt } from '../../api.ts'
import { Facts } from '../../kit/Facts.tsx'
import { clauseName } from '../clause-names.ts'
import { mayMerge, mayMove } from './acts.ts'
import { ClauseRow } from './ClauseRow.tsx'
import { stretchesOf, wordsOf } from '../../../search/words.ts'
import { cutsIn } from './cuts.ts'
import { doubtsAt } from './doubts.ts'
import { seatsOf } from './layout.ts'
import { RowTools } from './RowTools.tsx'
import { isLoose, type Paragraph, paragraphsNamed, paragraphsOn } from './paragraphs.ts'
import type { Row, Text } from './state.ts'
import { type Hand, withUnder } from './use-hand.ts'
import { paper } from './widths.stylex.ts'
import * as m from '#messages'

const styles = stylex.create({
  text: {
    position: 'relative',
    boxSizing: 'border-box',
    paddingBlock: '20px 64px',
    paddingInline: { default: '28px 26px', [breakpoints.phone]: '18px 18px' },
    fontSize: { default: 14.5, [breakpoints.phone]: 16 },
    lineHeight: { default: '25px', [breakpoints.phone]: '28px' },
    outline: 'none',
  },
  // read by itself, no wider than a line is easy to follow, with room beside it for who goes by it
  readable: {
    maxWidth: 774,
    marginInlineStart: { default: 'auto', [paper.roomy]: 'max(68px, calc(50% - 455px))' },
    marginInlineEnd: { default: 'auto', [paper.roomy]: 0 },
    paddingBlockStart: 30,
  },
  title: {
    margin: 0,
    fontSize: { default: 21, [breakpoints.phone]: 22 },
    lineHeight: '31px',
    fontWeight: 600,
    letterSpacing: '-0.01em',
    textWrap: 'balance',
  },
  facts: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    marginBlock: '5px 0',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  head: { marginBlockEnd: 18 },
  nothing: { margin: 0, paddingBlock: 40, color: tokens.mutedForeground },
})

const NO_WORDS: readonly string[] = []
const NO_DOUBTS: readonly never[] = []
const NO_PARAGRAPHS: readonly Paragraph[] = []

/** what one of them may do, or undefined where that is nothing for it */
const mayOf = (text: Text, row: Row, at: number) => {
  const own = new Set([row.uid])
  const top = row.kind === 'section' || isTop(text.rows, at)
  return {
    out: mayMove(text, own, -1),
    in: mayMove(text, own, 1),
    ...(row.kind === 'section' ? {} : { split: cutsIn(row.body).length > 0 }),
    merge: mayMerge(text, own),
    ...(top ? { turn: true } : {}),
    leave: true,
  }
}

/**
 * The text of a charter, clause under clause, as it is read and as it is
 * written on.
 */
export function TextRows({
  text,
  hand,
  writes,
  title,
  facts,
  find = '',
  doubts = NO_DOUBTS,
  now = null,
  said,
  window,
  readable = false,
  toolsOf,
  paragraphs = NO_PARAGRAPHS,
  bold,
}: {
  readonly text: Text
  readonly hand: Hand
  readonly writes: boolean
  readonly title: string
  /** what stands under its name: its number, and since when it holds */
  readonly facts: readonly string[]
  readonly find?: string
  readonly doubts?: readonly Doubt[]
  /** the place that is asked about */
  readonly now?: string | null
  /** what a line of the file says, as far as that is known */
  readonly said?: ((line: string) => string | undefined) | undefined
  readonly window?: ((place: ReactNode) => ReactNode) | undefined
  /** it is read by itself, and who goes by a clause is said beside it */
  readonly readable?: boolean
  /** what may be done with a clause that is only read */
  readonly toolsOf?: ((row: Row, name: string) => ReactNode) | undefined
  /** the paragraphs of its file, where most of that has no numbers */
  readonly paragraphs?: readonly Paragraph[]
  /** words that are set to be seen first, by the clause they stand in */
  readonly bold?: ReadonlyMap<string, readonly string[]>
}) {
  const { rows } = text
  /** nothing in it has a number: its paragraphs are counted, as they stand in the file */
  const counted = isLoose(text, paragraphs)
  const seats = useMemo(
    () => (counted ? rows.map(() => ({ from: 0, room: 38, deep: 0 })) : seatsOf(rows)),
    [rows, counted],
  )
  const seatOf = useMemo(
    () => new Map(paragraphs.flatMap(({ lines, seat }) => lines.map((line) => [line, seat]))),
    [paragraphs],
  )
  const names = useMemo(() => {
    const places = placesOf(rows.map((row) => ({ ...row, id: row.uid })))
    return rows.map((row) =>
      row.kind === 'section'
        ? [row.label, row.topic].filter((one) => one !== '').join(' ')
        : clauseName({ ...row, ...places.get(row.uid)! }),
    )
  }, [rows])
  const asked = useMemo(() => doubtsAt(rows, doubts, said), [rows, doubts, said])
  /** it stands in none of the clauses, and is asked about where the text is called what it is */
  const loose =
    now !== null && !rows.some(({ uid }) => asked.get(uid)?.some(({ doubt }) => doubt.id === now))
  // what is chosen has all that stands under it with it
  const chosen = useMemo(() => withUnder(rows, hand.chosen), [rows, hand.chosen])
  const several = hand.chosen.size > 1
  // what was typed is looked for as it stands, and by its words where nothing says it like that
  const words = useMemo(() => {
    const phrase = find.trim()
    if (phrase === '') return NO_WORDS
    const whole = [phrase]
    return rows.some(({ topic, body }) => stretchesOf(`${topic}\n${body}`, whole).length > 0)
      ? whole
      : wordsOf(phrase)
  }, [rows, find])
  const numbered = rows.findIndex(({ label }) => label !== '')
  return (
    <div
      data-testid="charter-text"
      data-text=""
      tabIndex={-1}
      {...hand.listens}
      {...stylex.props(styles.text, readable && styles.readable)}
    >
      <header {...stylex.props(styles.head)}>
        <h1 {...stylex.props(styles.title)}>
          {loose && window !== undefined ? window(<span>{title}</span>) : title}
        </h1>
        {facts.length > 0 && (
          <p {...stylex.props(styles.facts)}>
            <Facts facts={facts} />
          </p>
        )}
      </header>
      {rows.length === 0 && <p {...stylex.props(styles.nothing)}>{m.text_nothing()}</p>}
      {rows.map((row, at) => {
        const { uid } = row
        const here = chosen.has(uid)
        const writing = hand.writing?.uid === uid ? hand.writing : null
        const own = asked.get(uid) ?? NO_DOUBTS
        const isNow = own.some(({ doubt }) => doubt.id === now) ? now : null
        const hot = hand.hot === uid
        const alone = hand.chosen.size === 1 && hand.chosen.has(uid)
        const shows = !several && (hand.hot === null ? alone : hot) && hand.cutting === null
        return (
          <ClauseRow
            key={uid}
            row={row}
            seat={seats[at]!}
            name={names[at]!}
            top={isTop(rows, at)}
            first={at === 0}
            names={headsOthers(rows, at)}
            preamble={numbered > 0 && at < numbered && row.kind === 'clause' && row.depth === 0}
            find={words}
            hot={hot && !here}
            chosen={
              here
                ? {
                    over: at > 0 && chosen.has(rows[at - 1]!.uid),
                    under: at < rows.length - 1 && chosen.has(rows[at + 1]!.uid),
                  }
                : false
            }
            writing={writing}
            cutting={hand.cutting === uid}
            doubts={own}
            now={isNow}
            window={isNow === null ? undefined : window}
            tools={
              shows ? (
                writes ? (
                  <RowTools
                    where={names[at]!}
                    may={mayOf(text, row, at)}
                    onAct={(act) => hand.act(act, new Set([uid]))}
                  />
                ) : (
                  toolsOf?.(row, names[at]!)
                )
              ) : null
            }
            cited={readable ? row.uses : 0}
            count={counted ? (seatOf.get(row.lines[0] ?? '') ?? null) : null}
            source={
              row.origin === 'drafted' ? paragraphsNamed(paragraphsOn(paragraphs, row.lines)) : ''
            }
            bold={bold?.get(uid)}
            hand={writes ? hand.rows : null}
          />
        )
      })}
    </div>
  )
}
