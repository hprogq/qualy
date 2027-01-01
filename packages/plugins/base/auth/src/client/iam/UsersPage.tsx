'use client'
import { useMemo, useState } from 'react'
import { AtWidth } from '@qualy/ui/at-width'
import {
  ContentsGap,
  ContentsLine,
  ContentsWaits,
  FolioBody,
  FolioHead,
  FolioPage,
  FolioSheet,
} from '@qualy/ui/folio'
import {
  actLog,
  peopleView,
  type PeopleViewContext,
  peopleViews,
  personAside,
  personEnd,
  personPlaces,
  personSection,
} from '@qualy/ui-contract'
import * as commonMessages from '@qualy/web-i18n/messages'
import {
  LoadFailure,
  PluginSurface,
  ScreenFill,
  UiSlot,
  useLoadFailure,
  usePageTitle,
  useSlotOffered,
  useSlotsAhead,
  useUiCollection,
  useWayBack,
} from '@qualy/web-runtime'
import { isNarrowed } from '@qualy/web-table/place'
import { cardedAt } from '@qualy/web-table/unit-cards'
import { UnitSeek } from '@qualy/web-table/unit-seek'
import { UnitTreeLines } from '@qualy/web-table/unit-tree-lines'
import { useUnitTree } from '@qualy/web-table/use-unit-tree'
import { DirectorySheet } from './users/DirectorySheet.tsx'
import { type PeopleFrame, treeOf } from './users/frame.ts'
import { type PeopleAct, PeopleDialogs } from './users/PeopleDialogs.tsx'
import { PersonPanel } from './users/PersonPanel.tsx'
import { PeopleHand } from './users/PeopleHand.tsx'
import { EVERYBODY, LOG, PEOPLE_LOG, peoplePlaceOf } from './users/reads.ts'
import { type Directory, useDirectory } from './users/use-directory.ts'
import * as m from '#messages'

// The people of the organization: the units they stand at are the contents,
// and whoever is opened is read beside the list. What another plugin keeps of
// people as a whole is a list of its own among the contents.

/** so many lines of the tree stand open until somebody opens more */
const AT_FIRST = 40
/** so few units are found by reading down them */
const FEW = 12

/** as deep as units usually stand, for as long as nobody knows them */
const DEPTHS = [0, 1, 2, 3, 4, 4, 4, 4, 3, 2, 3, 4, 4, 1, 1]
/** what the page is drawn with before anybody has said what there is to people */
const NOBODY: PeopleFrame = { units: [], orgTypes: [], userTypes: [], ways: [] }

function People({
  directory,
  frame,
  waits,
}: {
  directory: Directory
  frame: PeopleFrame
  /** the units and kinds are still on their way */
  waits: boolean
}) {
  const { place, list, show } = directory
  const readable = useSlotOffered(actLog)
  // whoever is opened is a press away, and so is what other plugins say of them
  useSlotsAhead(personAside, personEnd, personPlaces, personSection, peopleView, actLog)
  const views = useUiCollection(peopleViews)
  const [act, setAct] = useState<PeopleAct | null>(null)
  const view = views.find(({ id }) => id === place.view)
  const log = place.view === LOG && readable
  const whole = view === undefined && !log
  const unitId = whole ? place.table.unitId : null
  // the figures are of whom the list is narrowed to, wherever they stand
  const counted = list.data?.units
  const units = useMemo(() => treeOf(frame.units, counted ?? []), [frame.units, counted])
  const tree = useUnitTree(units, unitId, { whole: true, atFirst: AT_FIRST })
  /** in the hand a list is a page over the contents it was opened from */
  const over = useMemo(() => {
    const at = place.within === '' ? place.table.unitId : place.within
    const listing = at === null ? null : cardedAt(frame.units, at)
    return frame.units.find(({ id }) => id === listing)
  }, [place.within, place.table.unitId, frame.units])
  const back = useWayBack({
    page: 'auth/users',
    ...(over === undefined ? {} : { search: { within: over.id } }),
    isIt: (before) => !peoplePlaceOf((key) => before.searchParams.get(key) ?? '').listed,
    label: commonMessages.action_backTo({ name: over?.name ?? m.users_title() }),
  })
  const narrowed = place.numbers.length > 0 || isNarrowed({ ...place.table, unitId: null })
  const all = units.reduce((sum, { many }) => sum + many, 0)
  const open = (id: string) => {
    tree.setSought('')
    show({ unitId: id })
  }
  return (
    <>
      <FolioPage
        title={m.users_title()}
        opened={!whole ? place.view : (unitId ?? (place.listed ? EVERYBODY : place.within))}
        back={back}
        note={narrowed && whole ? m.people_noteMatching() : m.people_note()}
        {...(frame.units.length > FEW || waits
          ? {
              tools: (
                // it looks through lines that are not here yet
                <div inert={waits}>
                  <UnitSeek tree={tree} />
                </div>
              ),
            }
          : {})}
        lines={
          <>
            {tree.found === null && (
              <>
                <ContentsLine
                  id="all"
                  tall
                  strong
                  name={m.people_all()}
                  {...(counted === undefined ? {} : { figure: m.people_figure({ count: all }) })}
                  chosen={whole && unitId === null}
                  onPick={() => show({})}
                />
                {views
                  .toSorted((one, other) => one.order - other.order)
                  .map(({ id, label }) => (
                    <ContentsLine
                      key={id}
                      id={id}
                      name={label}
                      chosen={view?.id === id}
                      onPick={() => show({ view: id })}
                    />
                  ))}
                {readable && (
                  <ContentsLine
                    id={LOG}
                    name={m.people_log()}
                    chosen={log}
                    onPick={() => show({ view: LOG })}
                  />
                )}
                <ContentsGap />
              </>
            )}
            {waits && <ContentsWaits depths={DEPTHS} />}
            <UnitTreeLines
              tree={tree}
              chosen={unitId}
              {...(counted === undefined
                ? {}
                : {
                    figure: ({ within }) => m.people_figure({ count: within }),
                    quiet: (id) => narrowed && units.find((one) => one.id === id)?.within === 0,
                  })}
              onPick={open}
            />
          </>
        }
      >
        {view !== undefined ? (
          <FolioSheet>
            <PluginSurface
              surface={{ kind: 'slot', slot: peopleView.key, id: view.id }}
              props={{
                context: {
                  page: m.users_title(),
                  title: view.label,
                  contentsLabel: m.people_choose(),
                } satisfies PeopleViewContext,
              }}
              loading={
                <FolioHead
                  ruled
                  page={m.users_title()}
                  title={view.label}
                  contentsLabel={m.people_choose()}
                />
              }
              fallback={() => null}
              missing={null}
            />
          </FolioSheet>
        ) : log ? (
          <FolioSheet>
            <FolioHead
              ruled
              page={m.users_title()}
              title={m.people_log()}
              contentsLabel={m.people_choose()}
            />
            <FolioBody>
              <UiSlot token={actLog} context={PEOPLE_LOG} />
            </FolioBody>
          </FolioSheet>
        ) : (
          <>
            {/* a desk has the list there all along, whatever it is narrowed to */}
            <AtWidth from={768} everywhere={place.listed}>
              <DirectorySheet directory={directory} frame={frame} waits={waits} onAct={setAct} />
            </AtWidth>
            {!place.listed && (
              <AtWidth below={768}>
                <PeopleHand
                  directory={directory}
                  frame={frame}
                  waits={waits}
                  views={views}
                  readable={readable}
                />
              </AtWidth>
            )}
          </>
        )}
      </FolioPage>
      {!waits && (
        <>
          <PersonPanel directory={directory} frame={frame} onAct={setAct} />
          <PeopleDialogs
            frame={frame}
            act={act}
            directory={directory}
            onClose={() => setAct(null)}
          />
        </>
      )}
    </>
  )
}

export default function UsersPage() {
  usePageTitle(m.users_title())
  const directory = useDirectory()
  const failures = useLoadFailure()
  const { frame } = directory
  return (
    <>
      <ScreenFill />
      {frame.data !== undefined || !frame.isError ? (
        <People
          directory={directory}
          frame={frame.data ?? NOBODY}
          waits={frame.data === undefined}
        />
      ) : (
        <FolioPage title={m.users_title()} opened="">
          <FolioSheet>
            <FolioHead ruled page={m.users_title()} title={m.users_title()} />
            <FolioBody inset>
              <LoadFailure
                failure={failures.of(frame.error)}
                retrying={frame.isFetching}
                onRetry={() => void frame.refetch()}
              />
            </FolioBody>
          </FolioSheet>
        </FolioPage>
      )}
    </>
  )
}
