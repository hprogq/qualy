import { useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { NetworkIcon } from 'lucide-react'
import { useList } from '@qualy/web-i18n'
import { AtWidth } from '@qualy/ui/at-width'
import { FolioPart, HandLine } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { LinkGraph } from '@qualy/web-table/link-graph'
import { TickTable } from '@qualy/web-table/tick-table'
import { childTypesOf, type OrgShape } from '../shape.ts'
import type { RuleDrafts } from './use-rule-drafts.ts'
import * as m from '#messages'

// Every kind of unit, by what may stand under it: drawn from the top down, and
// under that as ticks to be turned.

const styles = stylex.create({
  // lines of the hand bring the page's margins themselves
  flush: { marginInline: `calc(${layout.pageGutter} * -1)` },
})

export function AllTypes({
  shape,
  drafts,
  mayChange,
  onOpen,
  onHeld,
}: {
  shape: OrgShape
  drafts: RuleDrafts
  mayChange: boolean
  onOpen: (typeId: string) => void
  /** a tick that units stand on was pressed, and cannot be taken away */
  onHeld: (parentTypeId: string, childTypeId: string) => void
}) {
  const listed = useList()
  const { types, rules, rootTypeId, pairs, unitsOf, typeById } = shape
  const nodes = useMemo(
    () =>
      types.map((type) => ({
        id: type.id,
        name: type.name,
        under: m.types_units({ count: unitsOf.get(type.id)?.length ?? 0 }),
      })),
    [types, unitsOf],
  )
  const links = useMemo(
    () => rules.map((rule) => [rule.parentTypeId, rule.childTypeId] as const),
    [rules],
  )
  if (types.length < 2) {
    return <Nothing fills icon={NetworkIcon} title={m.types_none()} says={m.types_noneSays()} />
  }
  const named = (id: string) => typeById.get(id)?.name ?? ''
  const why = (parent: string, child: string) =>
    parent === child
      ? m.types_neverItself()
      : drafts.never(parent, child)
        ? m.types_neverBelow({ parent: named(parent), child: named(child) })
        : pairs(parent, child) > 0
          ? m.types_pairs({
              parent: named(parent),
              child: named(child),
              count: pairs(parent, child),
            })
          : undefined
  return (
    <>
      <FolioPart name={m.types_levels()} note={m.types_levelsNote()}>
        <LinkGraph
          label={m.types_levels()}
          nodes={nodes}
          links={links}
          bare={(parent, child) => pairs(parent, child) === 0}
          onPick={onOpen}
        />
      </FolioPart>
      <AtWidth from={768}>
        <FolioPart
          ruled
          last
          name={m.types_children()}
          {...(mayChange ? { note: m.types_childrenNote() } : {})}
        >
          <TickTable
            label={m.types_children()}
            corner={m.types_parentColumn()}
            first={132}
            least={64}
            rows={types.map((type) => ({
              key: type.id,
              name: type.name,
              onOpen: () => onOpen(type.id),
            }))}
            // the kind the whole organization is of stands under nothing
            cols={types
              .filter((type) => type.id !== rootTypeId)
              .map((type) => ({ key: type.id, name: type.name }))}
            at={(parent, child) =>
              drafts.never(parent, child)
                ? 'never'
                : drafts.allowed(parent, child) !== drafts.turned.has(parent, child)
                  ? 'yes'
                  : 'no'
            }
            many={pairs}
            why={why}
            turned={drafts.turned}
            {...(mayChange
              ? {
                  onTurn: (parent: string, child: string) =>
                    drafts.allowed(parent, child) && pairs(parent, child) > 0
                      ? onHeld(parent, child)
                      : drafts.turned.turn(parent, child),
                }
              : {})}
          />
        </FolioPart>
      </AtWidth>
      <AtWidth below={768}>
        <FolioPart ruled last name={m.types_children()}>
          <div data-testid="types-lines" {...stylex.props(styles.flush)}>
            {types.map((type) => {
              const children = childTypesOf(shape, type.id)
              return (
                <HandLine
                  key={type.id}
                  name={type.name}
                  under={
                    children.length === 0
                      ? m.types_noChildren()
                      : m.types_childrenAre({ names: listed(children.map(({ name }) => name)) })
                  }
                  end={m.types_units({ count: unitsOf.get(type.id)?.length ?? 0 })}
                  onOpen={() => onOpen(type.id)}
                />
              )
            })}
          </div>
        </FolioPart>
      </AtWidth>
    </>
  )
}
