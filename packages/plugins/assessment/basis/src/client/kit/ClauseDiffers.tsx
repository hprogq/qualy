import * as stylex from '@stylexjs/stylex'
import { type Block, blocksOf, headsOf } from '../../charters/clause-parts.ts'
import { Cut, Differs, Now, type Side, Was } from './ChangeLine.tsx'
import { TableText } from './ClauseText.tsx'
import { tableDiff } from './table-diff.ts'

// What a clause says otherwise than it did: its paragraphs word by word, and
// its tables cell by cell.

const styles = stylex.create({ text: { display: 'block', overflowWrap: 'anywhere' } })

type Table = Extract<Block, { kind: 'table' }>['rows']

function TableDiffers({
  was,
  now,
  brief,
}: {
  readonly was: Table
  readonly now: Table
  readonly brief: boolean
}) {
  // a column more or less moves every cell: both are read as they are then
  if ((was[0]?.length ?? 0) !== (now[0]?.length ?? 0)) {
    return (
      <>
        {was.length > 0 && <TableText rows={was} cell={(_, __, text) => <Was>{text}</Was>} />}
        {now.length > 0 && <TableText rows={now} cell={(_, __, text) => <Now>{text}</Now>} />}
      </>
    )
  }
  // its head says what is in the columns, whichever rows are read
  const heads = headsOf(now)
  const pairs = tableDiff(was, now).filter(({ how }, at) => !brief || at < heads || how !== 'same')
  return (
    <TableText
      rows={pairs.map((pair) => pair.now ?? pair.was)}
      cell={(row, column, text) => {
        const pair = pairs[row]!
        if (pair.how === 'same' || text === '') {
          return pair.how === 'changed' && pair.was[column] ? <Was>{pair.was[column]}</Was> : text
        }
        if (pair.how === 'added') return <Now>{text}</Now>
        if (pair.how === 'removed') return <Was>{text}</Was>
        return <Differs was={pair.was[column] ?? ''} now={text} />
      }}
    />
  )
}

const same = (one: Block, other: Block): boolean =>
  one.kind === 'text' && other.kind === 'text'
    ? one.text === other.text
    : one.kind === 'table' &&
      other.kind === 'table' &&
      JSON.stringify(one.rows) === JSON.stringify(other.rows)

/** one of two tables that stand beside each other */
function TableSide({ was, now, side }: { was: Table; now: Table; side: Side }) {
  const own = side === 'was' ? was : now
  if (own.length === 0) return null
  const Mark = side === 'was' ? Cut : Now
  // a column more or less moves every cell: all of it is read as it is then
  if ((was[0]?.length ?? 0) !== (now[0]?.length ?? 0))
    return <TableText rows={own} cell={(_, __, text) => <Mark>{text}</Mark>} />
  const pairs = tableDiff(was, now).filter(
    (pair) => pair[side] !== undefined && pair[side] !== null,
  )
  return (
    <TableText
      rows={pairs.map((pair) => pair[side]!)}
      cell={(row, column, text) => {
        const pair = pairs[row]!
        if (pair.how === 'same') return text
        if (pair.how !== 'changed') return text === '' ? text : <Mark>{text}</Mark>
        return <Differs side={side} was={pair.was?.[column] ?? ''} now={pair.now?.[column] ?? ''} />
      }}
    />
  )
}

/** one of two texts that stand beside each other, with what is otherwise in it marked */
function ClauseSide({ was, now, side }: { was: string; now: string; side: Side }) {
  const [before, after] = [blocksOf(was), blocksOf(now)]
  const [own, others] = side === 'was' ? [before, after] : [after, before]
  const alike =
    before.length === after.length && before.every(({ kind }, at) => kind === after[at]!.kind)
  /** the words of the other text there are to hold this part against */
  const wordsOf = (blocks: readonly Block[]) =>
    blocks.flatMap((block) => (block.kind === 'text' ? [block.text] : [])).join('\n')
  if (!alike)
    return (
      <>
        <span {...stylex.props(styles.text)}>
          <Differs side={side} was={wordsOf(before)} now={wordsOf(after)} />
        </span>
        {own.map(
          (block, at) =>
            block.kind === 'table' && (
              <TableSide
                key={at}
                side={side}
                was={side === 'was' ? block.rows : []}
                now={side === 'now' ? block.rows : []}
              />
            ),
        )}
      </>
    )
  return own.map((block, at) => {
    const other = others[at]!
    if (block.kind === 'table' && other.kind === 'table') {
      const [one, two] = side === 'was' ? [block.rows, other.rows] : [other.rows, block.rows]
      return <TableSide key={at} side={side} was={one} now={two} />
    }
    const [one, two] = [block, other].map((part) => (part.kind === 'text' ? part.text : ''))
    return (
      <span key={at} {...stylex.props(styles.text)}>
        <Differs
          side={side}
          was={(side === 'was' ? one : two) ?? ''}
          now={(side === 'was' ? two : one) ?? ''}
        />
      </span>
    )
  })
}

export function ClauseDiffers({
  was,
  now,
  brief = false,
  alone = false,
  side,
}: {
  readonly was: string
  readonly now: string
  /** what stayed is only read as far as it takes to know where the change is */
  readonly brief?: boolean
  /** what it said before stands beside it already */
  readonly alone?: boolean
  /** the other of the two stands beside it, marked as well */
  readonly side?: Side
}) {
  if (side !== undefined) return <ClauseSide side={side} was={was} now={now} />
  const [before, after] = [blocksOf(was), blocksOf(now)]
  const alike =
    before.length === after.length && before.every(({ kind }, at) => kind === after[at]!.kind)
  if (alike) {
    return after.map((block, at) => {
      const other = before[at]!
      // of several parts only those are read that something became of
      if (brief && after.length > 1 && same(other, block)) return null
      return block.kind === 'table' && other.kind === 'table' ? (
        <TableDiffers key={at} was={other.rows} now={block.rows} brief={brief} />
      ) : (
        <span key={at} {...stylex.props(styles.text)}>
          <Differs
            was={other.kind === 'text' ? other.text : ''}
            now={block.kind === 'text' ? block.text : ''}
            brief={brief}
            alone={alone}
          />
        </span>
      )
    })
  }
  // a table that came or went: what is said in words is held together, and the tables by themselves
  const words = (blocks: readonly Block[]) =>
    blocks.flatMap((block) => (block.kind === 'text' ? [block.text] : [])).join('\n')
  const tables = (blocks: readonly Block[]) =>
    blocks.flatMap((block) => (block.kind === 'table' ? [block.rows] : []))
  const [old, fresh] = [tables(before), tables(after)]
  return (
    <>
      <span {...stylex.props(styles.text)}>
        <Differs was={words(before)} now={words(after)} brief={brief} alone={alone} />
      </span>
      {Array.from({ length: Math.max(old.length, fresh.length) }, (_, at) => (
        <TableDiffers key={at} was={old[at] ?? []} now={fresh[at] ?? []} brief={brief} />
      ))}
    </>
  )
}
