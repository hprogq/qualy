import { type ItemChecking, makeItemChecking } from './checking.ts'
import { makeItemDefinition } from './definition.ts'
import type { ItemDeps } from './deps.ts'
import { type ItemEditing, makeItemEditing } from './editing.ts'
import { type GroupMethods, makeGroupMethods } from './groups.ts'
import { type ItemLifecycle, makeItemLifecycle } from './lifecycle.ts'
import { makePaperMethods, type PaperMethods } from './paper.ts'
import { type ItemReading, makeItemReading } from './reading.ts'
import { makeStranding } from './stranding.ts'

// What a batch asks, managed: the score tree (one level of it), the items on
// it, and the immutable revisions their configuration moves through.
//
// The save algorithm is the whole point of the module. A configuration is
// checked against everything it cites - driver, scoring references, review
// policy - and then against every live entry that would have to be read
// under it; only then does it become the next revision. Nothing is ever
// updated in place: fixing a configuration is appending the next one.

export interface ItemMethods
  extends ItemReading, ItemEditing, ItemLifecycle, GroupMethods, ItemChecking, PaperMethods {}

export const makeItemMethods = (deps: ItemDeps): ItemMethods => {
  const definition = makeItemDefinition(deps)
  const stranding = makeStranding(deps)
  return {
    ...makeItemReading(deps),
    ...makeItemEditing(deps, definition, stranding),
    ...makeItemLifecycle(deps, definition),
    ...makeGroupMethods(deps),
    ...makeItemChecking(deps, definition, stranding),
    ...makePaperMethods(deps),
  }
}
