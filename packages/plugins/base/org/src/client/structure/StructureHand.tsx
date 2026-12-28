import { useMemo } from 'react'
import { BuildingIcon } from 'lucide-react'
import { UNITS_LOG } from '../reads.ts'
import {
  FolioHead,
  FolioSheet,
  HandCardWaits,
  HandPage,
  type HandTile,
  HandTiles,
} from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { actLogFigure } from '@qualy/ui-contract'
import { UiSlot } from '@qualy/web-runtime'
import { Seek } from '@qualy/web-table/seek'
import { UnitCards, UnitMatches } from '@qualy/web-table/unit-cards'
import { useTablePlace } from '@qualy/web-table/use-place'
import type { OrgShape } from '../shape.ts'
import type { OnAct } from './acts.ts'
import { NewUnits } from './NewUnits.tsx'
import { pickedUnits } from './units-of.ts'
import * as m from '#messages'

// The organization as its page begins in the hand: the units under the topmost, and
// what else there is of all of them.

/** so many are listed under a few letters */
const FOUND = 60

/** the names of what is opened from here, as the address says them */
export interface StructureWays {
  readonly all: string
  readonly log: string
  readonly bin: string
}

export function StructureHand({
  shape,
  readable,
  deleted,
  ways,
  refresh,
  onShow,
  onOpen,
  onAct,
}: {
  /** null while the units are on their way */
  shape: OrgShape | null
  /** the reader may read what was done about units */
  readable: boolean
  /** how many units were taken away; null for whoever may not see those */
  deleted: number | null | undefined
  ways: StructureWays
  refresh: () => Promise<unknown>
  onShow: (view: string) => void
  onOpen: (id: string) => void
  onAct: OnAct
}) {
  const { place, go } = useTablePlace()
  const units = useMemo(() => (shape === null ? [] : pickedUnits(shape)), [shape])
  const root = shape?.roots[0]
  const sought = place.search.trim()
  const told = shape !== null && shape.people !== null
  const figureOf = told
    ? ({ within }: { readonly within: number }) => m.figure({ count: within })
    : undefined
  const tiles: readonly HandTile[] = [
    {
      id: ways.all,
      name: m.units_all(),
      says: shape === null ? '' : m.types_count({ count: shape.nodes.length }),
      onPick: () => onShow(ways.all),
    },
    ...(readable
      ? [
          {
            id: ways.log,
            name: m.log(),
            says: <UiSlot token={actLogFigure} context={UNITS_LOG} />,
            onPick: () => onShow(ways.log),
          },
        ]
      : []),
    ...(deleted === null
      ? []
      : [
          {
            id: ways.bin,
            name: m.bin_title(),
            says: deleted === undefined ? '' : m.types_count({ count: deleted }),
            onPick: () => onShow(ways.bin),
          },
        ]),
  ]
  return (
    <FolioSheet>
      <FolioHead
        page={m.navigation_organization()}
        title={m.navigation_organization()}
        tools={
          <Seek
            whole
            label={m.unitName()}
            sought={place.search}
            onSeek={(search) => go({ search })}
          />
        }
        {...(shape !== null && root?.manageable === true
          ? { keys: <NewUnits shape={shape} parent={root} refresh={refresh} onAct={onAct} /> }
          : {})}
      />
      <HandPage data-testid="structure-contents">
        {sought === '' ? (
          <>
            <HandTiles tiles={tiles} />
            {shape === null ? (
              <HandCardWaits rows={[1, 2, 4]} />
            ) : (
              <UnitCards rooted units={units} figureOf={figureOf} onPick={({ id }) => onOpen(id)} />
            )}
          </>
        ) : units.some(({ name }) => name.toLowerCase().includes(sought.toLowerCase())) ? (
          <UnitMatches
            units={units}
            sought={sought}
            most={FOUND}
            figureOf={figureOf}
            onPick={({ id }) => onOpen(id)}
          />
        ) : (
          shape !== null && (
            <Nothing state="narrowed" icon={BuildingIcon} title={m.units_noMatch()} />
          )
        )}
      </HandPage>
    </FolioSheet>
  )
}
