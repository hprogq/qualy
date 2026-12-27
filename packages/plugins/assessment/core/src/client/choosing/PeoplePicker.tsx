import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowLeftIcon, ChevronRightIcon, SearchIcon } from 'lucide-react'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useLoadFailure } from '@qualy/web-runtime'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { SearchField } from '@qualy/ui/search-field'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Bone, OutlineRows, Wave } from '@qualy/ui/outline'
import { Marked } from '@qualy/web-table/marked'
import {
  branchesOf,
  type Counted,
  depthsOf,
  type Standing,
  type UnitHere,
  withoutTops,
} from './choosing.ts'
import type { Choosing } from './use-choosing.ts'
import * as m from '#messages'

// Choosing people in one narrow column: the units with how many can be chosen
// at each, and in place of them the people of a unit that was opened, whom a
// name or a pasted list finds, or the ones that were taken.

/** up to this many units with others below them, all of those stand open */
const FEW_BRANCHES = 3
const FEW_UNITS = 60

const styles = stylex.create({
  root: {
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
  },
  top: {
    flexShrink: 0,
    paddingBlockStart: { default: 14, [breakpoints.phone]: 12 },
    paddingBlockEnd: { default: 10, [breakpoints.phone]: 8 },
    paddingInlineStart: { default: 22, [breakpoints.phone]: 16 },
    paddingInlineEnd: { default: 18, [breakpoints.phone]: 16 },
  },
  told: {
    display: 'flex',
    minHeight: { default: 26, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 10,
    marginBlockEnd: { default: 7, [breakpoints.phone]: 0 },
  },
  // in the hand it is said by the tab this stands under
  title: {
    display: { default: 'block', [breakpoints.phone]: 'none' },
    margin: 0,
    fontSize: 14,
    lineHeight: '22px',
    fontWeight: 600,
  },
  many: {
    marginInlineStart: { default: 'auto', [breakpoints.phone]: 0 },
    marginInlineEnd: { default: 0, [breakpoints.phone]: 'auto' },
    fontSize: 13,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  see: {
    height: { default: 26, [breakpoints.phone]: 44 },
    marginInlineEnd: -6,
    paddingInline: 6,
    fontSize: 13,
    fontWeight: 400,
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 25%, transparent)`,
    textUnderlineOffset: 4,
  },
  glyph: { width: 15, height: 15 },
  list: {
    minHeight: 0,
    flexGrow: 1,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
    paddingBlockEnd: 14,
    paddingInline: { default: 14, [breakpoints.phone]: 8 },
  },
  // nobody knows yet how many there are
  waiting: {
    overflow: 'hidden',
    maskImage: 'linear-gradient(to bottom, #000 55%, transparent 98%)',
  },
  seek: {
    display: 'block',
    boxSizing: 'border-box',
    height: { default: 36, [breakpoints.phone]: 44 },
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: tokens.radiusMd,
    backgroundColor: tokens.surface,
  },
  row: {
    display: 'flex',
    minHeight: { default: 34, [breakpoints.phone]: 48 },
    alignItems: 'center',
    paddingInlineEnd: 8,
    borderRadius: 8,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
  },
  inset: (depth: number) => ({ paddingInlineStart: Math.min(depth, 9) * 18 }),
  seat: {
    display: 'grid',
    width: { default: 32, [breakpoints.phone]: 40 },
    height: { default: 30, [breakpoints.phone]: 44 },
    flexShrink: 0,
    placeItems: 'center',
  },
  open: {
    display: 'flex',
    minWidth: 0,
    minHeight: { default: 32, [breakpoints.phone]: 46 },
    flexGrow: 1,
    alignItems: 'center',
    gap: 6,
    paddingInlineStart: 4,
    textAlign: 'start',
    borderRadius: 6,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  still: { cursor: 'default' },
  words: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  strong: { fontWeight: 500 },
  quiet: { color: tokens.mutedForeground },
  turn: {
    width: 13,
    height: 13,
    flexShrink: 0,
    color: tokens.mutedForeground,
    transitionProperty: { default: 'transform', '@media (prefers-reduced-motion: reduce)': 'none' },
    transitionDuration: '160ms',
  },
  turned: { transform: 'rotate(90deg)' },
  into: {
    width: 14,
    height: 14,
    flexShrink: 0,
    marginInlineEnd: -4,
    color: tokens.mutedForeground,
  },
  free: {
    marginInlineStart: 'auto',
    paddingInlineStart: 10,
    flexShrink: 0,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    fontWeight: 400,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  // ---- what stands in place of the units ----
  head: {
    display: 'flex',
    minHeight: { default: 38, [breakpoints.phone]: 50 },
    alignItems: 'center',
    gap: 2,
  },
  back: {
    width: { default: 32, [breakpoints.phone]: 40 },
    height: { default: 32, [breakpoints.phone]: 44 },
    flexShrink: 0,
  },
  named: {
    display: { default: 'flex', [breakpoints.phone]: 'block' },
    minWidth: 0,
    alignItems: 'baseline',
    gap: 10,
  },
  about: {
    flexShrink: 0,
    fontSize: 13,
    lineHeight: '18px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  headName: {
    display: { default: 'inline', [breakpoints.phone]: 'block' },
    fontWeight: 600,
  },
  act: {
    height: { default: 30, [breakpoints.phone]: 44 },
    flexShrink: 0,
    marginInlineStart: 'auto',
    marginInlineEnd: -4,
    paddingInline: 8,
    fontSize: { default: 13, [breakpoints.phone]: 15 },
  },
  group: {
    paddingBlockStart: 8,
    paddingBlockEnd: 4,
    paddingInline: 10,
    fontSize: { default: 12.5, [breakpoints.phone]: 13 },
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  groupMany: { marginInlineStart: 6, fontVariantNumeric: 'tabular-nums' },
  person: {
    display: 'flex',
    minHeight: { default: 36, [breakpoints.phone]: 56 },
    alignItems: 'center',
    paddingBlock: { default: 0, [breakpoints.phone]: 4 },
    paddingInlineEnd: 10,
    borderRadius: 8,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    cursor: 'pointer',
  },
  who: {
    display: { default: 'flex', [breakpoints.phone]: 'block' },
    minWidth: 0,
    flexShrink: 0,
    alignItems: 'baseline',
    gap: 9,
  },
  number: {
    display: 'block',
    flexShrink: 0,
    fontSize: 13,
    lineHeight: '18px',
    color: tokens.surfaceMutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  end: {
    display: 'flex',
    minWidth: 0,
    marginInlineStart: 'auto',
    paddingInlineStart: 10,
    flexDirection: { default: 'row', [breakpoints.phone]: 'column-reverse' },
    alignItems: { default: 'baseline', [breakpoints.phone]: 'flex-end' },
    columnGap: 10,
    fontSize: 13,
    lineHeight: { default: '20px', [breakpoints.phone]: '18px' },
  },
  unit: { flexShrink: 0, maxWidth: '100%', color: tokens.surfaceMutedForeground },
  due: { color: tokens.warningForeground },
  rest: { margin: 0, padding: 10, fontSize: 13, color: tokens.mutedForeground },
  none: {
    margin: 0,
    paddingBlock: 40,
    paddingInline: 10,
    textAlign: 'center',
    color: tokens.surfaceMutedForeground,
  },
})

/** what is said of somebody who may be chosen */
export interface PersonLine {
  readonly name: string
  readonly number: string | null
  /** what they have already, or why they cannot be chosen */
  readonly note: string | null
}

/** how the people of a place are read: as any query is */
export interface PeopleRead<Data> {
  readonly data: Data | undefined
  readonly isPending: boolean
  readonly isError: boolean
  readonly isFetching: boolean
  readonly fetchStatus: string
  readonly error: unknown
  readonly refetch: () => unknown
}

export interface PickerWords {
  /** what is chosen here, over the column */
  readonly title: string
  readonly seek: string
  /** the line that takes everybody there is */
  readonly everybody: string
  readonly can: (count: number) => string
  /** the people a list was pasted for, by whether they can be chosen */
  readonly canGroup: string
  readonly cannotGroup: string
  readonly missing: string
}

type Here = { readonly free: number }

interface PickerProps<
  Unit extends UnitHere & { readonly name: string },
  Person extends Standing,
  At extends Here,
> {
  readonly choosing: Choosing<Unit, Person, At>
  readonly lineOf: (person: Person) => PersonLine
  readonly idOf: (person: Person) => string
  /** whether somebody can be chosen at all */
  readonly may: (person: Person) => boolean
  /** nobody stands at the unit itself, whether they can be chosen or not */
  readonly bare: (unit: Unit) => boolean
  readonly inUnit: PeopleRead<{ readonly people: readonly Person[]; readonly many: number }>
  readonly found: PeopleRead<{ readonly people: readonly Person[]; readonly many: number }>
  readonly byNumber: PeopleRead<{
    readonly people: readonly Person[]
    readonly missing: readonly string[]
  }>
  readonly words: PickerWords
}

const checkOf = ({ free, taken }: Counted) =>
  free > 0 && taken === free ? true : taken > 0 ? ('indeterminate' as const) : false

/** a line with a box that takes everybody it stands for, and what pressing its name does */
function UnitLine({
  id,
  name,
  counted,
  depth = 0,
  open,
  into = false,
  sought = '',
  onTake,
  onOpen,
}: {
  id: string
  name: string
  counted: Counted
  depth?: number
  /** whether what is below it stands under it; not said where nothing is */
  open?: boolean | undefined
  into?: boolean
  sought?: string
  onTake: () => void
  onOpen?: (() => void) | undefined
}) {
  const { free } = counted
  const said = (
    <>
      <span
        {...stylex.props(
          styles.words,
          (depth === 0 || open !== undefined) && styles.strong,
          free === 0 && styles.quiet,
        )}
      >
        <Marked text={name} sought={sought} />
      </span>
      {open !== undefined && (
        <ChevronRightIcon aria-hidden {...stylex.props(styles.turn, open && styles.turned)} />
      )}
      <span {...stylex.props(styles.free)}>{m.queue_many({ count: free })}</span>
      {into && <ChevronRightIcon aria-hidden {...stylex.props(styles.into)} />}
    </>
  )
  return (
    <div data-unit={id} {...stylex.props(styles.row, styles.inset(depth))}>
      <span {...stylex.props(styles.seat)}>
        <Checkbox
          aria-label={m.table_pick({ name })}
          checked={checkOf(counted)}
          disabled={free === 0}
          onCheckedChange={onTake}
        />
      </span>
      {onOpen === undefined ? (
        <span {...stylex.props(styles.open, styles.still)}>{said}</span>
      ) : (
        <button
          type="button"
          {...(open === undefined ? {} : { 'aria-expanded': open })}
          onClick={onOpen}
          {...stylex.props(styles.open)}
        >
          {said}
        </button>
      )}
    </div>
  )
}

function Tree<
  Unit extends UnitHere & { readonly name: string },
  Person extends Standing,
  At extends Here,
>({ choosing, bare, words }: PickerProps<Unit, Person, At>) {
  const { units, counts, toUnit } = choosing
  const [turned, setTurned] = useState<ReadonlyMap<string, boolean>>(new Map())
  // what everything is under, and nobody stands at, is no choice of its own
  const listed = withoutTops(units, bare)
  const depths = depthsOf(listed)
  const branches = branchesOf(listed)
  const heads = listed.filter(({ id }) => depths.get(id) === 0 && branches.has(id)).length
  const usual = listed.length <= FEW_UNITS && heads < FEW_BRANCHES
  const isOpen = (id: string) => turned.get(id) ?? usual
  const shut = new Set<string>()
  const everybody = [...counts.own.values()].reduce<Counted>(
    (sum, one) => ({ free: sum.free + one.free, taken: sum.taken + one.taken }),
    { free: 0, taken: 0 },
  )
  return (
    <>
      <UnitLine
        id="everybody"
        name={words.everybody}
        counted={everybody}
        onTake={choosing.turnEverybody}
      />
      {listed.flatMap((unit) => {
        const { id, name, parentId } = unit
        if (
          parentId !== null &&
          (shut.has(parentId) || (branches.has(parentId) && !isOpen(parentId)))
        ) {
          shut.add(id)
          return []
        }
        const depth = depths.get(id) ?? 0
        const branch = branches.has(id)
        return [
          <UnitLine
            key={id}
            id={id}
            name={name}
            counted={counts.within.get(id)!}
            depth={depth}
            {...(branch ? { open: isOpen(id) } : { into: true })}
            onTake={() => choosing.turnUnit(id)}
            onOpen={
              branch ? () => setTurned(new Map(turned).set(id, !isOpen(id))) : () => toUnit(id)
            }
          />,
          // people may stand at a unit that has others below it as well
          ...(branch && isOpen(id) && !bare(unit)
            ? [
                <UnitLine
                  key={`${id} own`}
                  id={`${id} own`}
                  name={m.choosing_own()}
                  counted={counts.own.get(id)!}
                  depth={depth + 1}
                  into
                  onTake={() => choosing.turnOwn(id)}
                  onOpen={() => toUnit(id)}
                />,
              ]
            : []),
        ]
      })}
    </>
  )
}

function Head({
  name,
  about,
  act,
  onBack,
}: {
  name: string
  about?: string | undefined
  act?: { readonly name: string; readonly go: () => void } | undefined
  onBack: () => void
}) {
  return (
    <div {...stylex.props(styles.head)}>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={m.people_backToUnits()}
        onClick={onBack}
        className={stylex.props(styles.back).className}
      >
        <ArrowLeftIcon aria-hidden {...stylex.props(styles.glyph)} />
      </Button>
      <span {...stylex.props(styles.named)}>
        <span title={name} {...stylex.props(styles.words, styles.headName)}>
          {name}
        </span>
        {about !== undefined && <span {...stylex.props(styles.about)}>{about}</span>}
      </span>
      {act !== undefined && (
        <Button variant="ghost" onClick={act.go} className={stylex.props(styles.act).className}>
          {act.name}
        </Button>
      )}
    </div>
  )
}

const GroupName = ({ name, many }: { name: string; many: number }) => (
  <div {...stylex.props(styles.group)}>
    {name}
    <span {...stylex.props(styles.groupMany)}>{m.queue_many({ count: many })}</span>
  </div>
)

function PersonRow({
  line,
  id,
  unit,
  sought = '',
  taken,
  may,
  onTurn,
}: {
  line: PersonLine
  id: string
  /** the unit they stand at, where that is not said over all of them */
  unit: string | null
  sought?: string
  taken: boolean
  may: boolean
  onTurn: () => void
}) {
  return (
    <label data-person={id} {...stylex.props(styles.person, !may && styles.still)}>
      <span {...stylex.props(styles.seat)}>
        {may && (
          <Checkbox
            aria-label={m.table_pick({ name: line.name })}
            checked={taken}
            onCheckedChange={onTurn}
          />
        )}
      </span>
      <span {...stylex.props(styles.who)}>
        <span {...stylex.props(styles.strong, !may && styles.quiet)}>
          <Marked text={line.name} sought={sought} />
        </span>
        {line.number !== null && (
          <span {...stylex.props(styles.number)}>
            <Marked text={line.number} sought={sought} />
          </span>
        )}
      </span>
      <span {...stylex.props(styles.end)}>
        {line.note !== null && (
          <span title={line.note} {...stylex.props(styles.words, styles.quiet)}>
            {line.note}
          </span>
        )}
        {unit !== null && (
          <span title={unit} {...stylex.props(styles.words, styles.unit)}>
            {unit}
          </span>
        )}
      </span>
    </label>
  )
}

function Pane<
  Unit extends UnitHere & { readonly name: string },
  Person extends Standing,
  At extends Here,
>(props: PickerProps<Unit, Person, At>) {
  const { choosing, lineOf, idOf, may, words } = props
  const { view, at, labels, counts } = choosing
  const failures = useLoadFailure()
  const numberName = useTerm(authTerms.businessNumber)
  const read: PeopleRead<unknown> =
    view === 'found' ? props.found : view === 'pasted' ? props.byNumber : props.inUnit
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
  const lines = (people: readonly Person[], { unit, sought }: { unit: boolean; sought?: string }) =>
    people.map((person) => (
      <PersonRow
        key={idOf(person)}
        id={idOf(person)}
        line={lineOf(person)}
        unit={unit ? (labels.get(person.unitId) ?? null) : null}
        {...(sought === undefined ? {} : { sought })}
        taken={choosing.isTaken(person)}
        may={may(person)}
        onTurn={() => choosing.turnPerson(person)}
      />
    ))
  const first = ({ people, many }: { people: readonly Person[]; many: number }) =>
    many > people.length && (
      <p {...stylex.props(styles.rest)}>{m.people_firstOnly({ count: people.length })}</p>
    )
  if (view === 'taken')
    return (
      <>
        <Head
          name={m.people_picked({ count: choosing.many })}
          {...(choosing.many === 0
            ? {}
            : { act: { name: m.people_takeNone(), go: choosing.clear } })}
          onBack={() => choosing.setShowsTaken(false)}
        />
        {choosing.many === 0 && <p {...stylex.props(styles.none)}>{m.people_takenNobody()}</p>}
        {/* whoever goes along with a unit is not listed one by one: they were never all read */}
        {choosing.unitsTaken.map((one) => {
          const name = labels.get(one.unitId) ?? ''
          return (
            <div key={one.unitId} data-unit={one.unitId} {...stylex.props(styles.row)}>
              <span {...stylex.props(styles.open, styles.still)}>
                <span {...stylex.props(styles.words, styles.strong)}>{name}</span>
                <span {...stylex.props(styles.free)}>
                  {one.taken < one.free
                    ? m.choosing_someOf({ count: one.taken, all: one.free })
                    : m.table_people({ count: one.taken })}
                </span>
              </span>
              <Button
                variant="ghost"
                size="sm"
                aria-label={m.choosing_drop({ name })}
                onClick={() => choosing.dropUnit(one)}
                className={stylex.props(styles.act).className}
              >
                {m.people_letGo()}
              </Button>
            </div>
          )
        })}
        {lines([...choosing.selection.people.values()], { unit: true })}
      </>
    )
  if (view === 'pasted') {
    const answer = props.byNumber.data
    const can = (answer?.people ?? []).filter(may)
    const cannot = (answer?.people ?? []).filter((person) => !may(person))
    const missing = answer?.missing ?? []
    return (
      <>
        <Head
          name={m.people_pasted({ count: choosing.pasted.length, number: numberName })}
          about={answer === undefined ? undefined : words.can(can.length)}
          onBack={choosing.dropPasted}
        />
        {reading(
          <>
            {missing.length > 0 && (
              <section aria-label={m.people_notFound()}>
                <GroupName name={m.people_notFound()} many={missing.length} />
                {missing.map((number) => (
                  <div key={number} {...stylex.props(styles.person, styles.still)}>
                    <span {...stylex.props(styles.seat)} />
                    <span {...stylex.props(styles.strong, styles.due)}>{number}</span>
                    <span {...stylex.props(styles.end)}>
                      <span {...stylex.props(styles.words, styles.unit)}>{words.missing}</span>
                    </span>
                  </div>
                ))}
              </section>
            )}
            {cannot.length > 0 && (
              <section aria-label={words.cannotGroup}>
                <GroupName name={words.cannotGroup} many={cannot.length} />
                {lines(cannot, { unit: true })}
              </section>
            )}
            {can.length > 0 && (
              <section aria-label={words.canGroup}>
                <GroupName name={words.canGroup} many={can.length} />
                {lines(can, { unit: true })}
              </section>
            )}
          </>,
        )}
      </>
    )
  }
  if (view === 'found') {
    const answer = props.found.data
    const named = choosing.unitsFound
    return (
      <>
        <Head
          name={m.people_foundBy({ words: choosing.words })}
          about={answer === undefined ? undefined : m.table_people({ count: answer.many })}
          onBack={choosing.clearWords}
        />
        {reading(
          answer === undefined ? null : answer.many + named.length === 0 ? (
            <p {...stylex.props(styles.none)}>{m.people_foundNobody()}</p>
          ) : (
            <>
              {named.length > 0 && (
                <section aria-label={m.people_foundUnits()}>
                  <GroupName name={m.records_unit()} many={named.length} />
                  {named.map((id) => (
                    <UnitLine
                      key={id}
                      id={id}
                      name={labels.get(id) ?? ''}
                      counted={counts.within.get(id)!}
                      into
                      sought={choosing.words}
                      onTake={() => choosing.turnUnit(id)}
                      onOpen={() => choosing.toUnit(id)}
                    />
                  ))}
                </section>
              )}
              {answer.many > 0 && (
                <section aria-label={m.people_people()}>
                  {named.length > 0 && <GroupName name={m.people_people()} many={answer.many} />}
                  {lines(answer.people, { unit: true, sought: choosing.words })}
                  {first(answer)}
                </section>
              )}
            </>
          ),
        )}
      </>
    )
  }
  const id = at ?? ''
  const { free, taken } = counts.own.get(id) ?? { free: 0, taken: 0 }
  const answer = props.inUnit.data
  return (
    <>
      <Head
        name={labels.get(id) ?? ''}
        about={words.can(free)}
        {...(free === 0
          ? {}
          : {
              act: {
                name: taken === free ? m.people_takeNoneHere() : m.people_takeAllHere(),
                go: () => choosing.turnOwn(id),
              },
            })}
        onBack={choosing.leaveUnit}
      />
      {reading(
        answer === undefined ? null : answer.many === 0 ? (
          <p {...stylex.props(styles.none)}>{m.people_foundNobody()}</p>
        ) : (
          <>
            {lines(answer.people, { unit: false })}
            {first(answer)}
          </>
        ),
      )}
    </>
  )
}

/** how far in each line stands, as the units of a place usually do */
const STEPS = [0, 0, 1, 2, 2, 2, 2, 1, 2, 2, 2, 1, 2, 2, 2, 2]

/** the picker before anybody there is to choose from is known */
export function PickerOutline({ title }: { title: string }) {
  return (
    <div data-slot="picker-outline" {...stylex.props(styles.root)}>
      <div {...stylex.props(styles.top)}>
        <div {...stylex.props(styles.told)}>
          <h3 {...stylex.props(styles.title)}>{title}</h3>
          <span {...stylex.props(styles.many)}>{m.choosing_nobody()}</span>
        </div>
        <span aria-hidden {...stylex.props(styles.seek)} />
      </div>
      <UnitsOutline />
    </div>
  )
}

/** the units of a place, one under the other, before they are known */
export function UnitsOutline() {
  return (
    <div {...stylex.props(styles.list, styles.waiting)}>
      {STEPS.map((depth, row) => (
        <Wave key={row} at={row} xstyle={[styles.row, styles.inset(depth)]}>
          <span {...stylex.props(styles.seat)}>
            <Bone w={16} h={16} />
          </span>
          <span {...stylex.props(styles.open, styles.still)}>
            <Bone w={[92, 118, 76, 134, 104][row % 5]!} />
            <Bone w={[34, 30, 18, 22, 18][row % 5]!} end />
          </span>
        </Wave>
      ))}
    </div>
  )
}

export function PeoplePicker<
  Unit extends UnitHere & { readonly name: string },
  Person extends Standing,
  At extends Here,
>(props: PickerProps<Unit, Person, At>) {
  const { choosing, words } = props
  const { view, many } = choosing
  const atUnits = view === 'unit' && choosing.at === null
  return (
    <div {...stylex.props(styles.root)}>
      <div {...stylex.props(styles.top)}>
        <div {...stylex.props(styles.told)}>
          <h3 {...stylex.props(styles.title)}>{words.title}</h3>
          <span role="status" data-testid="taken-many" {...stylex.props(styles.many)}>
            {many === 0 ? m.choosing_nobody() : m.people_picked({ count: many })}
          </span>
          {many > 0 && view !== 'taken' && (
            <Button
              variant="ghost"
              onClick={() => choosing.setShowsTaken(true)}
              className={stylex.props(styles.see).className}
            >
              {m.choosing_see()}
            </Button>
          )}
        </div>
        <SearchField
          aria-label={words.seek}
          placeholder={words.seek}
          lead={<SearchIcon aria-hidden {...stylex.props(styles.glyph)} />}
          input={{
            ...choosing.find,
            onPaste: (event) => {
              if (choosing.paste(event.clipboardData.getData('text/plain'))) event.preventDefault()
            },
            onKeyDown: (event) => {
              if (event.key === 'Enter' && choosing.paste(event.currentTarget.value))
                event.preventDefault()
            },
          }}
        />
      </div>
      {/* the units stay as somebody left them while the people of one are looked at */}
      <div hidden={!atUnits} {...stylex.props(styles.list)}>
        <Tree {...props} />
      </div>
      {!atUnits && (
        <div {...stylex.props(styles.list)}>
          <Pane {...props} />
        </div>
      )}
    </div>
  )
}
