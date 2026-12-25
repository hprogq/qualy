import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Column } from './column.ts'
import { Marked } from './Marked.tsx'
import type { ColumnWords } from './use-column-words.ts'
import * as m from '#messages'

const styles = stylex.create({ blank: { color: tokens.mutedForeground } })

/** what a claim says in one of its question's fields */
export function FieldCell({
  column,
  said,
  sought,
  words,
}: {
  column: Column
  said: string | undefined
  /** the words being looked for, picked out where they are */
  sought: string
  words: ColumnWords
}) {
  if (said === undefined) return <span {...stylex.props(styles.blank)}>{m.claims_blank()}</span>
  // a figure stands as it was typed: how many places it was given to is part of it
  const text = column.kind === 'number' ? said : words.value(column, said)
  return column.kind === 'text' || column.kind === 'choice' ? (
    <Marked text={text} sought={sought} />
  ) : (
    <>{text}</>
  )
}
