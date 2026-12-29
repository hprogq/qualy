import * as stylex from '@stylexjs/stylex'
import { type Block, blocksOf, headsOf } from '../../charters/clause-parts.ts'
import { Differs, Now, Was } from './ChangeLine.tsx'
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

export function ClauseDiffers({
  was,
  now,
  brief = false,
  alone = false,
}: {
  readonly was: string
  readonly now: string
  /** what stayed is only read as far as it takes to know where the change is */
  readonly brief?: boolean
  /** what it said before stands beside it already */
  readonly alone?: boolean
}) {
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
