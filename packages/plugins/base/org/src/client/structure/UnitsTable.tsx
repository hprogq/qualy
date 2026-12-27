import { useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { FolioBody, HandLine } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLocale } from '@qualy/web-i18n'
import { PageLink } from '@qualy/web-runtime'
import type { Column } from '@qualy/web-table/column'
import { DataTable } from '@qualy/web-table/data-table'
import { ListFoot, PickedKey } from '@qualy/web-table/list-foot'
import { Marked } from '@qualy/web-table/marked'
import { filterText } from '@qualy/web-table/place'
import { unitLabels } from '@qualy/web-table/unit-lines'
import { useColumnWords } from '@qualy/web-table/use-column-words'
import { usePicks } from '@qualy/web-table/use-picks'
import { useTablePlace } from '@qualy/web-table/use-place'
import { aboveOf, type OrgNode, type OrgShape } from '../shape.ts'
import type { OnAct } from './acts.ts'
import { countsBelow, LIST_ROWS, listingOf } from './listing.ts'
import * as m from '#messages'

const styles = stylex.create({
  body: { overflowX: 'auto' },
  cut: { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  strong: { fontWeight: 600 },
  quiet: { color: tokens.surfaceMutedForeground },
  none: { color: tokens.mutedForeground },
  // the head over it draws no line of its own where there are no tabs
  hand: {
    marginBlockStart: 12,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
  },
})

/** the units above one that tell it from another of its name */
const NEAR = 2

/** in the order the structure is read in until somebody puts them in another */
const AS_READ = { column: '', down: false }

export function UnitsTable({
  shape,
  mayAct,
  onOpen,
  onAct,
}: {
  shape: OrgShape
  /** whether there is a unit here the reader may do anything with */
  mayAct: boolean
  onOpen: (id: string) => void
  onAct: OnAct
}) {
  const moves = useTablePlace()
  const words = useColumnWords('units')
  const locale = useLocale()
  const { place } = moves
  const below = useMemo(() => countsBelow(shape), [shape])
  const page = useMemo(() => listingOf(shape, below, place, locale), [shape, below, place, locale])
  const labels = useMemo(() => unitLabels(shape.nodes), [shape])
  const { people } = shape
  const columns = useMemo(
    (): readonly Column[] => [
      {
        key: 'name',
        name: m.unit(),
        kind: 'person',
        width: 240,
        stays: 'start',
        sum: ({ filled }) => m.types_units({ count: filled }),
      },
      {
        key: 'type',
        name: m.typeColumn(),
        kind: 'choice',
        width: 128,
        options: shape.types.map(({ id, name }) => ({ value: id, label: name })),
      },
      {
        key: 'parent',
        name: m.parentUnit(),
        kind: 'unit',
        width: 210,
        nameOf: (id) => labels.get(id) ?? '',
      },
      { key: 'under', name: m.unitsBelowMany(), kind: 'number', whole: true, width: 128 },
      ...(people === null
        ? []
        : [
            {
              key: 'people',
              name: m.people(),
              kind: 'number' as const,
              whole: true,
              width: 128,
            },
          ]),
    ],
    [shape, labels, people],
  )
  const { picks, picked, drop } = usePicks(page.rows, {
    keyOf: (node) => node.id,
    nameOf: (node) => node.name,
    scope: `${place.search} ${filterText(place.filter)}`,
  })
  const ids = picked.map(({ id }) => id)
  const where = (node: OrgNode) =>
    aboveOf(shape, node.id)
      .map(({ name }) => name)
      .join(' / ')
  const cell = (node: OrgNode, { key }: Column) => {
    switch (key) {
      case 'name':
        return (
          <PageLink
            page="org/page"
            search={{ node: node.id }}
            className={stylex.props(styles.cut, styles.strong).className}
          >
            <Marked text={node.name} sought={place.search} />
          </PageLink>
        )
      case 'type':
        return (
          <span {...stylex.props(styles.quiet)}>{shape.typeById.get(node.orgTypeId)?.name}</span>
        )
      case 'parent':
        return (
          <span title={where(node)} {...stylex.props(styles.cut, styles.quiet)}>
            {shape.byId.get(node.parentId ?? '')?.name}
          </span>
        )
      case 'under': {
        const count = below.get(node.id) ?? 0
        return count === 0 ? (
          <span {...stylex.props(styles.none)}>{m.none()}</span>
        ) : (
          m.figure({ count })
        )
      }
      default: {
        const count = people?.all(node.id) ?? 0
        return <span {...stylex.props(count === 0 && styles.none)}>{m.figure({ count })}</span>
      }
    }
  }
  const nothing = page.total === 0 && (
    <Nothing fills state="narrowed" title={m.units_noMatch()}>
      <Button variant="outline" onClick={moves.clearAll}>
        {m.clearFilters()}
      </Button>
    </Nothing>
  )
  return (
    <>
      <FolioBody xstyle={styles.body} data-testid="units-list">
        <AtWidth from={768}>
          <DataTable
            table="org-units"
            label={m.units_all()}
            columns={columns}
            facts={page.facts}
            people={page.total}
            order={place.sort ?? AS_READ}
            moves={moves}
            words={words}
            rows={page.rows}
            rowKey={(node) => node.id}
            cell={cell}
            onOpen={(node) => onOpen(node.id)}
            onHide={() => undefined}
            picks={mayAct ? picks : undefined}
          />
          {nothing}
        </AtWidth>
        <AtWidth below={768}>
          <div {...stylex.props(styles.hand)}>
            {nothing ||
              page.rows.map((node) => (
                <HandLine
                  key={node.id}
                  data-row={node.id}
                  name={<Marked text={node.name} sought={place.search} />}
                  beside={shape.typeById.get(node.orgTypeId)?.name}
                  under={
                    aboveOf(shape, node.id)
                      .slice(-NEAR)
                      .map(({ name }) => name)
                      .join(' / ') || null
                  }
                  {...(people === null
                    ? {}
                    : { end: m.peopleCount({ count: people.all(node.id) }) })}
                  onOpen={() => onOpen(node.id)}
                />
              ))}
          </div>
        </AtWidth>
      </FolioBody>
      <ListFoot
        page={page.page}
        size={LIST_ROWS}
        total={page.total}
        moves={moves}
        label={m.units_all()}
        shown={(range) => m.unitsShown(range)}
        picked={ids.length === 0 ? null : m.units_picked({ count: ids.length })}
        onDrop={drop}
      >
        <PickedKey name={m.act_move()} onPress={() => onAct({ kind: 'move', ids })} />
        <PickedKey name={m.act_retype()} onPress={() => onAct({ kind: 'retype', ids })} />
        <PickedKey name={m.remove()} onPress={() => onAct({ kind: 'delete', ids })} />
      </ListFoot>
    </>
  )
}
