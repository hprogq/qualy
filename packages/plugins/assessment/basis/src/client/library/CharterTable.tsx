import * as stylex from '@stylexjs/stylex'
import { LibraryTable } from '@qualy/web-table/library-table'
import type { ListedCharter } from '../api.ts'
import { Tag } from '../kit/Tag.tsx'
import { useDay } from '../words/use-day.ts'
import * as m from '#messages'

const styles = stylex.create({
  tags: { display: 'inline-flex', flexShrink: 0, gap: 6 },
})

/** how one stands, where there is anything to say of it */
export function CharterTags({ charter }: { readonly charter: ListedCharter }) {
  const { withdrawn, upcoming, revising, offered } = charter
  if (!withdrawn && !upcoming && !revising && !offered) return null
  return (
    <span {...stylex.props(styles.tags)}>
      {withdrawn ? (
        <Tag>{m.charter_withdrawn()}</Tag>
      ) : (
        upcoming && <Tag>{m.charter_upcoming()}</Tag>
      )}
      {revising && <Tag tone="due">{m.charter_revising()}</Tag>}
      {offered && <Tag tone="line">{m.charter_offered()}</Tag>}
    </span>
  )
}

export function CharterTable({
  charters,
  onOpen,
}: {
  readonly charters: readonly ListedCharter[] | undefined
  readonly onOpen: (id: string) => void
}) {
  const day = useDay()
  return (
    <LibraryTable
      name={m.charter_column()}
      testId={{ table: 'charters', row: 'charter' }}
      rows={charters?.map((one) => ({
        ...one,
        name: one.title,
        description: null,
        tag: <CharterTags charter={one} />,
      }))}
      onOpen={onOpen}
      columns={[
        { key: 'unit', name: m.charter_unit(), width: 148, cell: ({ unit }) => unit.name },
        {
          key: 'code',
          name: m.charter_code(),
          width: 178,
          yields: 'sooner',
          cell: ({ code }) => code,
          said: ({ code }) => code ?? undefined,
        },
        {
          key: 'from',
          name: m.charter_effective(),
          width: 138,
          cell: ({ effectiveOn }) => (effectiveOn === null ? null : day(effectiveOn)),
        },
        {
          key: 'uses',
          name: m.charter_uses(),
          width: 92,
          yields: 'later',
          cell: ({ uses }) => (uses === 0 ? null : uses),
        },
      ]}
    />
  )
}
