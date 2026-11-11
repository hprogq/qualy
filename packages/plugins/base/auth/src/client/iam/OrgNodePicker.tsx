'use client'
import { useMemo, useState } from 'react'
import { XIcon } from 'lucide-react'
import { useQuery } from '@qualy/web-runtime/query'
import type { OrgNodePickerContext, PickedOrgNode } from '@qualy/ui-contract'
import { useApiQuery } from '@qualy/web-runtime'
import { useLocale } from '@qualy/web-i18n'
import { orgNodeOrder } from '@qualy/org-contract'

import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Badge } from '@qualy/ui/badge'
import { Checkbox } from '@qualy/ui/checkbox'
import { Input } from '@qualy/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { Skeleton } from '@qualy/ui/skeleton'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { TreeSelect } from '@qualy/ui/tree-select'
import { OrgTree } from './OrgTree.tsx'
import { authApi } from '../api.ts'
import * as commonMessages from '@qualy/web-i18n/messages'
import * as m from '#messages'

// Units, chosen as a set.
//
// Two ways of looking at the same thing. The tree is how somebody finds a
// unit they can point to; searching or filtering by kind turns it into a flat
// list, because a tree filtered down to its matches is mostly the branches
// that lead to them - and "every class in the college" is a list, not a
// shape.
//
// Ticking a unit covers everything under it, and unticking one class of a
// ticked year leaves the other classes ticked (the arithmetic lives in
// @qualy/ui's tree-selection and is tested there). Selection is always a set:
// one person over two classes and two people over one are the same errand.

// a select cannot hold the empty string as a value, so "any" needs a word
const ANY = 'any'

const styles = stylex.create({
  // it fits whatever it is given and scrolls inside itself; a tree five
  // levels deep is not a reason for the panel around it to scroll sideways
  stack: {
    display: 'flex',
    minWidth: 0,
    maxWidth: '100%',
    flexDirection: 'column',
    gap: 8,
  },
  // passes on whatever height it was given, so the box below can grow into
  // it; inert where nobody gives it one
  fills: {
    minHeight: 0,
    flexGrow: 1,
  },
  searchInput: {
    height: 32,
    width: '100%',
  },
  filterRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
  },
  pinned: {
    flexShrink: 0,
  },
  quietBadge: {
    fontWeight: 400,
  },
  kindWord: {
    flexShrink: 0,
    fontSize: '0.75rem',
    lineHeight: '1rem',
    color: tokens.mutedForeground,
  },
  chosenBadge: {
    gap: 4,
    fontWeight: 400,
  },
  listBox: {
    overflow: 'auto',
    borderRadius: tokens.radiusMd,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    padding: 4,
  },
  // It takes the room its container hands out, with a floor for containers
  // that hand out none. A height counted off the WINDOW was right only for
  // the one panel it was measured in: inside a sheet that is 88dvh with a
  // head of its own, the same sum left a band of nothing under the tree.
  listBoxTall: {
    minHeight: '14rem',
    flexGrow: 1,
    flexBasis: 0,
  },
  // Takes the height its container hands out, down to a floor.
  //
  // It used to be a flat 42vh, which inside a dialog body of its own fixed
  // height simply overflowed - and the reader got two scrollbars, one of
  // them the dialog's, with nothing saying which moved what. Growing into
  // the room instead means the body never overflows, so only this one is
  // drawn. In a container with no height to give, the floor is what shows,
  // which is what every caller outside a dialog gets.
  listBoxShort: {
    minHeight: '16rem',
    flexGrow: 1,
    flexBasis: 0,
  },
  skeletonStack: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    padding: 8,
  },
  bone: { height: 24 },
  boneWide: { width: '66%' },
  boneHalf: { width: '50%' },
  boneMid: { width: '60%' },
  boneNarrow: { width: '40%' },
  quietNote: {
    padding: 8,
    fontSize: '0.875rem',
    lineHeight: '1.25rem',
    color: tokens.mutedForeground,
  },
  flatList: {
    display: 'flex',
    width: 'max-content',
    minWidth: '100%',
    flexDirection: 'column',
    gap: 2,
  },
  flatRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    borderRadius: tokens.radiusMd,
    paddingInline: 8,
    paddingBlock: 6,
    fontSize: '0.875rem',
    lineHeight: '1.25rem',
    whiteSpace: 'nowrap',
    backgroundColor: {
      default: null,
      ':hover': `color-mix(in oklab, ${tokens.surfaceMuted} 50%, transparent)`,
    },
  },
  spacer: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
  },
  moreNote: {
    fontSize: '0.75rem',
    lineHeight: '1rem',
    color: tokens.mutedForeground,
  },
  chosenRow: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 6,
  },
  removeGlyph: {
    width: 12,
    height: 12,
  },
  kindField: {
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
  },
})

export default function OrgNodePicker({ context }: { context: OrgNodePickerContext }) {
  const query = useApiQuery(authApi)
  const supplied = context.nodes !== undefined
  const options = useQuery({
    ...query.identity.getUserOptions.queryOptions({ query: {} }),
    enabled: !supplied,
  })

  const nodes = useMemo(
    () =>
      context.nodes ??
      (options.data?.nodes ?? []).map((row) => ({
        id: row.orgNodeId,
        name: row.name,
        parentId: row.parentId,
        orgTypeId: row.orgTypeId,
        sortOrder: row.sortOrder,
      })),
    [context.nodes, options.data],
  )
  const typeNames = useMemo(
    () => new Map((options.data?.orgTypes ?? []).map((type) => [type.id, type.name])),
    [options.data],
  )
  return (
    <OrgNodeChooser
      context={context}
      nodes={nodes}
      typeNames={typeNames}
      // supplied units arrive with whoever opened the picker, and only they
      // know whether they are still fetching them
      loading={supplied ? context.loading === true : options.isPending}
      truncated={!supplied && options.data?.truncated === true}
    />
  )
}

/**
 * The picker's drawing over units already in hand, reading nothing itself:
 * the directory's picker above hands it what it fetched, and the view for a
 * caller's own units hands it those.
 */
export function OrgNodeChooser({
  context,
  nodes,
  typeNames,
  loading,
  truncated,
}: {
  context: OrgNodePickerContext
  nodes: readonly {
    id: string
    name: string
    parentId: string | null
    orgTypeId?: string
    sortOrder?: number | undefined
  }[]
  /** the kinds of unit by id; with none, the kind filter is not offered */
  typeNames: ReadonlyMap<string, string>
  loading: boolean
  /** the units are only part of what exists */
  truncated: boolean
}) {
  const locale = useLocale()
  // Single selection is ordered by OrgTree; the checkbox tree and flat results share this order.
  const ordered = useMemo(
    () => (context.single === true ? nodes : nodes.toSorted(orgNodeOrder(locale))),
    [nodes, locale, context.single],
  )
  const [search, setSearch] = useState('')
  const [orgTypeId, setOrgTypeId] = useState('')

  const kindOf = (node: { orgTypeId?: string }) =>
    node.orgTypeId === undefined ? undefined : typeNames.get(node.orgTypeId)

  const filtering = search.trim() !== '' || orgTypeId !== ''
  const matches = ordered.filter(
    (node) =>
      (search.trim() === '' || node.name.toLowerCase().includes(search.trim().toLowerCase())) &&
      (orgTypeId === '' || node.orgTypeId === orgTypeId),
  )
  const chosen = new Set(context.value)
  const named = new Map(nodes.map((node) => [node.id, node.name]))

  // What kind of unit a row is, said as a word beside the name rather than
  // as a pill around it. Every row carries one, and an outlined badge on
  // every row of a tree is a column of frames the reader has to look past to
  // read the names - which are the thing they came for.
  const badge = (node: { id: string }) => {
    const kind = kindOf(nodes.find((row) => row.id === node.id) ?? {})
    const barred = context.disabled?.[node.id]
    // why a unit cannot be chosen takes the kind's place: it is the one
    // thing about that row the reader needs to be told
    if (barred !== undefined) {
      return (
        <span {...stylex.props(styles.kindWord)} data-picker-barred={node.id}>
          {barred}
        </span>
      )
    }
    return kind === undefined ? null : <span {...stylex.props(styles.kindWord)}>{kind}</span>
  }

  // Who a chosen unit is, from the top down. Only this picker holds the
  // names and the parent of each, so it says them rather than handing back
  // an id nobody outside the organization can read.
  const byId = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes])
  const pathOf = (nodeId: string): string => {
    const parts: string[] = []
    let at: string | null = nodeId
    // a malformed tree must not hang the picker: at worst it walks its depth
    for (let step = 0; at !== null && step < 64; step += 1) {
      const node = byId.get(at)
      if (node === undefined) break
      parts.unshift(node.name)
      at = node.parentId
    }
    return parts.join(' / ')
  }
  const picked = (ids: readonly string[]): readonly PickedOrgNode[] =>
    ids.flatMap((id) => {
      const node = byId.get(id)
      return node === undefined ? [] : [{ id, name: node.name, path: pathOf(id) }]
    })
  const announce = (ids: string[]) => context.onChange(ids, picked(ids))

  const toggle = (nodeId: string) => {
    const next = new Set(chosen)
    if (next.has(nodeId)) next.delete(nodeId)
    else next.add(nodeId)
    announce([...next])
  }

  return (
    <div {...stylex.props(styles.stack, styles.fills)}>
      {/* the search takes the whole width and the two narrow controls share
          the next line: side by side in a pane this wide, the last one was
          forever being pushed onto a line of its own */}
      <div {...stylex.props(styles.stack)}>
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={m.picker_nodeSearch()}
          className={stylex.props(styles.searchInput).className}
        />
        {(context.scope !== undefined || typeNames.size > 0) && (
          <div {...stylex.props(styles.filterRow)}>
            {context.scope !== undefined && (
              <ToggleGroup
                value={context.scope}
                onValueChange={(next) =>
                  next && context.onScopeChange?.(next as 'self' | 'subtree')
                }
                className={stylex.props(styles.pinned).className}
              >
                <ToggleGroupItem value="self">{m.picker_scopeSelf()}</ToggleGroupItem>
                <ToggleGroupItem value="subtree">{m.picker_scopeSubtree()}</ToggleGroupItem>
              </ToggleGroup>
            )}
            {typeNames.size > 0 && (
              <Select
                value={orgTypeId === '' ? ANY : orgTypeId}
                onValueChange={(next) => setOrgTypeId(next === ANY ? '' : next)}
              >
                <SelectTrigger size="sm" xstyle={styles.kindField} aria-label={m.picker_nodeKind()}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ANY}>{m.picker_nodeAnyKind()}</SelectItem>
                  {[...typeNames.entries()].map(([id, name]) => (
                    <SelectItem key={id} value={id}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        )}
      </div>

      <div
        {...stylex.props(
          styles.listBox,
          context.fill === true ? styles.listBoxTall : styles.listBoxShort,
        )}
      >
        {loading ? (
          // a fixed height and a skeleton, because the alternative is an
          // empty box that grows to a tree and shoves the dialog around
          <div {...stylex.props(styles.skeletonStack)}>
            <Skeleton className={stylex.props(styles.bone, styles.boneWide).className} />
            <Skeleton className={stylex.props(styles.bone, styles.boneHalf).className} />
            <Skeleton className={stylex.props(styles.bone, styles.boneMid).className} />
            <Skeleton className={stylex.props(styles.bone, styles.boneNarrow).className} />
          </div>
        ) : context.single === true ? (
          // no checkbox and no cover arithmetic: one unit, clicked, and the
          // whole row is the target - which is also how a name five levels
          // down keeps enough width to be read
          <OrgTree
            nodes={filtering ? matches : nodes}
            emptyLabel={(filtering ? m.picker_nodeNoMatch : m.picker_noUnits)()}
            emptyHint={(filtering ? m.picker_noMatchHint : m.picker_noUnitsHint)()}
            expandLabel={m.picker_expand()}
            selected={context.value[0] ?? null}
            flat={filtering}
            // choosing out of places that mostly may not be chosen wants a
            // mark on every row, and so does a form's one answer; pointing
            // at one unit of any does not
            {...(context.disabled === undefined
              ? context.radio === true
                ? { radio: true }
                : {}
              : { radio: true, barred: new Set(Object.keys(context.disabled)) })}
            meta={badge}
            onSelect={(node) => {
              if (context.disabled?.[node.id] !== undefined) return
              announce(context.value[0] === node.id ? [] : [node.id])
            }}
          />
        ) : filtering ? (
          matches.length === 0 ? (
            <p {...stylex.props(styles.quietNote)}>{m.picker_nodeNoMatch()}</p>
          ) : (
            <ul {...stylex.props(styles.flatList)}>
              {matches.map((node) => (
                <li key={node.id}>
                  <label {...stylex.props(styles.flatRow)}>
                    <Checkbox
                      checked={chosen.has(node.id)}
                      onCheckedChange={() => toggle(node.id)}
                    />
                    <span>{node.name}</span>
                    {badge(node)}
                    <span {...stylex.props(styles.spacer)} />
                  </label>
                </li>
              ))}
            </ul>
          )
        ) : (
          <TreeSelect
            value={context.value}
            onChange={announce}
            nodes={ordered}
            emptyLabel={m.picker_noUnits()}
            emptyHint={m.picker_noUnitsHint()}
            meta={badge}
          />
        )}
      </div>

      {truncated && <p {...stylex.props(styles.moreNote)}>{commonMessages.state_moreResults()}</p>}

      {/* What a SET of units comes to, which a set needs and one unit does
          not: a single choice is already said by the row it is on, and
          repeating it underneath states the same fact twice and offers a
          second way to undo it - pressing the chosen row does that. */}
      {context.single !== true && context.value.length > 0 && (
        <div data-testid="chosen-units" {...stylex.props(styles.chosenRow)}>
          {context.value.map((nodeId) => (
            <Badge key={nodeId} className={stylex.props(styles.chosenBadge).className}>
              {named.get(nodeId) ?? nodeId}
              <button
                type="button"
                aria-label={m.picker_nodeRemove({ name: named.get(nodeId) ?? '' })}
                onClick={() => toggle(nodeId)}
              >
                <XIcon className={stylex.props(styles.removeGlyph).className} />
              </button>
            </Badge>
          ))}
        </div>
      )}
    </div>
  )
}
