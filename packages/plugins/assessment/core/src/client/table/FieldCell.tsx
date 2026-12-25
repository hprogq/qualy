import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Column } from './column.ts'
import { Marked } from './Marked.tsx'
import type { ColumnWords } from './use-column-words.ts'
import * as m from '#messages'

const styles = stylex.create({
  blank: { color: tokens.mutedForeground },
  // what was filed, before what it was determined as
  was: { color: tokens.mutedForeground },
  arrow: { marginInline: 5, color: tokens.mutedForeground },
  now: { fontWeight: 600 },
})

/** what a claim says in one of its question's fields */
export function FieldCell({
  column,
  said,
  was,
  sought,
  words,
}: {
  column: Column
  said: string | undefined
  /** what was filed, where it was determined as something else */
  was?: string | undefined
  /** the words being looked for, picked out where they are */
  sought: string
  words: ColumnWords
}) {
  // what only a reviewer says is not left blank by anybody: it is not said yet
  if (said === undefined)
    return column.staff === true ? null : (
      <span {...stylex.props(styles.blank)}>{m.claims_blank()}</span>
    )
  // a figure stands as it was typed: how many places it was given to is part of it
  const wordOf = (one: string) => (column.kind === 'number' ? one : words.value(column, one))
  const text = wordOf(said)
  if (was !== undefined)
    return (
      <span data-testid="cell-moved" title={m.table_moved()}>
        <span {...stylex.props(styles.was)}>{wordOf(was)}</span>
        <span {...stylex.props(styles.arrow)}>→</span>
        <span {...stylex.props(styles.now)}>{text}</span>
      </span>
    )
  return column.kind === 'text' || column.kind === 'choice' ? (
    <Marked text={text} sought={sought} />
  ) : (
    <>{text}</>
  )
}
