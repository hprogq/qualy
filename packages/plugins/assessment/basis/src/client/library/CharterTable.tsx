import { LibraryTable } from '@qualy/web-table/library-table'
import type { ListedCharter } from '../api.ts'
import { StateWord } from '../kit/StateWord.tsx'
import { usePublished } from '../words/use-published.ts'
import { standingOf } from './standing-of.ts'
import * as m from '#messages'

/** the charters in force, and after them those that no longer are */
export function CharterTable({
  charters,
  oldest,
  onTurn,
  onOpen,
}: {
  /** missing for as long as they are on their way */
  readonly charters: readonly ListedCharter[] | undefined
  readonly oldest: boolean
  readonly onTurn: () => void
  readonly onOpen: (id: string) => void
}) {
  const published = usePublished()
  return (
    <LibraryTable
      whole
      name={m.charter_name()}
      testId={{ table: 'charters', row: 'charter' }}
      rows={charters?.map((one) => ({
        ...one,
        name: one.title,
        description: one.code,
        quiet: one.withdrawn,
      }))}
      onOpen={onOpen}
      columns={[
        {
          key: 'unit',
          name: m.charter_unit(),
          width: 138,
          yields: 'later',
          cell: ({ unit }) => unit.name,
          said: ({ unit }) => unit.name,
        },
        {
          key: 'state',
          name: m.charter_state(),
          width: 150,
          cell: (one) => {
            const { words, tone } = standingOf(one)
            return <StateWord tone={tone}>{words}</StateWord>
          },
        },
        {
          key: 'clauses',
          name: m.view_clauses(),
          width: 64,
          yields: 'first',
          ends: true,
          cell: ({ clauses }) => clauses,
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
