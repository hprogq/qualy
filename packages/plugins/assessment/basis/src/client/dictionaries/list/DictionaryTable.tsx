import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { LibraryTable } from '@qualy/web-table/library-table'
import type { ListedDictionary } from '../../api.ts'
import { StateWord } from '../../kit/StateWord.tsx'
import { usePublished } from '../../words/use-published.ts'
import * as m from '#messages'

const styles = stylex.create({
  state: { flexShrink: 0, fontSize: 13, color: tokens.surfaceMutedForeground },
  quiet: { color: tokens.surfaceMutedForeground },
})

/** what has to be said of one that is not simply in force; there is no column for it */
function Standing({ of: { withdrawn, revising } }: { readonly of: ListedDictionary }) {
  if (!withdrawn && !revising) return null
  return (
    <span {...stylex.props(styles.state)}>
      <StateWord tone={withdrawn ? 'past' : 'due'}>
        {withdrawn ? m.dictionaries_withdrawn() : m.dictionary_changedSince()}
      </StateWord>
    </span>
  )
}

/** the dictionaries in force, each with the first of what is in it */
export function DictionaryTable({
  dictionaries,
  oldest,
  onTurn,
  onOpen,
}: {
  /** missing for as long as they are on their way */
  readonly dictionaries: readonly ListedDictionary[] | undefined
  readonly oldest: boolean
  readonly onTurn: () => void
  readonly onOpen: (id: string) => void
}) {
  const published = usePublished()
  const columnsOf = ({ columns }: ListedDictionary) => columns.join(m.words_and())
  return (
    <LibraryTable
      whole
      name={m.charter_name()}
      testId={{ table: 'dictionaries', row: 'dictionary' }}
      rows={dictionaries?.map((one) => ({
        ...one,
        description: one.few.join(m.words_and()),
        tag: <Standing of={one} />,
        quiet: one.withdrawn,
      }))}
      onOpen={onOpen}
      columns={[
        {
          key: 'columns',
          name: m.dictionaries_columns(),
          width: 236,
          yields: 'first',
          cell: (one) => <span {...stylex.props(styles.quiet)}>{columnsOf(one)}</span>,
          said: columnsOf,
        },
        {
          key: 'unit',
          name: m.charter_unit(),
          width: 138,
          yields: 'later',
          cell: ({ unit }) => unit.name,
          said: ({ unit }) => unit.name,
        },
        {
          key: 'rows',
          name: m.dictionaries_rows(),
          width: 76,
          ends: true,
          cell: ({ rows }) => m.rail_many({ count: rows }),
        },
        {
          key: 'uses',
          name: m.charter_uses(),
          width: 88,
          yields: 'sooner',
          ends: true,
          cell: ({ uses }) => (uses === 0 ? '–' : uses),
        },
        {
          key: 'published',
          name: m.charter_published(),
          width: 156,
          ends: true,
          order: {
            way: oldest ? 'ascending' : 'descending',
            label: oldest ? m.order_newest() : m.order_oldest(),
            onTurn,
          },
          cell: ({ publishedAt }) => published(publishedAt),
        },
      ]}
    />
  )
}
