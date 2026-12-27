import * as stylex from '@stylexjs/stylex'
import { SearchIcon } from 'lucide-react'
import { Input } from '@qualy/ui/input'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import type { UnitTree } from './use-unit-tree.ts'
import * as m from '#messages'

const styles = stylex.create({
  glyph: { width: 14, height: 14 },
  field: { height: { default: 34, [breakpoints.phone]: 44 } },
})

/** the field that finds one of the units of a tree by its name */
export function UnitSeek({
  tree,
  autoFocus = false,
}: {
  tree: Pick<UnitTree, 'sought' | 'setSought'>
  autoFocus?: boolean
}) {
  return (
    <Input
      type="search"
      aria-label={m.unitName()}
      placeholder={m.unitName()}
      autoFocus={autoFocus}
      value={tree.sought}
      onChange={(event) => tree.setSought(event.target.value)}
      lead={<SearchIcon aria-hidden {...stylex.props(styles.glyph)} />}
      className={stylex.props(styles.field).className}
    />
  )
}
