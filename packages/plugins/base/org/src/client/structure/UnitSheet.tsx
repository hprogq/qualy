import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { BuildingIcon, ChevronLeftIcon } from 'lucide-react'
import { AtWidth } from '@qualy/ui/at-width'
import {
  AsidePart,
  FactList,
  FolioAside,
  FolioBody,
  FolioFoot,
  FolioHead,
  FolioSheet,
  FolioSplit,
  FootSpace,
  HandLine,
} from '@qualy/ui/folio'
import { Button } from '@qualy/ui/button'
import { linkStyles } from '@qualy/ui/link-styles'
import { MoreMenu } from '@qualy/ui/more-menu'
import { Nothing } from '@qualy/ui/nothing'
import { Tag } from '@qualy/ui/screen'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { unitAside } from '@qualy/ui-contract'
import { useList } from '@qualy/web-i18n'
import { PageLink, UiSlot, useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useWhen } from '@qualy/web-runtime/when'
import { PickedKey } from '@qualy/web-table/list-foot'
import { PlainTable } from '@qualy/web-table/plain-table'
import { usePicks } from '@qualy/web-table/use-picks'
import { orgApi } from '../api.ts'
import { refusalWords } from '../refusal-words.ts'
import { aboveOf, childTypesOf, type OrgNode, type OrgShape, withinOf } from '../shape.ts'
import type { OnAct } from './acts.ts'
import { NewUnits } from './NewUnits.tsx'
import * as m from '#messages'

// One unit: the units right under it, and beside them what there is to know of
// it and what other parts of the product keep about it. Who the people of it
// are is told on the page of the people, which this one leads to.

const PIECES = 10

const styles = stylex.create({
  crumb: {
    padding: 0,
    borderWidth: 0,
    fontFamily: 'inherit',
    fontSize: 'inherit',
    lineHeight: 'inherit',
    color: { default: 'inherit', ':hover': tokens.foreground },
    backgroundColor: 'transparent',
    textDecoration: 'none',
  },
  slash: { marginInline: 5 },
  strong: { fontWeight: 600 },
  cut: { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  quiet: { color: tokens.surfaceMutedForeground },
  none: { color: tokens.mutedForeground },
  share: { display: 'flex', alignItems: 'center', gap: 10 },
  pieces: { display: 'flex', width: 58, flexShrink: 0, gap: 2 },
  piece: {
    flexGrow: 1,
    height: 10,
    borderRadius: 1.5,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 9%, ${tokens.surface})`,
  },
  pieceOn: {
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 52%, ${tokens.surface})`,
  },
  up: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: 44,
    alignItems: 'center',
    gap: 6,
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    textDecoration: 'none',
    color: tokens.surfaceMutedForeground,
  },
  glyph: { width: 16, height: 16 },
  toPeople: { marginBlockStart: 10 },
})

/** how much of the fullest unit beside it this one has, in a few pieces */
function Pieces({ share }: { share: number }) {
  const on = Math.max(share > 0 ? 1 : 0, Math.round(share * PIECES))
  return (
    <span aria-hidden {...stylex.props(styles.pieces)}>
      {Array.from({ length: PIECES }, (_, at) => (
        <span key={at} {...stylex.props(styles.piece, at < on && styles.pieceOn)} />
      ))}
    </span>
  )
}

function Crumbs({ shape, node }: { shape: OrgShape; node: OrgNode }) {
  return aboveOf(shape, node.id).map((up, at) => (
    <span key={up.id}>
      {at > 0 && <span {...stylex.props(styles.slash)}>/</span>}
      <PageLink
        page="org/page"
        search={{ node: up.id }}
        className={stylex.props(styles.crumb).className}
      >
        {up.name}
      </PageLink>
    </span>
  ))
}

export function UnitSheet({
  shape,
  node,
  refresh,
  onOpen,
  onAct,
}: {
  shape: OrgShape
  node: OrgNode
  refresh: () => Promise<unknown>
  onOpen: (id: string) => void
  onAct: OnAct
}) {
  const api = useApi(orgApi)
  const query = useApiQuery(orgApi)
  const queryClient = useQueryClient()
  const listed = useList()
  const when = useWhen()
  const { people } = shape
  const card = useQuery(query.org.getNode.queryOptions({ params: { nodeId: node.id } }))
  const children = shape.childrenOf.get(node.id) ?? []
  const types = childTypesOf(shape, node.orgTypeId)
  const typeOf = (one: OrgNode) => shape.typeById.get(one.orgTypeId)?.name ?? ''
  const below = withinOf(shape, node.id).length - 1
  const fullest = Math.max(1, ...children.map((one) => people?.all(one.id) ?? 0))
  const { picks, picked, drop } = usePicks(children, {
    keyOf: (one) => one.id,
    nameOf: (one) => one.name,
    scope: node.id,
  })
  const ids = picked.map(({ id }) => id)
  const order = useApiMutation({
    mutationFn: (childIds: readonly string[] | null) =>
      api.org.orderChildren({
        params: { nodeId: node.id },
        payload: { childIds: childIds === null ? null : [...childIds] },
      }),
    // the row stands where it was put before the answer is here
    onMutate: (childIds) => {
      const key = query.org.getTree.key({ query: {} })
      const place = new Map((childIds ?? []).map((id, at) => [id, at + 1]))
      queryClient.setQueryData<{ readonly nodes: readonly OrgNode[] }>(
        key,
        (now) =>
          now && {
            ...now,
            nodes: now.nodes.map((one) =>
              one.parentId === node.id ? { ...one, sortOrder: place.get(one.id) ?? 0 } : one,
            ),
          },
      )
    },
    onSuccess: (_answer, childIds) => {
      if (childIds === null) toast.success(m.order_byName())
    },
    onError: (error) => {
      toast.error(refusalWords(error, listed))
    },
    onSettled: refresh,
  })
  const put = (from: number, to: number) => {
    const next = children.map(({ id }) => id)
    next.splice(to, 0, ...next.splice(from, 1))
    order.mutate(next)
  }
  const isRoot = node.parentId === null
  const inOrder = children.some(({ sortOrder }) => sortOrder > 0)
  const mayAct = node.manageable && children.some((one) => one.manageable)
  const columns = [
    { key: 'name', name: m.unitsUnder() },
    { key: 'type', name: m.typeColumn(), width: 88 },
    ...(children.every((one) => !shape.childrenOf.has(one.id))
      ? []
      : [{ key: 'under', name: m.unitsBelowMany(), width: 96, figure: true }]),
    ...(people === null ? [] : [{ key: 'people', name: m.people(), width: 148 }]),
  ]
  const cell = (one: OrgNode, column: string) => {
    if (column === 'name')
      return (
        <PageLink
          page="org/page"
          search={{ node: one.id }}
          className={stylex.props(styles.cut, styles.strong).className}
        >
          {one.name}
        </PageLink>
      )
    if (column === 'type') return <span {...stylex.props(styles.quiet)}>{typeOf(one)}</span>
    if (column === 'under') {
      const count = withinOf(shape, one.id).length - 1
      return count === 0 ? (
        <span {...stylex.props(styles.none)}>{m.none()}</span>
      ) : (
        m.figure({ count })
      )
    }
    const count = people?.all(one.id) ?? 0
    return (
      <span {...stylex.props(styles.share)}>
        <Pieces share={count / fullest} />
        <span {...stylex.props(count === 0 && styles.none)}>{m.figure({ count })}</span>
      </span>
    )
  }
  const own = people?.own(node.id) ?? 0
  const all = people?.all(node.id) ?? 0
  return (
    <FolioSheet>
      <FolioHead
        ruled
        page={m.navigation_organization()}
        title={node.name}
        note={<Tag>{typeOf(node)}</Tag>}
        contentsLabel={m.units_choose()}
        {...(isRoot ? {} : { crumb: <Crumbs shape={shape} node={node} /> })}
        {...(node.manageable
          ? {
              tools: (
                <>
                  {(types.length > 0 || children.length > 0) && (
                    <NewUnits
                      key={node.id}
                      shape={shape}
                      parent={node}
                      refresh={refresh}
                      onAct={onAct}
                    />
                  )}
                  <MoreMenu
                    outlined
                    testId="unit-more"
                    label={m.moreOf({ name: node.name })}
                    groups={[
                      [
                        {
                          name: m.act_rename(),
                          onAct: () => onAct({ kind: 'rename', ids: [node.id] }),
                        },
                        !isRoot && {
                          name: m.act_retype(),
                          onAct: () => onAct({ kind: 'retype', ids: [node.id] }),
                        },
                        !isRoot &&
                          node.subtreeManageable && {
                            name: m.act_move(),
                            onAct: () => onAct({ kind: 'move', ids: [node.id] }),
                          },
                        !isRoot && {
                          name: m.act_copy(),
                          onAct: () => onAct({ kind: 'copy', ids: [node.id], into: null }),
                        },
                      ],
                      [
                        inOrder && {
                          name: m.order_toNames(),
                          onAct: () => order.mutate(null),
                        },
                      ],
                      [
                        !isRoot && {
                          name: m.remove(),
                          danger: true,
                          onAct: () => onAct({ kind: 'delete', ids: [node.id] }),
                        },
                      ],
                    ]}
                  />
                </>
              ),
            }
          : {})}
      />
      <FolioSplit>
        <FolioBody data-testid="unit-children">
          {!isRoot && shape.byId.has(node.parentId ?? '') && (
            <AtWidth below={768}>
              <PageLink
                page="org/page"
                search={{ node: node.parentId! }}
                className={stylex.props(styles.up).className}
              >
                <ChevronLeftIcon aria-hidden {...stylex.props(styles.glyph)} />
                {shape.byId.get(node.parentId!)?.name}
              </PageLink>
            </AtWidth>
          )}
          {children.length === 0 ? (
            !node.subtreeVisible ? (
              <Nothing fills icon={BuildingIcon} title={m.units_notShown()} />
            ) : types.length === 0 ? (
              <Nothing
                fills
                icon={BuildingIcon}
                title={m.units_leaf({ type: typeOf(node) })}
                says={m.units_leafSays()}
              >
                <ToPeople node={node} shape={shape} as="key" />
              </Nothing>
            ) : (
              <Nothing
                fills
                icon={BuildingIcon}
                title={m.units_empty()}
                says={m.units_emptySays({
                  type: typeOf(node),
                  names: listed(types.map(({ name }) => name)),
                })}
              >
                {node.manageable && (
                  <NewUnits
                    key={node.id}
                    outlined
                    shape={shape}
                    parent={node}
                    refresh={refresh}
                    onAct={onAct}
                  />
                )}
              </Nothing>
            )
          ) : (
            <>
              <AtWidth from={768}>
                <PlainTable
                  label={m.unitsUnder()}
                  width={560}
                  rows={children}
                  rowKey={(one) => one.id}
                  onOpen={(one) => onOpen(one.id)}
                  columns={columns}
                  cell={cell}
                  {...(mayAct ? { picks } : {})}
                  {...(node.manageable && children.length > 1
                    ? {
                        reorder: {
                          name: m.order(),
                          nameOf: (one: OrgNode) => one.name,
                          onMove: put,
                        },
                      }
                    : {})}
                />
              </AtWidth>
              <AtWidth below={768}>
                {children.map((one) => {
                  const count = withinOf(shape, one.id).length - 1
                  return (
                    <HandLine
                      key={one.id}
                      data-row={one.id}
                      name={one.name}
                      beside={typeOf(one)}
                      under={count === 0 ? null : m.unitsBelowCount({ count })}
                      {...(people === null
                        ? {}
                        : { end: m.peopleCount({ count: people.all(one.id) }) })}
                      onOpen={() => onOpen(one.id)}
                    />
                  )
                })}
              </AtWidth>
            </>
          )}
        </FolioBody>
        <FolioAside label={m.unit_about()}>
          <AsidePart first>
            <FactList
              data-testid="unit-facts"
              of={[
                people !== null && [
                  m.people(),
                  own === all || own === 0
                    ? m.peopleCount({ count: all })
                    : m.unit_peopleOwn({ all, own }),
                ],
                [m.unitsBelow(), below === 0 ? m.none() : m.types_count({ count: below })],
                [
                  m.createdAt(),
                  card.data === undefined ? '' : when.day(Date.parse(card.data.createdAt)),
                ],
              ]}
            />
            {/* a unit that can hold no others leads there from the middle of its page */}
            {(children.length > 0 || types.length > 0) && (
              <div {...stylex.props(styles.toPeople)}>
                <ToPeople node={node} shape={shape} as="link" />
              </div>
            )}
          </AsidePart>
          <UiSlot
            token={unitAside}
            context={{ unitId: node.id, name: node.name, manageable: node.manageable }}
          />
        </FolioAside>
      </FolioSplit>
      {ids.length > 0 ? (
        <FolioFoot acting label={m.units_picked({ count: ids.length })}>
          <span role="status" {...stylex.props(styles.strong)}>
            {m.units_picked({ count: ids.length })}
          </span>
          <PickedKey name={m.act_move()} onPress={() => onAct({ kind: 'move', ids })} />
          <PickedKey name={m.act_retype()} onPress={() => onAct({ kind: 'retype', ids })} />
          <PickedKey name={m.remove()} onPress={() => onAct({ kind: 'delete', ids })} />
          <FootSpace />
          <Button variant="ghost" size="sm" onClick={drop}>
            {m.units_drop()}
          </Button>
        </FolioFoot>
      ) : (
        children.length > 0 && (
          <FolioFoot label={m.unitsUnder()}>{m.units_foot({ count: children.length })}</FolioFoot>
        )
      )}
    </FolioSheet>
  )
}

/** the way to the people of a unit, on the page that is about people */
function ToPeople({ node, shape, as }: { node: OrgNode; shape: OrgShape; as: 'key' | 'link' }) {
  if (shape.people === null) return null
  const said = m.unit_toPeople()
  const link = (
    <PageLink
      page="auth/users"
      search={{ unit: node.id }}
      unavailable={null}
      {...(as === 'link' ? { className: stylex.props(linkStyles.link).className } : {})}
    >
      {said}
    </PageLink>
  )
  return as === 'link' ? (
    link
  ) : (
    <Button variant="outline" asChild>
      {link}
    </Button>
  )
}
