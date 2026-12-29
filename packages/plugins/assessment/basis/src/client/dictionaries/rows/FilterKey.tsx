import * as stylex from '@stylexjs/stylex'
import { ListFilterIcon, XIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Column } from '../../../dictionaries/columns.ts'
import type { Filter, View } from '../grid/view.ts'
import type { Findings } from '../sheet/findings.ts'
import { barStyles as b } from './bar-styles.ts'
import * as m from '#messages'

const styles = stylex.create({
  line: { display: 'flex', width: '100%', alignItems: 'center', gap: 24 },
  many: {
    marginInlineStart: 'auto',
    fontSize: 13,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
})

/** what may be looked at by itself, and how much of it there is */
const filtersOf = (
  found: Findings,
): readonly (readonly [filter: Filter, name: string, many: number, words: string])[] => [
  ['blank', m.rows_blank(), found.blank, m.rows_many({ count: found.blank })],
  [
    'repeated',
    m.rows_repeated(),
    found.repeated.length,
    m.rows_groups({ count: found.repeated.length }),
  ],
  [
    'changed',
    m.rows_unpublished(),
    found.added + found.changed,
    m.rows_many({ count: found.added + found.changed }),
  ],
  ...(found.odd === 0
    ? []
    : [['odd', m.rows_misfit(), found.odd, m.rows_many({ count: found.odd })] as const]),
]

/** the rows that are looked at by themselves: chosen from a menu, and let go of with one press */
export function FilterKey({
  view,
  findings,
  columns,
  published,
  onView,
}: {
  readonly view: View
  readonly findings: Findings
  readonly columns: readonly Column[]
  /** there is something in force that it can be held against */
  readonly published: boolean
  readonly onView: (view: View) => void
}) {
  const filters = filtersOf(findings).filter(([filter]) => published || filter !== 'changed')
  if (view.filter !== null) {
    const [, name, , words] = filters.find(([filter]) => filter === view.filter) ?? []
    const column = columns.find(({ key }) => key === view.column)
    const says =
      column === undefined
        ? `${name ?? ''} ${words ?? ''}`
        : m.rows_blankOf({
            name: column.name,
            count: findings.blanks.get(column.key) ?? 0,
          })
    return (
      <Button
        variant="outline"
        data-testid="dictionary-filtered"
        aria-label={m.rows_unfilter({ name: says })}
        onClick={() => onView({ ...view, filter: null, column: null })}
      >
        <ListFilterIcon aria-hidden />
        {says}
        <XIcon aria-hidden {...stylex.props(b.clear)} />
      </Button>
    )
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" data-testid="dictionary-filter">
          <ListFilterIcon aria-hidden />
          <span {...stylex.props(b.word)}>{m.rows_filter()}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {filters.map(([filter, name, many, words]) => (
          <DropdownMenuItem
            key={filter}
            disabled={many === 0}
            onSelect={() => onView({ ...view, filter, column: null })}
          >
            <span {...stylex.props(styles.line)}>
              {name}
              <span {...stylex.props(styles.many)}>{words}</span>
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
