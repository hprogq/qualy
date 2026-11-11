import { useMemo, useState } from 'react'
import { useLocale } from '@qualy/web-i18n'
import { orgNodeOrder } from '@qualy/org-contract'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { EllipsisIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { Card, CardEmpty, CardHead, SearchField, StickyFill, TreeRow } from '@qualy/ui/screen'
import { ScrollAreaAutosize } from '@qualy/ui/scroll-area'
import * as m from '#messages'

// The units this reader may look into, as one card that runs to the bottom of
// the window and stays there while the roster beside it scrolls: how many
// there are, the way to search them, and the tree. Each row says what kind of
// unit it is and how many people the chosen reading of it holds - none is
// said as 0, because a blank in a column of numbers reads as "not counted".
//
// Whether a unit means itself or everything under it is a setting of the
// whole column rather than something changed from row to row, so it lives in
// the card's menu with the other things done to the tree as a whole.

const styles = stylex.create({
  bare: { display: 'flex', minHeight: 0, flexDirection: 'column', flexGrow: 1 },
  // in a sheet the search and the menu share one line: a control on a row of
  // its own reads as a second band, and the sheet's height is the list's
  toolsBare: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingInline: 0,
    paddingTop: 0,
  },
  tools: {
    display: 'flex',
    flexShrink: 0,
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: 8,
    paddingInline: 12,
    paddingBlock: 10,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  searchBox: { minWidth: 0, width: '100%', flexGrow: 1, flexShrink: 1 },
  card: { minHeight: 0, flexGrow: 1, flexShrink: 1, flexBasis: '0%' },
  // fills whatever the card is given on a wide window; stacked above the
  // roster on a narrow one, it keeps to part of the screen
  scroll: {
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    maxHeight: { default: null, '@media (max-width: 1023.98px)': '50vh' },
  },
  rows: { padding: 6 },
  // in a sheet the panel already says how tall it is; a ceiling of its own
  // would leave a band of nothing under a short tree
  scrollBare: { maxHeight: 'none' },
  rowsBare: { paddingInline: 0 },
})

export interface UnitNode {
  readonly id: string
  readonly name: string
  readonly parentId: string | null
  readonly sortOrder?: number | undefined
  readonly kind: string
  /** people standing at this unit itself */
  readonly own: number
  /** and at it with everything under it */
  readonly total: number
}

export function UnitTree({
  units,
  openId,
  scope,
  bare = false,
  onOpen,
  onScope,
}: {
  units: readonly UnitNode[]
  openId: string | null
  scope: 'self' | 'subtree'
  /**
   * Drawn without its card, for a sheet that is already one.
   *
   * A card inside a sheet is a second frame around the same thing: two
   * headings, two rules, two sets of gutters, and the tree itself squeezed
   * into what is left. The sheet has a title and edges of its own, so the
   * tree hands them over and keeps only its tools and its rows.
   */
  bare?: boolean
  onOpen: (id: string) => void
  onScope: (next: 'self' | 'subtree') => void
}) {
  const locale = useLocale()
  const ordered = useMemo(() => units.toSorted(orgNodeOrder(locale)), [units, locale])
  const [search, setSearch] = useState('')
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
  const term = search.trim().toLowerCase()

  const { roots, childrenOf } = useMemo(() => {
    const known = new Set(units.map((unit) => unit.id))
    const under = new Map<string, UnitNode[]>()
    const tops: UnitNode[] = []
    for (const unit of ordered) {
      // a unit whose parent this reader cannot see is a top of what they can
      if (unit.parentId === null || !known.has(unit.parentId)) tops.push(unit)
      else under.set(unit.parentId, [...(under.get(unit.parentId) ?? []), unit])
    }
    return { roots: tops, childrenOf: under }
  }, [units, ordered])

  const rows: { unit: UnitNode; depth: number }[] = []
  const walk = (unit: UnitNode, depth: number) => {
    rows.push({ unit, depth })
    if (collapsed.has(unit.id)) return
    for (const child of childrenOf.get(unit.id) ?? []) walk(child, depth + 1)
  }
  for (const root of roots) walk(root, 0)
  const matches =
    term === '' ? null : ordered.filter((unit) => unit.name.toLowerCase().includes(term))

  const row = (unit: UnitNode, depth: number, folding: boolean) => {
    const people = scope === 'self' ? unit.own : unit.total
    return (
      <TreeRow
        key={unit.id}
        name={unit.name}
        found={folding ? undefined : term}
        depth={depth}
        open={openId === unit.id}
        kind={unit.kind}
        tally={people.toLocaleString()}
        expandable={folding && (childrenOf.get(unit.id) ?? []).length > 0}
        collapsed={collapsed.has(unit.id)}
        expandLabel={m.users_foldBranch()}
        onToggle={() => {
          const next = new Set(collapsed)
          if (!next.delete(unit.id)) next.add(unit.id)
          setCollapsed(next)
        }}
        onOpen={() => onOpen(unit.id)}
      />
    )
  }

  // the same choices wherever they are offered from
  const menu = (
    <>
      <DropdownMenuLabel>{m.users_scope()}</DropdownMenuLabel>
      <DropdownMenuRadioGroup
        value={scope}
        onValueChange={(next) => onScope(next === 'self' ? 'self' : 'subtree')}
      >
        <DropdownMenuRadioItem value="subtree" data-scope-option="subtree">
          {m.users_scopeSubtree()}
        </DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="self" data-scope-option="self">
          {m.users_scopeSelf()}
        </DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => setCollapsed(new Set())}>
        {m.users_expandAll()}
      </DropdownMenuItem>
      <DropdownMenuItem
        onSelect={() =>
          setCollapsed(
            new Set(units.filter((unit) => childrenOf.has(unit.id)).map((unit) => unit.id)),
          )
        }
      >
        {m.users_collapseAll()}
      </DropdownMenuItem>
    </>
  )

  const tools = (
    <div {...stylex.props(styles.tools, bare && styles.toolsBare)}>
      <SearchField
        name="tree-search"
        value={search}
        onChange={setSearch}
        label={m.users_treeSearch()}
        xstyle={styles.searchBox}
      />
      {/* in a sheet the scope and the folds have no card head to live in,
          so they stand beside the search where a thumb finds them */}
      {bare && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon-sm" variant="outline" aria-label={m.users_treeMenu()}>
              <EllipsisIcon aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">{menu}</DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  )
  const list = (
    <ScrollAreaAutosize
      scrollbars="y"
      overscrollBehavior="none"
      data-testid="unit-tree-scroll"
      xstyle={[styles.scroll, bare && styles.scrollBare]}
    >
      <div {...stylex.props(styles.rows, bare && styles.rowsBare)}>
        {matches !== null ? (
          matches.length === 0 ? (
            <CardEmpty>{m.users_treeSearchEmpty()}</CardEmpty>
          ) : (
            matches.map((unit) => row(unit, 0, false))
          )
        ) : rows.length === 0 ? (
          <CardEmpty>{m.users_noAnchors()}</CardEmpty>
        ) : (
          rows.map(({ unit, depth }) => row(unit, depth, true))
        )}
      </div>
    </ScrollAreaAutosize>
  )

  if (bare) {
    return (
      <div data-testid="unit-tree" data-scope={scope} {...stylex.props(styles.bare)}>
        {tools}
        {list}
      </div>
    )
  }

  return (
    <StickyFill>
      <Card data-testid="unit-tree" data-scope={scope} xstyle={styles.card}>
        <CardHead title={m.users_units()} note={m.users_unitsCount({ count: units.length })}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon-xs" variant="ghost" aria-label={m.users_treeMenu()}>
                <EllipsisIcon aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">{menu}</DropdownMenuContent>
          </DropdownMenu>
        </CardHead>
        {tools}
        {list}
      </Card>
    </StickyFill>
  )
}
