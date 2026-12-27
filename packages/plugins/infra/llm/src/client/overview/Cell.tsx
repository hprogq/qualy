import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useArrival } from '@qualy/ui/use-arrival'
import { grid } from './grid.ts'

/** a part of the overview under a name of its own, on one side of it or the other */
export function Cell({
  side,
  name,
  note,
  tools,
  children,
  ...marks
}: {
  side: 'left' | 'right'
  name?: string
  note?: ReactNode
  tools?: ReactNode
  children: ReactNode
  'data-testid'?: string
}) {
  const arrival = useArrival()
  return (
    <section
      {...(name === undefined ? {} : { 'aria-label': name })}
      {...marks}
      {...stylex.props(side === 'left' ? grid.left : grid.right, arrival)}
    >
      {name !== undefined && (
        <div {...stylex.props(grid.head)}>
          <h3 {...stylex.props(grid.name)}>{name}</h3>
          {note !== undefined && <span {...stylex.props(grid.note)}>{note}</span>}
          {tools !== undefined && <span {...stylex.props(grid.tools)}>{tools}</span>}
        </div>
      )}
      {children}
    </section>
  )
}

/** a line across both sides, or only between two that have come to stand under each other */
export function Rule({ folded = false }: { folded?: boolean }) {
  return <div aria-hidden {...stylex.props(grid.rule, folded && grid.fold)} />
}
