import { HandLine } from '@qualy/ui/folio'
import { useWhen } from '@qualy/web-runtime/when'
import { Marked } from '@qualy/web-table/marked'
import type { PersonLine } from './frame.ts'
import { StateMark } from './StateMark.tsx'
import * as m from '#messages'

/** people as the lines of a list in the hand */
export function PeopleLines({
  people,
  sought,
  onOpen,
}: {
  people: readonly PersonLine[]
  sought: string
  onOpen: (id: string) => void
}) {
  const when = useWhen()
  return people.map((row) => (
    <HandLine
      key={row.id}
      data-row={row.id}
      name={<Marked text={row.displayName} sought={sought} />}
      beside={row.businessNo}
      under={
        row.roles.length === 0
          ? row.unit.name
          : m.people_line({
              unit: row.unit.name,
              roles: row.roles.map(({ name }) => name).join(m.numbers_and()),
            })
      }
      end={
        row.state !== 'active' ? (
          <StateMark state={row.state} />
        ) : row.lastSignInAt === null ? (
          ''
        ) : (
          when.lately(Date.parse(row.lastSignInAt))
        )
      }
      onOpen={() => onOpen(row.id)}
    />
  ))
}
