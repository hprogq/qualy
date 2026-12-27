import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowLeftIcon } from 'lucide-react'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useLoadFailure } from '@qualy/web-runtime'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { OutlineRows } from '@qualy/ui/outline'
import { useWhen } from '@qualy/web-runtime/when'
import { Marked } from '@qualy/web-table/marked'
import type { Candidate } from './adding.ts'
import type { Adding } from './use-adding.ts'
import * as m from '#messages'

// The people on the right: those of the unit that is open, whom a search or a
// pasted list finds, or everybody that was taken - each by how they stand to
// the roster, with what is known of whoever was on it before.

const styles = stylex.create({
  head: {
    display: 'flex',
    flexShrink: 0,
    minHeight: { default: 52, [breakpoints.phone]: 54 },
    alignItems: 'center',
    gap: 10,
    paddingInline: { default: 24, [breakpoints.phone]: 8 },
  },
  named: {
    display: { default: 'flex', [breakpoints.phone]: 'block' },
    minWidth: 0,
    alignItems: 'baseline',
    gap: 10,
  },
  title: {
    display: { default: 'inline', [breakpoints.phone]: 'block' },
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 600,
  },
  about: {
    flexShrink: 0,
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  act: { marginInlineStart: 'auto', flexShrink: 0, marginInlineEnd: -10 },
  back: {
    width: 40,
    height: 44,
    flexShrink: 0,
    display: { default: 'none', [breakpoints.phone]: 'grid' },
  },
  glyph: { width: 18, height: 18 },
  list: {
    minHeight: 0,
    flexGrow: 1,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
    paddingBlockEnd: 16,
    paddingInline: { default: 16, [breakpoints.phone]: 0 },
  },
  group: {
    paddingBlockStart: 10,
    paddingBlockEnd: 4,
    paddingInline: 8,
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  groupMany: { marginInlineStart: 8, fontVariantNumeric: 'tabular-nums' },
  person: {
    display: 'flex',
    minHeight: { default: 38, [breakpoints.phone]: 56 },
    alignItems: 'center',
    gap: 12,
    paddingBlock: { default: 4, [breakpoints.phone]: 6 },
    paddingInline: 8,
    borderRadius: 8,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    cursor: 'pointer',
  },
  still: { cursor: 'default', color: tokens.mutedForeground },
  seat: { width: 18, flexShrink: 0 },
  words: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexWrap: { default: 'nowrap', [breakpoints.phone]: 'wrap' },
    alignItems: 'baseline',
    columnGap: 14,
  },
  name: { flexShrink: 0, minWidth: { default: 56, [breakpoints.phone]: 0 }, fontWeight: 500 },
  opens: {
    padding: 0,
    textAlign: 'start',
    color: tokens.foreground,
    borderRadius: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  number: {
    flexShrink: 0,
    fontSize: { default: 14, [breakpoints.phone]: 13 },
    color: tokens.surfaceMutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  end: {
    display: 'flex',
    minWidth: 0,
    flexBasis: { default: 'auto', [breakpoints.phone]: '100%' },
    alignItems: 'baseline',
    justifyContent: { default: 'flex-end', [breakpoints.phone]: 'flex-start' },
    gap: 12,
    marginInlineStart: { default: 'auto', [breakpoints.phone]: 0 },
    fontSize: 13,
  },
  note: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  unit: { flexShrink: 0 },
  none: {
    margin: 0,
    paddingBlock: 48,
    paddingInline: 24,
    textAlign: 'center',
    color: tokens.mutedForeground,
  },
  rest: {
    margin: 0,
    paddingBlock: 10,
    paddingInline: 8,
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  due: { color: tokens.warningForeground },
})

function PersonLine({
  adding,
  person,
  sought = '',
  unit,
}: {
  adding: Adding
  person: Candidate
  sought?: string
  /** the unit is said where they do not all stand at the one that is open */
  unit: boolean
}) {
  const when = useWhen()
  const inside = person.stands === 'inside'
  const type =
    adding.types.length > 1 && (adding.asked.size > 1 || !adding.asked.has(person.userTypeId))
      ? adding.types.find(({ id }) => id === person.userTypeId)?.name
      : undefined
  const note =
    person.stands === 'gone'
      ? m.people_wasOff({
          at: person.removedAt === null ? '' : when.day(Date.parse(person.removedAt)),
          why: person.reason ?? m.people_noReason(),
        })
      : inside
        ? m.people_onRoster()
        : null
  return (
    <label data-person={person.userId} {...stylex.props(styles.person, inside && styles.still)}>
      <span {...stylex.props(styles.seat)}>
        {!inside && (
          <Checkbox
            aria-label={m.table_pick({ name: person.name })}
            checked={adding.isTaken(person)}
            onCheckedChange={() => adding.turnPerson(person)}
          />
        )}
      </span>
      <span {...stylex.props(styles.words)}>
        <span {...stylex.props(styles.name)}>
          <Marked text={person.name} sought={sought} />
        </span>
        <span {...stylex.props(styles.number)}>
          <Marked text={person.businessNo ?? ''} sought={sought} />
        </span>
        {type !== undefined && <span {...stylex.props(styles.note)}>{type}</span>}
        <span {...stylex.props(styles.end)}>
          {note !== null && <span {...stylex.props(styles.note)}>{note}</span>}
          {unit && (
            <span {...stylex.props(styles.unit)}>
              {adding.labels.get(person.unitId) ?? person.unitName}
            </span>
          )}
        </span>
      </span>
    </label>
  )
}

/** a unit the words name: taken whole from here, or opened */
function UnitLine({ adding, unitId }: { adding: Adding; unitId: string }) {
  const name = adding.labels.get(unitId) ?? ''
  const { free, taken } = adding.counts.within.get(unitId)!
  return (
    <div data-unit={unitId} {...stylex.props(styles.person, styles.still)}>
      <span {...stylex.props(styles.seat)}>
        <Checkbox
          aria-label={m.table_pick({ name })}
          checked={free > 0 && taken === free ? true : taken > 0 ? 'indeterminate' : false}
          disabled={free === 0}
          onCheckedChange={() => adding.turnUnit(unitId)}
        />
      </span>
      <span {...stylex.props(styles.words)}>
        <button
          type="button"
          onClick={() => adding.toUnit(unitId)}
          {...stylex.props(styles.name, styles.opens)}
        >
          <Marked text={name} sought={adding.words} />
        </button>
        <span {...stylex.props(styles.end)}>
          <span {...stylex.props(styles.note)}>{m.people_canAdd({ count: free })}</span>
        </span>
      </span>
    </div>
  )
}

interface Group {
  readonly key: string
  readonly name: string | null
  readonly many: number
  readonly people: readonly Candidate[]
}

function Groups({
  adding,
  groups,
  sought,
  unit,
}: {
  adding: Adding
  groups: readonly Group[]
  sought?: string
  unit: boolean
}) {
  return groups
    .filter(({ many }) => many > 0)
    .map(({ key, name, many, people }) => (
      <section key={key} {...(name === null ? {} : { 'aria-label': name })}>
        {name !== null && (
          <div {...stylex.props(styles.group)}>
            {name}
            <span {...stylex.props(styles.groupMany)}>{m.queue_many({ count: many })}</span>
          </div>
        )}
        {people.map((person) => (
          <PersonLine
            key={person.userId}
            adding={adding}
            person={person}
            unit={unit}
            {...(sought === undefined ? {} : { sought })}
          />
        ))}
        {many > people.length && (
          <p {...stylex.props(styles.rest)}>{m.people_firstOnly({ count: people.length })}</p>
        )}
      </section>
    ))
}

function Pane({
  title,
  about,
  act,
  onBack,
  children,
}: {
  title: ReactNode
  about?: string | undefined
  act?: { readonly name: string; readonly go: () => void } | undefined
  /** back to the units, in the hand */
  onBack?: (() => void) | undefined
  children: ReactNode
}) {
  return (
    <>
      <div {...stylex.props(styles.head)}>
        {onBack !== undefined && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={m.people_backToUnits()}
            onClick={onBack}
            className={stylex.props(styles.back).className}
          >
            <ArrowLeftIcon aria-hidden {...stylex.props(styles.glyph)} />
          </Button>
        )}
        <span {...stylex.props(styles.named)}>
          <span {...stylex.props(styles.title)}>{title}</span>
          {about !== undefined && <span {...stylex.props(styles.about)}>{about}</span>}
        </span>
        {act !== undefined && (
          <Button
            variant="ghost"
            size="sm"
            onClick={act.go}
            className={stylex.props(styles.act).className}
          >
            {act.name}
          </Button>
        )}
      </div>
      <div {...stylex.props(styles.list)}>{children}</div>
    </>
  )
}

export function AddPane({ adding }: { adding: Adding }) {
  const failures = useLoadFailure()
  const numberName = useTerm(authTerms.businessNumber)
  const { view, unitId, counts, units } = adding
  const read = view === 'found' ? adding.found : view === 'pasted' ? adding.byNumber : adding.inUnit
  const reading = (children: ReactNode) => (
    <AsyncSection
      pending={read.isPending && read.fetchStatus !== 'idle' && !read.isError}
      error={read.isError && read.data === undefined ? failures.of(read.error) : null}
      retrying={read.isFetching}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => void read.refetch()}
      skeleton={<OutlineRows single lead="box" />}
    >
      {children}
    </AsyncSection>
  )
  if (view === 'taken') {
    const { selection, unitsTaken, labels } = adding
    const alone = [...selection.people.values()]
    return (
      <Pane
        title={m.people_taken()}
        about={m.table_people({ count: adding.many })}
        {...(adding.many === 0 ? {} : { act: { name: m.people_takeNone(), go: adding.clear } })}
        onBack={() => adding.setShowsTaken(false)}
      >
        {adding.many === 0 && <p {...stylex.props(styles.none)}>{m.people_takenNobody()}</p>}
        {/* whoever goes with a unit is not listed one by one: they were never all read */}
        {unitsTaken.length > 0 && (
          <section>
            <div {...stylex.props(styles.group)}>{m.records_unit()}</div>
            {unitsTaken.map((one) => (
              <div
                key={one.unitId}
                data-unit={one.unitId}
                {...stylex.props(styles.person, styles.still)}
              >
                <span {...stylex.props(styles.words)}>
                  <span {...stylex.props(styles.name)}>{labels.get(one.unitId)}</span>
                  <span {...stylex.props(styles.end)}>
                    <span {...stylex.props(styles.note)}>
                      {one.taken < one.free
                        ? m.choosing_someOf({ count: one.taken, all: one.free })
                        : m.table_people({ count: one.taken })}
                    </span>
                    <Button variant="ghost" size="sm" onClick={() => adding.dropUnit(one)}>
                      {m.people_letGo()}
                    </Button>
                  </span>
                </span>
              </div>
            ))}
          </section>
        )}
        <Groups
          adding={adding}
          unit
          groups={[
            {
              key: 'alone',
              name: unitsTaken.length > 0 ? m.people_people() : null,
              many: alone.length,
              people: alone,
            },
          ]}
        />
      </Pane>
    )
  }
  if (view === 'pasted') {
    const answer = adding.byNumber.data
    const of = (stands: Candidate['stands']) => {
      const people = (answer?.people ?? []).filter((one) => one.stands === stands)
      return { people, many: people.length }
    }
    const missing = answer?.missing ?? []
    return (
      <Pane
        title={m.people_pasted({ count: adding.pasted.length, number: numberName })}
        about={answer === undefined ? undefined : m.people_canAdd({ count: of('free').many })}
        act={{ name: m.people_dropPasted(), go: adding.dropPasted }}
      >
        {reading(
          <>
            {missing.length > 0 && (
              <section aria-label={m.people_notFound()}>
                <div {...stylex.props(styles.group)}>
                  {m.people_notFound()}
                  <span {...stylex.props(styles.groupMany)}>
                    {m.queue_many({ count: missing.length })}
                  </span>
                </div>
                {missing.map((number) => (
                  <div key={number} {...stylex.props(styles.person, styles.still)}>
                    <span {...stylex.props(styles.seat)} />
                    <span {...stylex.props(styles.words)}>
                      <span {...stylex.props(styles.number, styles.due)}>{number}</span>
                      <span {...stylex.props(styles.end)}>
                        <span {...stylex.props(styles.note)}>
                          {m.people_missingNone({ number: numberName })}
                        </span>
                      </span>
                    </span>
                  </div>
                ))}
              </section>
            )}
            <Groups
              adding={adding}
              unit
              groups={[
                { key: 'gone', name: m.people_groupGone(), ...of('gone') },
                { key: 'inside', name: m.people_groupInside(), ...of('inside') },
                { key: 'free', name: m.people_groupFree(), ...of('free') },
              ]}
            />
          </>,
        )}
      </Pane>
    )
  }
  if (view === 'found') {
    const answer = adding.found.data
    const all = answer === undefined ? 0 : answer.free.many + answer.gone.many + answer.inside.many
    const named = adding.unitsFound
    return (
      <Pane
        title={m.people_foundBy({ words: adding.words })}
        about={answer === undefined ? undefined : m.table_people({ count: all })}
      >
        {reading(
          answer === undefined ? null : all + named.length === 0 ? (
            <p {...stylex.props(styles.none)}>{m.people_foundNobody()}</p>
          ) : (
            <>
              {named.length > 0 && (
                <section aria-label={m.people_foundUnits()}>
                  <div {...stylex.props(styles.group)}>{m.records_unit()}</div>
                  {named.map((id) => (
                    <UnitLine key={id} adding={adding} unitId={id} />
                  ))}
                </section>
              )}
              <Groups
                adding={adding}
                unit
                sought={adding.words}
                groups={[
                  { key: 'free', name: m.people_groupFree(), ...answer.free },
                  { key: 'gone', name: m.people_groupGone(), ...answer.gone },
                  { key: 'inside', name: m.people_groupInside(), ...answer.inside },
                ]}
              />
            </>
          ),
        )}
      </Pane>
    )
  }
  if (unitId === null)
    return adding.sources.data === undefined ? null : (
      <Pane title={m.people_people()}>
        <p {...stylex.props(styles.none)}>
          {m.roster_importNoUnits()}
          <br />
          {m.roster_importNoUnitsHint()}
        </p>
      </Pane>
    )
  const here = units.find(({ id }) => id === unitId)
  const { free, inside, taken } = counts.within.get(unitId)!
  const answer = adding.inUnit.data
  const nobody = answer !== undefined && answer.free.many + answer.gone.many === 0
  return (
    <Pane
      title={here?.name}
      about={[
        m.people_canAdd({ count: free }),
        ...(inside > 0 ? [m.people_alreadyOn({ count: inside })] : []),
      ].join(m.records_comma())}
      {...(free === 0
        ? {}
        : {
            act: {
              name: taken === free ? m.people_takeNoneHere() : m.people_takeAllHere(),
              go: () => adding.turnUnit(unitId),
            },
          })}
      onBack={adding.leaveUnit}
    >
      {adding.asked.size === 0 ? (
        <p {...stylex.props(styles.none)}>{m.people_noType()}</p>
      ) : (
        reading(
          answer === undefined ? null : nobody ? (
            <p {...stylex.props(styles.none)}>
              {inside > 0 ? m.people_allOn() : m.people_nobodyHere()}
            </p>
          ) : (
            <Groups
              adding={adding}
              unit={units.some(({ parentId }) => parentId === unitId)}
              groups={[
                {
                  key: 'free',
                  name: answer.gone.many > 0 ? m.people_groupFree() : null,
                  ...answer.free,
                },
                { key: 'gone', name: m.people_groupGone(), ...answer.gone },
              ]}
            />
          ),
        )
      )}
    </Pane>
  )
}
