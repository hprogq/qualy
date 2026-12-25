import * as stylex from '@stylexjs/stylex'
import { SearchIcon } from 'lucide-react'
import { ContentsGap, ContentsHead, ContentsLine, ContentsList } from '@qualy/ui/folio'
import { Input } from '@qualy/ui/input'
import { liveStateOf, LiveMark } from '@qualy/ui/live-mark'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { type UnitTree } from '../table/use-unit-tree.ts'
import { isSought } from './reads.ts'
import type { RosterGo } from './use-roster-go.ts'
import type { Roster } from './use-roster.ts'
import { wholeName, useRosterUnits } from './units.ts'
import * as m from '#messages'

// The units the people of the round stand in, each with how many there are
// and, once anything narrows the list, how many of those are left: which
// class still has somebody who filed nothing is read off this, not asked for
// class by class. Over them everybody, and what was done to the roster.

/** as many units as are found by reading down them; past that there is a field to find one */
export const READABLE = 40

const styles = stylex.create({
  figures: { display: 'flex', alignItems: 'baseline', justifyContent: 'flex-end' },
  hit: { fontWeight: 600, color: tokens.foreground },
  all: {
    minWidth: 46,
    fontWeight: 400,
    textAlign: 'end',
    color: tokens.mutedForeground,
  },
  heads: { display: 'flex', justifyContent: 'flex-end' },
  headAll: { minWidth: 46, textAlign: 'end' },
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

/** how many there are, and before that how many of them are left where something narrows the list */
function Figures({ hit, all }: { hit: number | null; all: number }) {
  return (
    <span {...stylex.props(styles.figures)}>
      {hit !== null && hit > 0 && (
        <span {...stylex.props(styles.hit)}>{m.queue_many({ count: hit })}</span>
      )}
      <span {...stylex.props(styles.all)}>{m.queue_many({ count: all })}</span>
    </span>
  )
}

export function FigureHeads({ narrowed }: { narrowed: boolean }) {
  return (
    <span {...stylex.props(styles.heads)}>
      {narrowed && m.queue_narrowed()}
      <span {...stylex.props(styles.headAll)}>{m.people_headcount()}</span>
    </span>
  )
}

/** the units as lines to choose from, on their page at a desk and in a sheet from below in the hand */
export function UnitLines({
  work,
  go,
  tree,
  marked = true,
  onChosen,
}: {
  work: Roster
  go: RosterGo
  tree: UnitTree
  /** the lines stand beside their sheet, so the one that is open is marked */
  marked?: boolean
  onChosen?: (() => void) | undefined
}) {
  const { place, contents, people } = work
  const { unitId } = place.table
  const hits = isSought(place)
    ? new Map((people.data?.units ?? []).map((one) => [one.id, one]))
    : null
  const hitOf = (id: string) => (hits === null ? null : (hits.get(id)?.within ?? 0))
  const open = (id: string) => marked && place.tab !== 'changes' && unitId === id
  const choose = (id: string | null) => {
    go.toUnit(id, place.tab)
    onChosen?.()
  }
  const found =
    hits === null ? null : [...hits.values()].filter(({ parentId }) => parentId === null)
  return (
    <>
      {tree.found === null && (
        <>
          <ContentsLine
            id="all"
            name={wholeName(work)}
            figure={
              contents.data === undefined ? undefined : (
                <Figures
                  hit={found === null ? null : found.reduce((sum, { within }) => sum + within, 0)}
                  all={contents.data.people}
                />
              )
            }
            chosen={marked && place.tab !== 'changes' && unitId === null}
            tall
            strong
            onPick={() => choose(null)}
          />
          {marked && (
            <ContentsLine
              id="changes"
              name={m.people_changes()}
              chosen={place.tab === 'changes'}
              tall
              onPick={go.toChanges}
            />
          )}
          <ContentsGap />
          {tree.lines.map((line) => {
            const hit = hitOf(line.id)
            return (
              <ContentsLine
                key={line.id}
                id={line.id}
                name={line.name}
                depth={line.depth}
                strong={line.depth === 0 && line.open !== null}
                quiet={hit === 0}
                chosen={open(line.id)}
                figure={<Figures hit={hit} all={line.within} />}
                {...(line.open === null
                  ? {}
                  : {
                      fold: {
                        open: line.open,
                        label: (line.open ? m.people_fold : m.people_unfold)({ unit: line.name }),
                        onToggle: line.onTurn,
                      },
                    })}
                onPick={() => choose(line.id)}
              />
            )
          })}
        </>
      )}
      {tree.found?.map((unit) => (
        <ContentsLine
          key={unit.id}
          id={unit.id}
          name={unit.name}
          {...(unit.above === '' ? {} : { under: unit.above })}
          quiet={hitOf(unit.id) === 0}
          chosen={open(unit.id)}
          figure={<Figures hit={hitOf(unit.id)} all={unit.within} />}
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

export function RosterContents({ work, go }: { work: Roster; go: RosterGo }) {
  const { place } = work
  const tree = useRosterUnits(work)
  const state = liveStateOf(work.line)
  return (
    <>
      <ContentsHead
        title={m.participantResults_tab()}
        note={
          state === null ? (
            <FigureHeads narrowed={isSought(place)} />
          ) : (
            <LiveMark
              state={state}
              {...(state === 'waiting' ? { hint: m.result_liveWaiting({ polling: 'yes' }) } : {})}
            >
              {m.result_live({ state })}
            </LiveMark>
          )
        }
        {...(tree.all.length <= READABLE ? {} : { tools: <UnitSeek tree={tree} /> })}
      />
      <ContentsList label={m.people_units()}>
        <UnitLines work={work} go={go} tree={tree} />
      </ContentsList>
    </>
  )
}
