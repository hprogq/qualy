import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ContentsLine } from '@qualy/ui/folio'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { UnitTree } from './use-unit-tree.ts'
import * as m from '#messages'

// The units as the contents of a page: a tree that folds, or the ones a few
// words name. A press on a line opens the unit; its arrow folds it.

const styles = stylex.create({
  none: {
    margin: 0,
    paddingBlock: 12,
    paddingInline: { default: 12, [breakpoints.phone]: 10 },
    fontSize: 13,
    color: tokens.mutedForeground,
  },
})

export function UnitTreeLines({
  tree,
  chosen,
  figure,
  quiet,
  onPick,
}: {
  tree: UnitTree
  chosen: string | null
  /** what stands at the end of a unit's line */
  figure?: ((unit: { readonly id: string; readonly within: number }) => ReactNode) | undefined
  /** a unit with nothing of what is looked for */
  quiet?: (id: string) => boolean
  onPick: (id: string) => void
}) {
  if (tree.found !== null) {
    return (
      <>
        {tree.found.map((unit) => (
          <ContentsLine
            key={unit.id}
            id={unit.id}
            name={unit.name}
            {...(unit.above === '' ? {} : { under: unit.above })}
            quiet={quiet?.(unit.id) === true}
            chosen={unit.id === chosen}
            {...(figure === undefined ? {} : { figure: figure(unit) })}
            onPick={() => onPick(unit.id)}
          />
        ))}
        {tree.found.length === 0 && <p {...stylex.props(styles.none)}>{m.noUnit()}</p>}
        {tree.more > 0 && <p {...stylex.props(styles.none)}>{m.unitsMore({ count: tree.more })}</p>}
      </>
    )
  }
  return tree.lines.map((line) => (
    <ContentsLine
      key={line.id}
      id={line.id}
      name={line.name}
      depth={line.depth}
      strong={line.depth === 0 && line.open !== null}
      quiet={quiet?.(line.id) === true}
      chosen={line.id === chosen}
      {...(figure === undefined ? {} : { figure: figure(line) })}
      {...(line.open === null
        ? tree.nested && { fold: null }
        : {
            fold: {
              open: line.open,
              label: (line.open ? m.unitFold : m.unitUnfold)({ name: line.name }),
              onToggle: line.onTurn,
            },
          })}
      onPick={() => onPick(line.id)}
    />
  ))
}
