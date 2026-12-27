import * as stylex from '@stylexjs/stylex'
import { SearchIcon } from 'lucide-react'
import { ContentsGap, ContentsHead, ContentsLine, ContentsList } from '@qualy/ui/folio'
import { Input } from '@qualy/ui/input'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { pathsJoined } from '@qualy/web-table/unit-lines'
import type { UnitTree } from '@qualy/web-table/use-unit-tree'
import type { StaffGo } from './use-staff-go.ts'
import type { Staff } from './use-staff.ts'
import { useStaffUnits } from './units.ts'
import * as m from '#messages'

// The units of the round with how many people hold something at each, and a
// dot at every one that has a step of review nobody is there for - or has one
// under it. Over them everybody, and everything that was done.

/** as many units as are found by reading down them; past that there is a field to find one */
export const READABLE = 40

const styles = stylex.create({
  figure: { display: 'inline-flex', alignItems: 'center', gap: 10 },
  dot: { width: 8, height: 8, borderRadius: '50%', backgroundColor: marks.due },
  glyph: { width: 14, height: 14 },
  field: { height: { default: 34, [breakpoints.phone]: 44 } },
  none: {
    margin: 0,
    paddingBlock: 12,
    paddingInline: 12,
    fontSize: 13,
    color: tokens.mutedForeground,
  },
})

function Figure({ many, vacant }: { many: number; vacant: boolean }) {
  return (
    <span {...stylex.props(styles.figure)}>
      {vacant && (
        <span
          role="img"
          aria-label={m.access_dutyVacant()}
          title={m.access_dutyVacant()}
          {...stylex.props(styles.dot)}
        />
      )}
      {m.queue_many({ count: many })}
    </span>
  )
}

/** the units as lines to choose from, on their page at a desk and in a sheet from below in the hand */
export function UnitLines({
  work,
  go,
  tree,
  rises = false,
  onChosen,
}: {
  work: Staff
  go: StaffGo
  tree: UnitTree
  /**
   * They are chosen from in the hand, in a window over their sheet: the way
   * down to where people are takes one line there, and not one for every unit.
   */
  rises?: boolean
  onChosen?: (() => void) | undefined
}) {
  const { place, contents, over } = work
  const { unitId, tab } = place
  const vacant = new Set(
    // nobody is missing from a round that is over
    over ? [] : (contents.data?.units ?? []).flatMap((unit) => (unit.vacant ? [unit.id] : [])),
  )
  const listed = tab !== 'acts'
  const lines = rises
    ? pathsJoined(tree.lines, unitId)
    : tree.lines.map((line) => ({ ...line, above: '' }))
  const choose = (id: string | null) => {
    go.toUnit(id, tab)
    onChosen?.()
  }
  return (
    <>
      {tree.found === null && (
        <>
          <ContentsLine
            id="all"
            name={m.access_everybody()}
            figure={
              contents.data === undefined
                ? undefined
                : m.queue_many({ count: contents.data.people })
            }
            chosen={listed && unitId === null}
            tall
            strong
            onPick={() => choose(null)}
          />
          <ContentsLine
            id="acts"
            name={m.access_tabActs()}
            chosen={!listed}
            tall
            onPick={() => {
              go.toActs()
              onChosen?.()
            }}
          />
          <ContentsGap />
          {lines.map((line) => (
            <ContentsLine
              key={line.id}
              id={line.id}
              name={line.name}
              {...(line.above === '' ? {} : { under: line.above })}
              depth={line.depth}
              strong={line.depth === 0 && line.open !== null}
              quiet={line.within === 0}
              chosen={listed && unitId === line.id}
              figure={
                <Figure
                  many={line.within}
                  // one whose units stand under it leaves saying so to them
                  vacant={vacant.has(line.id) && line.open !== true}
                />
              }
              {...(line.open === null
                ? tree.nested && { fold: null }
                : {
                    fold: {
                      open: line.open,
                      label: (line.open ? m.people_fold : m.people_unfold)({ unit: line.name }),
                      onToggle: line.onTurn,
                    },
                  })}
              onPick={() => choose(line.id)}
            />
          ))}
        </>
      )}
      {tree.found?.map((unit) => (
        <ContentsLine
          key={unit.id}
          id={unit.id}
          name={unit.name}
          {...(unit.above === '' ? {} : { under: unit.above })}
          chosen={listed && unitId === unit.id}
          figure={<Figure many={unit.within} vacant={vacant.has(unit.id)} />}
          onPick={() => choose(unit.id)}
        />
      ))}
      {tree.found?.length === 0 && <p {...stylex.props(styles.none)}>{m.table_noUnit()}</p>}
      {tree.more > 0 && (
        <p {...stylex.props(styles.none)}>{m.people_moreUnits({ count: tree.more })}</p>
      )}
    </>
  )
}

/** the field that finds one of the units, there once they are more than are read down */
export function UnitSeek({ tree }: { tree: UnitTree }) {
  return (
    <Input
      type="search"
      aria-label={m.table_findUnit()}
      placeholder={m.table_unitName()}
      value={tree.sought}
      onChange={(event) => tree.setSought(event.target.value)}
      lead={<SearchIcon aria-hidden {...stylex.props(styles.glyph)} />}
      className={stylex.props(styles.field).className}
    />
  )
}

export function StaffContents({ work, go }: { work: Staff; go: StaffGo }) {
  const tree = useStaffUnits(work)
  return (
    <>
      <ContentsHead
        title={m.access_tab()}
        note={m.people_headcount()}
        {...(tree.all.length <= READABLE ? {} : { tools: <UnitSeek tree={tree} /> })}
      />
      <ContentsList label={m.access_units()}>
        <UnitLines work={work} go={go} tree={tree} />
      </ContentsList>
    </>
  )
}
