import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Tag } from '@qualy/ui/screen'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

// Where somebody stands, from the top of the organization down to their own
// unit, each with the kind of unit it is and whatever is told of it there.

const styles = stylex.create({
  way: { margin: 0, padding: 0, listStyle: 'none' },
  step: {
    position: 'relative',
    display: 'grid',
    gridTemplateColumns: '14px minmax(0, 1fr)',
    columnGap: 12,
    paddingBlockEnd: { default: 10, ':last-child': 0 },
  },
  knot: {
    display: 'block',
    width: 9,
    height: 9,
    marginBlockStart: 7,
    borderRadius: 5,
    backgroundColor: tokens.surface,
    boxShadow: `inset 0 0 0 2px color-mix(in oklab, ${tokens.foreground} 28%, transparent)`,
  },
  here: { backgroundColor: tokens.foreground, boxShadow: 'none' },
  rule: {
    position: 'absolute',
    insetInlineStart: 4,
    insetBlockStart: 20,
    insetBlockEnd: -7,
    width: 1,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 20%, transparent)`,
  },
  words: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 9,
    rowGap: 2,
    fontSize: 14,
    lineHeight: '23px',
  },
  above: { color: tokens.surfaceMutedForeground },
  strong: { fontWeight: 600 },
  kind: { fontSize: 13, color: tokens.mutedForeground },
})

export interface UnitStep {
  readonly id: string
  readonly name: string
  readonly kind?: string | undefined
  /** the unit they stand at */
  readonly own?: boolean
  /** something is told of it under its name */
  readonly under?: ReactNode
  /** it stands by itself, and not below the one before it */
  readonly apart?: boolean
}

export function UnitSteps({ steps }: { steps: readonly UnitStep[] }) {
  return (
    <ol data-testid="unit-steps" {...stylex.props(styles.way)}>
      {steps.map(({ id, name, kind, own = false, under }, at) => {
        const next = steps[at + 1]
        return (
          <li key={id} data-unit={id} data-own={own || undefined} {...stylex.props(styles.step)}>
            <span aria-hidden>
              <span {...stylex.props(styles.knot, own && styles.here)} />
              {next !== undefined && next.apart !== true && <span {...stylex.props(styles.rule)} />}
            </span>
            <div>
              <span {...stylex.props(styles.words)}>
                <span {...stylex.props(own || under !== undefined ? styles.strong : styles.above)}>
                  {name}
                </span>
                {kind !== undefined && <span {...stylex.props(styles.kind)}>{kind}</span>}
                {own && <Tag>{m.unitOwn()}</Tag>}
              </span>
              {under}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
