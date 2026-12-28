import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '@qualy/web-runtime/when'
import { LibraryTable } from '@qualy/web-table/library-table'
import type { ListedDictionary } from '../../api.ts'
import { Tag } from '../../kit/Tag.tsx'
import * as m from '#messages'

const styles = stylex.create({
  tags: { display: 'inline-flex', flexShrink: 0, gap: 6 },
  quiet: { color: tokens.mutedForeground },
})

/** what has to be said of one first; there is room for no more beside its name */
const standing = ({ withdrawn, published, repeated, changes }: ListedDictionary) => {
  if (withdrawn) return <Tag>{m.dictionaries_withdrawn()}</Tag>
  if (!published) return <Tag tone="due">{m.dictionaries_unpublished()}</Tag>
  if (repeated > 0) return <Tag tone="due">{m.dictionaries_repeated({ count: repeated })}</Tag>
  return changes > 0 ? <Tag tone="due">{m.dictionaries_changed({ count: changes })}</Tag> : null
}

/** how one stands, where there is anything to say of it */
export function DictionaryTags({ dictionary }: { readonly dictionary: ListedDictionary }) {
  const said = standing(dictionary)
  if (said === null && !dictionary.offered) return null
  return (
    <span {...stylex.props(styles.tags)}>
      {said}
      {dictionary.offered && <Tag tone="line">{m.charter_offered()}</Tag>}
    </span>
  )
}

export function DictionaryTable({
  dictionaries,
  onOpen,
}: {
  readonly dictionaries: readonly ListedDictionary[] | undefined
  readonly onOpen: (id: string) => void
}) {
  const when = useWhen()
  return (
    <LibraryTable
      name={m.dictionaries_column()}
      testId={{ table: 'dictionaries', row: 'dictionary' }}
      rows={dictionaries?.map((one) => ({
        ...one,
        description: null,
        tag: <DictionaryTags dictionary={one} />,
      }))}
      onOpen={onOpen}
      columns={[
        { key: 'unit', name: m.charter_unit(), width: 132, cell: ({ unit }) => unit.name },
        {
          key: 'rows',
          name: m.dictionaries_rows(),
          width: 82,
          cell: ({ rows }) => m.rail_many({ count: rows }),
        },
        {
          key: 'columns',
          name: m.dictionaries_columns(),
          width: 236,
          yields: 'sooner',
          cell: ({ columns }) => (
            <span {...stylex.props(styles.quiet)}>{columns.join(m.words_and())}</span>
          ),
          said: ({ columns }) => columns.join(m.words_and()),
        },
        {
          key: 'uses',
          name: m.charter_uses(),
          width: 88,
          yields: 'later',
          cell: ({ uses }) => (uses === 0 ? null : uses),
        },
        {
          key: 'at',
          name: m.dictionaries_updated(),
          width: 116,
          cell: ({ updatedAt }) => when.day(Date.parse(updatedAt)),
        },
      ]}
    />
  )
}
