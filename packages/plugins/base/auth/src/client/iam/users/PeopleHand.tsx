import { useEffect, useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { UsersIcon } from 'lucide-react'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import {
  FolioHead,
  FolioSheet,
  HandCard,
  HandCardWaits,
  HandPage,
  HandRow,
  HandTiles,
  HandWaits,
} from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { Words } from '@qualy/ui/outline'
import { actLogFigure, peopleViewFigure, type PeopleViewFigureContext } from '@qualy/ui-contract'
import { UiSlot } from '@qualy/web-runtime'
import { ListFoot } from '@qualy/web-table/list-foot'
import { Seek } from '@qualy/web-table/seek'
import { aboveIn, holdsUnits, UnitCards, UnitMatches } from '@qualy/web-table/unit-cards'
import { AddKeys } from './AddKeys.tsx'
import { cardedOf, type PeopleFrame } from './frame.ts'
import { PeopleLines } from './PeopleLines.tsx'
import { EVERYBODY, LOG, PEOPLE_LOG, PEOPLE_ROWS } from './reads.ts'
import type { Directory } from './use-directory.ts'
import * as m from '#messages'

// The page of people as it begins in the hand: whom it can show, by the units they
// stand at, and a field that finds a person or a unit wherever they are.

/** so many units are listed over the people of the same words */
const UNITS_FOUND = 4

const styles = stylex.create({
  units: { paddingBlockEnd: 6 },
  stale: { opacity: 0.55 },
})

export function PeopleHand({
  directory,
  frame,
  waits,
  views,
  readable,
}: {
  directory: Directory
  frame: PeopleFrame
  /** the units and kinds are still on their way */
  waits: boolean
  /** what other plugins keep of people as a whole */
  views: readonly { readonly id: string; readonly label: string; readonly order: number }[]
  /** the reader may read what was done about people */
  readable: boolean
}) {
  const { place, list, moves, into, open, write } = directory
  const number = useTerm(authTerms.businessNumber)
  const counted = list.data?.units
  const units = useMemo(() => cardedOf(frame, counted ?? []), [frame, counted])
  const unit = units.find(({ id }) => id === place.within)
  const all = unit?.within ?? units.reduce((sum, { many }) => sum + many, 0)
  const sought = place.table.search.trim()
  const manages = frame.units.some(({ manageable }) => manageable)
  const figure = counted === undefined ? undefined : m.people_many({ count: all })
  // what was here before the first letter is not an answer to it
  const settled = !list.isPlaceholderData
  const [answered, setAnswered] = useState(sought)
  useEffect(() => {
    if (settled) setAnswered(sought)
  }, [settled, sought])
  const pick = ({ id }: { readonly id: string }) =>
    into(holdsUnits(units, id) ? { within: id } : { unitId: id })
  const everybody = () => into(unit === undefined ? { view: EVERYBODY } : { unitId: unit.id })
  const contents = (
    <HandPage data-testid="people-contents">
      {unit === undefined ? (
        <HandTiles
          tiles={[
            { id: EVERYBODY, name: m.people_all(), says: figure, onPick: everybody },
            ...views
              .toSorted((one, other) => one.order - other.order)
              .map(({ id, label }) => ({
                id,
                name: label,
                says: (
                  <UiSlot
                    token={peopleViewFigure}
                    context={{ view: id } satisfies PeopleViewFigureContext}
                  />
                ),
                onPick: () => into({ view: id }),
              })),
            ...(readable
              ? [
                  {
                    id: LOG,
                    name: m.people_log(),
                    says: <UiSlot token={actLogFigure} context={PEOPLE_LOG} />,
                    onPick: () => into({ view: LOG }),
                  },
                ]
              : []),
          ]}
        />
      ) : (
        <HandCard label={m.people_all()}>
          <HandRow id={EVERYBODY} strong name={m.people_all()} figure={figure} onPick={everybody} />
        </HandCard>
      )}
      {waits ? (
        <HandCardWaits />
      ) : (
        <UnitCards
          units={units}
          within={unit?.id ?? null}
          {...(counted === undefined
            ? {}
            : {
                figureOf: ({ within }) => m.people_figure({ count: within }),
                quietOf: ({ within }) => within === 0,
              })}
          onPick={pick}
        />
      )}
    </HandPage>
  )
  const total = list.data?.total ?? 0
  const found = (
    <>
      <div {...stylex.props(styles.units)}>
        <UnitMatches
          units={units}
          sought={sought}
          most={UNITS_FOUND}
          figureOf={({ within }) => (within === 0 ? undefined : m.people_figure({ count: within }))}
          onPick={pick}
        />
      </div>
      {answered === '' ? (
        <HandWaits />
      ) : (
        <div {...stylex.props(!settled && styles.stale)}>
          {total > 0 ? (
            <PeopleLines people={list.data?.items ?? []} sought={sought} onOpen={open} />
          ) : (
            // units that are called so are an answer as well
            !units.some(({ name }) => name.toLowerCase().includes(sought.toLowerCase())) && (
              <Nothing state="narrowed" title={m.people_noneFound()} data-testid="people-empty" />
            )
          )}
        </div>
      )}
    </>
  )
  return (
    <FolioSheet>
      <FolioHead
        page={m.users_title()}
        title={waits ? <Words w={104} h={16} /> : (unit?.name ?? m.users_title())}
        within={unit === undefined ? '' : aboveIn(units, unit.id)}
        {...(unit !== undefined || place.within !== ''
          ? {}
          : {
              tools: (
                <Seek
                  whole
                  label={m.people_seekAll({ number })}
                  sought={place.table.search}
                  onSeek={(search) => write({ q: search, page: '' })}
                />
              ),
            })}
        {...(manages
          ? { keys: <AddKeys directory={directory} frame={frame} unitId={unit?.id ?? null} /> }
          : {})}
      />
      {!waits && frame.units.length === 0 ? (
        <Nothing fills icon={UsersIcon} title={m.people_none()} />
      ) : sought === '' ? (
        contents
      ) : (
        found
      )}
      {sought !== '' && list.data !== undefined && total > PEOPLE_ROWS && (
        <ListFoot
          page={list.data.page}
          size={PEOPLE_ROWS}
          total={total}
          moves={moves}
          label={m.users_title()}
          shown={m.people_shown}
          picked={null}
          onDrop={() => {}}
        />
      )}
    </FolioSheet>
  )
}
