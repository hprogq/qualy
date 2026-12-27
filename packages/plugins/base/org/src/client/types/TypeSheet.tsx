import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { BuildingIcon } from 'lucide-react'
import type { NamespacedId } from '@qualy/ui-contract'
import { AtWidth } from '@qualy/ui/at-width'
import {
  AsidePart,
  FactList,
  FolioAside,
  FolioBody,
  FolioPart,
  FolioSplit,
  HandLine,
} from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { Nothing } from '@qualy/ui/nothing'
import { Pager } from '@qualy/ui/pager'
import { Segmented } from '@qualy/ui/screen'
import { Skeleton } from '@qualy/ui/skeleton'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { PageLink, useApiQuery, usePageNavigate, usePageQueryState } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useWhen } from '@qualy/web-runtime/when'
import { PlainTable } from '@qualy/web-table/plain-table'
import { TickCards } from '@qualy/web-table/tick-cards'
import { orgApi } from '../api.ts'
import { aboveOf, type OrgNode, type OrgShape, type OrgType } from '../shape.ts'
import type { RuleDrafts } from './use-rule-drafts.ts'
import * as m from '#messages'

// One kind of unit: what it may stand under and what may stand under it, the
// units of it, and beside them where else in the product the kind is named.

/** how many of its units are listed at a time */
const ROWS = 50
/** its units whatever they stand under */
const EVERY = 'every'
/** the units above one that tell it from another of its name */
const NEAR = 2

const styles = stylex.create({
  flush: {
    marginInline: { default: -28, [breakpoints.phone]: `calc(${layout.pageGutter} * -1)` },
  },
  strong: { fontWeight: 600 },
  quiet: { color: tokens.mutedForeground },
  cut: { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  narrow: { marginBlockEnd: 14 },
  pages: { paddingBlockStart: 14 },
  names: { display: 'flex', flexDirection: 'column', gap: 4 },
  bone: { width: 96, height: 16 },
})

function Units({ shape, type }: { shape: OrgShape; type: OrgType }) {
  const go = usePageNavigate()
  const [under, setUnder] = usePageQueryState('under')
  const [at, setAt] = useState(1)
  const units = shape.unitsOf.get(type.id) ?? []
  const parentOf = (node: OrgNode) => shape.byId.get(node.parentId ?? '')
  // by the kind of unit they stand under, where that is more than one
  const parents = shape.types.filter((one) => shape.pairs(one.id, type.id) > 0)
  const narrowed = parents.length > 1 && parents.some(({ id }) => id === under) ? under : ''
  const listed =
    narrowed === '' ? units : units.filter((node) => parentOf(node)?.orgTypeId === narrowed)
  const page = Math.min(at, Math.max(1, Math.ceil(listed.length / ROWS)))
  const rows = listed.slice((page - 1) * ROWS, page * ROWS)
  const where = (node: OrgNode) =>
    aboveOf(shape, node.id)
      .slice(-NEAR)
      .map(({ name }) => name)
      .join(' / ')
  const open = (node: OrgNode) => go('org/page', { search: { node: node.id } })
  const { people } = shape
  return (
    <FolioPart
      ruled
      last
      name={m.types_unitsOf()}
      note={m.types_count({ count: units.length })}
      data-testid="type-units"
    >
      {units.length === 0 ? (
        <Nothing icon={BuildingIcon} title={m.types_noUnits()} />
      ) : (
        <>
          {parents.length > 1 && (
            <div {...stylex.props(styles.narrow)}>
              <Segmented
                label={m.types_byParent()}
                value={narrowed === '' ? EVERY : narrowed}
                onChange={(next) => {
                  setUnder(next === EVERY ? '' : next)
                  setAt(1)
                }}
                options={[
                  { value: EVERY, label: m.types_everyParent() },
                  ...parents.map((one) => ({
                    value: one.id,
                    label: m.types_ofParent({
                      name: one.name,
                      count: shape.pairs(one.id, type.id),
                    }),
                  })),
                ]}
              />
            </div>
          )}
          <div {...stylex.props(styles.flush)}>
            <AtWidth from={768}>
              <PlainTable
                label={m.types_unitsOf()}
                width={480}
                rows={rows}
                rowKey={(node) => node.id}
                onOpen={open}
                columns={[
                  { key: 'name', name: m.unit() },
                  { key: 'where', name: m.parentUnit(), width: 240 },
                  ...(people === null
                    ? []
                    : [{ key: 'people', name: m.people(), width: 96, figure: true }]),
                ]}
                cell={(node, column) =>
                  column === 'name' ? (
                    <PageLink
                      page="org/page"
                      search={{ node: node.id }}
                      className={stylex.props(styles.cut, styles.strong).className}
                    >
                      {node.name}
                    </PageLink>
                  ) : column === 'where' ? (
                    <span title={where(node)} {...stylex.props(styles.cut, styles.quiet)}>
                      {where(node)}
                    </span>
                  ) : (
                    m.figure({ count: people?.all(node.id) ?? 0 })
                  )
                }
              />
            </AtWidth>
            <AtWidth below={768}>
              {rows.map((node) => (
                <HandLine
                  key={node.id}
                  name={node.name}
                  under={where(node) || null}
                  {...(people === null
                    ? {}
                    : { end: m.peopleCount({ count: people.all(node.id) }) })}
                  onOpen={() => open(node)}
                />
              ))}
            </AtWidth>
          </div>
          {listed.length > ROWS && (
            <div {...stylex.props(styles.pages)}>
              <Pager
                page={page}
                pageSize={ROWS}
                total={listed.length}
                label={m.types_unitsOf()}
                summary={m.unitsShown({
                  from: (page - 1) * ROWS + 1,
                  to: Math.min(listed.length, page * ROWS),
                  total: listed.length,
                })}
                onPage={setAt}
              />
            </div>
          )}
        </>
      )}
    </FolioPart>
  )
}

/** what else names the kind, each in the words of the plugin whose rule it is */
function NamedElsewhere({ typeId }: { typeId: string }) {
  const query = useApiQuery(orgApi)
  const usage = useQuery(query.org.getTypeUsage.queryOptions({ params: { typeId } }))
  if (usage.data === undefined) {
    return usage.isError ? null : (
      <AsidePart>
        <Skeleton className={stylex.props(styles.bone).className} />
      </AsidePart>
    )
  }
  return usage.data.usage.flatMap((one) =>
    one.items === null
      ? []
      : [
          <AsidePart
            key={one.kind}
            name={one.label}
            {...(one.target === null
              ? {}
              : {
                  tools: (
                    <PageLink
                      page={one.target.pageId as NamespacedId}
                      params={one.target.params}
                      search={one.target.search}
                      unavailable={null}
                      className={stylex.props(linkStyles.link).className}
                    >
                      {m.assign()}
                    </PageLink>
                  ),
                })}
          >
            {one.items.length === 0 ? (
              <span {...stylex.props(styles.quiet)}>{m.none()}</span>
            ) : (
              <div {...stylex.props(styles.names)}>
                {one.items.map((item) => (
                  <span key={item.id}>{item.name}</span>
                ))}
              </div>
            )}
          </AsidePart>,
        ],
  )
}

export function TypeSheet({
  shape,
  type,
  drafts,
  mayChange,
  onHeld,
}: {
  shape: OrgShape
  type: OrgType
  drafts: RuleDrafts
  mayChange: boolean
  onHeld: (parentTypeId: string, childTypeId: string) => void
}) {
  const when = useWhen()
  const { rootTypeId, pairs, typeById } = shape
  const isRoot = type.id === rootTypeId
  const others = shape.types.filter((one) => one.id !== type.id)
  /** the pair this kind makes with another, the one above first */
  const cards = (pairWith: (other: string) => readonly [parent: string, child: string]) =>
    others.map((other) => {
      const [parent, child] = pairWith(other.id)
      const on = drafts.allowed(parent, child)
      return {
        key: other.id,
        name: other.name,
        on,
        moved: drafts.turned.has(parent, child),
        many: pairs(parent, child),
        disabled: !on && (drafts.never(parent, child) || child === rootTypeId),
        why:
          !on && child === rootTypeId
            ? m.types_neverRoot({ name: typeById.get(child)?.name ?? '' })
            : !on && drafts.never(parent, child)
              ? m.types_neverBelow({
                  parent: typeById.get(parent)?.name ?? '',
                  child: typeById.get(child)?.name ?? '',
                })
              : pairs(parent, child) > 0
                ? m.types_pairs({
                    parent: typeById.get(parent)?.name ?? '',
                    child: typeById.get(child)?.name ?? '',
                    count: pairs(parent, child),
                  })
                : undefined,
      }
    })
  const turn = (parent: string, child: string) =>
    drafts.allowed(parent, child) && pairs(parent, child) > 0
      ? onHeld(parent, child)
      : drafts.turned.turn(parent, child)
  const above = cards((other) => [other, type.id])
  const below = cards((other) => [type.id, other])
  const none = <span {...stylex.props(styles.quiet)}>{m.none()}</span>
  return (
    <FolioSplit>
      <FolioBody data-testid="type-sheet">
        <FolioPart name={m.types_parents()}>
          {isRoot ? (
            <span {...stylex.props(styles.quiet)}>{m.types_isRoot()}</span>
          ) : !mayChange && above.every(({ on }) => !on) ? (
            none
          ) : (
            <TickCards
              label={m.types_parents()}
              cards={above}
              onTurn={mayChange ? (other) => turn(other, type.id) : undefined}
            />
          )}
        </FolioPart>
        <FolioPart ruled name={m.types_children()}>
          {!mayChange && below.every(({ on }) => !on) ? (
            none
          ) : (
            <TickCards
              label={m.types_children()}
              cards={below}
              onTurn={mayChange ? (other) => turn(type.id, other) : undefined}
            />
          )}
        </FolioPart>
        <Units key={type.id} shape={shape} type={type} />
      </FolioBody>
      <FolioAside label={m.types_about()}>
        <AsidePart first name={m.types_info()}>
          <FactList
            of={[
              [
                m.types_unitCount(),
                m.types_count({ count: shape.unitsOf.get(type.id)?.length ?? 0 }),
              ],
              [m.createdAt(), when.day(Date.parse(type.createdAt))],
            ]}
          />
        </AsidePart>
        <NamedElsewhere typeId={type.id} />
      </FolioAside>
    </FolioSplit>
  )
}
