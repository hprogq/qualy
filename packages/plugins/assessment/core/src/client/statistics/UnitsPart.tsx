import { useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useQuery } from '@qualy/web-runtime/query'
import { MAX_PAGE_SIZE } from '@qualy/api-kit'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Pager } from '@qualy/ui/pager'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { OutlineTable } from '@qualy/ui/outline'
import { assessmentApi } from '../api.ts'
import { ChoiceMenu } from './ChoiceMenu.tsx'
import type { UnitDto, UnitsDto } from './dto.ts'
import { percent, score, useWhole } from './format.ts'
import { tones } from './marks.stylex.ts'
import { part, table } from './part-styles.ts'
import { marksAlong, POINT_STEPS } from './pieces.ts'
import { FIRST_UNITS, type StatisticsPlace, unitsRead } from './reads.ts'
import { holdsStanding } from '../batch/capabilities.ts'
import { useBatchHere } from '../batch/here.ts'
import { WayKey, WayLink, Ways } from '../people/Ways.tsx'
import { StripBits } from './StripBits.tsx'
import type { Scope } from './use-scope.ts'
import { sheet } from './widths.stylex.ts'
import * as m from '#messages'

// The units of one kind beside one another, all along the axis the totals are
// told along, with the line of the quota through every one of them. A press on
// one says what can be looked at of it: the page for its people alone, or who
// they are and what they filed.

const styles = stylex.create({
  levels: { marginInlineStart: 0 },
  facts: { marginInlineStart: 6 },
  factsPhone: { width: '100%', marginInlineStart: 0 },
  sorts: { marginInlineStart: 'auto' },
  sortsPhone: { width: '100%' },
  table: { marginBlockStart: 12 },
  name: {
    height: 40,
    paddingBlock: 0,
    paddingInlineEnd: 8,
    fontSize: 14,
    verticalAlign: 'middle',
    color: tokens.foreground,
  },
  key: {
    maxWidth: '100%',
    padding: 0,
    fontWeight: 500,
    textAlign: 'start',
    borderRadius: 4,
    outline: 'none',
    textDecorationLine: 'underline',
    textDecorationColor: {
      default: `color-mix(in oklab, ${tokens.foreground} 22%, transparent)`,
      ':hover': tokens.foreground,
    },
    textUnderlineOffset: 4,
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  scale: { position: 'relative', height: 30 },
  mark: {
    position: 'absolute',
    bottom: 6,
    transform: 'translateX(-50%)',
    fontSize: 12.5,
    fontVariantNumeric: 'tabular-nums',
  },
  at: (left: string) => ({ insetInlineStart: left }),
  strip: { position: 'relative', height: 40, paddingBlock: 9 },
  // through the whole of the line, so that all of them together are one
  cut: {
    position: 'absolute',
    insetBlock: 0,
    width: 1.5,
    marginInlineStart: -0.75,
    backgroundColor: tokens.foreground,
  },
  reached: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 10,
    paddingInlineStart: 18,
  },
  tenths: {
    display: { default: 'flex', [sheet.tight]: 'none' },
    minWidth: 0,
    width: 64,
    flexShrink: 1,
    height: 9,
    gap: 2,
  },
  tenth: { flexGrow: 1, flexBasis: 0, borderRadius: 1.5, backgroundColor: tones.bare },
  tenthOn: { backgroundColor: tones.grey6 },
  many: { minWidth: 46 },
  share: { minWidth: 36, fontWeight: 500 },
  more: { marginBlockStart: 6, marginInlineStart: -10 },
  pager: { display: 'flex', marginBlockStart: 12 },
  // ---- in the hand ----
  cards: { margin: 0, marginBlockStart: 12, padding: 0, listStyle: 'none' },
  card: {
    paddingBlock: 12,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  cardHead: { display: 'flex', minHeight: 32, alignItems: 'center', gap: 10 },
  people: { marginInlineStart: 'auto', flexShrink: 0 },
  pairs: {
    display: 'grid',
    gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
    columnGap: 12,
    margin: 0,
    fontSize: 13,
  },
})

/** so many kinds stand side by side; more of them are behind a key */
const BESIDE = 4
const BESIDE_PHONE = 3
const TENTHS = 10

export function UnitsPart({
  batchId,
  place,
  cut,
  scope,
  compact,
}: {
  batchId: string
  place: StatisticsPlace
  /** the total that takes the last place, as the page has it; null where nobody is there */
  cut: number | null
  scope: Scope
  compact: boolean
}) {
  const query = useApiQuery(assessmentApi).assessment
  const failures = useLoadFailure()
  const whole = useWhole()
  const [shown, setShown] = useState(FIRST_UNITS)
  const units = useQuery({
    ...query.listUnitStatistics.queryOptions(unitsRead(batchId, place, shown)),
    placeholderData: (before) => before,
  })
  const told = units.data
  // people of one unit alone have nothing to be compared by
  if (told !== undefined && told.levels.length === 0) return null
  const level = told?.levels.find(({ typeId }) => typeId === told.level)
  const levels = told?.levels ?? []
  const change = (to: Partial<typeof shown>) => setShown({ ...shown, page: 1, ...to })
  return (
    <section aria-label={m.statistics_units()} {...stylex.props(part.part, compact && part.phone)}>
      <div {...stylex.props(part.row)}>
        <h2 {...stylex.props(part.heading)}>{m.statistics_units()}</h2>
        {level !== undefined &&
          levels.length > 1 &&
          (levels.length > (compact ? BESIDE_PHONE : BESIDE) ? (
            <ChoiceMenu
              title={m.statistics_level()}
              label={m.statistics_levelNow({ name: level.name })}
              value={level.typeId}
              choices={levels.map(({ typeId, name, units: many }) => ({
                value: typeId,
                name,
                about: m.statistics_unitsMany({ count: many }),
              }))}
              onChoose={(typeId) => change({ level: typeId })}
              compact={compact}
            />
          ) : (
            <ToggleGroup
              aria-label={m.statistics_level()}
              size={compact ? 'touch' : 'sm'}
              value={level.typeId}
              onValueChange={(typeId) => change({ level: typeId })}
              xstyle={styles.levels}
            >
              {levels.map(({ typeId, name }) => (
                <ToggleGroupItem key={typeId} value={typeId}>
                  {name}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          ))}
        {told !== undefined && told.between !== null && told.expected !== null && (
          <dl {...stylex.props(part.facts, styles.facts, compact && styles.factsPhone)}>
            <div {...stylex.props(part.fact)}>
              <dt {...stylex.props(part.term)}>{m.statistics_between()}</dt>
              <dd {...stylex.props(part.value)}>{percent(told.between)}</dd>
            </div>
            <div {...stylex.props(part.fact)}>
              <dt {...stylex.props(part.term)}>{m.statistics_expected()}</dt>
              <dd {...stylex.props(part.value)}>{percent(told.expected)}</dd>
            </div>
          </dl>
        )}
        <ToggleGroup
          aria-label={m.statistics_order()}
          size={compact ? 'touch' : 'sm'}
          fill={compact}
          value={shown.order}
          onValueChange={(order) => change({ order: order as typeof shown.order })}
          xstyle={compact ? styles.sortsPhone : styles.sorts}
        >
          <ToggleGroupItem value="median">{m.statistics_orderMedian()}</ToggleGroupItem>
          <ToggleGroupItem value="share">{m.statistics_orderShare()}</ToggleGroupItem>
          <ToggleGroupItem value="name">{m.statistics_orderOrganization()}</ToggleGroupItem>
        </ToggleGroup>
      </div>
      <AsyncSection
        pending={units.isPending && !units.isError}
        error={units.isError && told === undefined ? failures.of(units.error) : null}
        retrying={units.isFetching}
        headingLevel={3}
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void units.refetch()}
        skeleton={
          <OutlineTable
            flush
            rows={6}
            columns={[
              { width: 200 },
              { width: 260 },
              { width: 100, figure: true },
              { width: 100, figure: true },
            ]}
          />
        }
      >
        {told !== undefined && level !== undefined && (
          <>
            {compact ? (
              <Cards told={told} cut={cut} scope={scope} />
            ) : (
              <Table told={told} name={level.name} cut={cut} scope={scope} whole={whole} />
            )}
            {told.total > told.items.length && shown.rows < MAX_PAGE_SIZE && (
              <Button
                variant="ghost"
                onClick={() => setShown({ ...shown, page: 1, rows: MAX_PAGE_SIZE })}
                className={stylex.props(styles.more).className}
              >
                {m.statistics_unitsRest({ count: told.total - told.items.length })}
              </Button>
            )}
            {shown.rows >= MAX_PAGE_SIZE && told.total > told.pageSize && (
              <div {...stylex.props(styles.pager)}>
                <Pager
                  page={told.page}
                  pageSize={told.pageSize}
                  total={told.total}
                  label={m.statistics_units()}
                  summary={m.statistics_unitsMany({ count: told.total })}
                  onPage={(page) => setShown({ ...shown, page })}
                />
              </div>
            )}
            <p {...stylex.props(part.foot)}>{m.statistics_unitsFoot()}</p>
          </>
        )}
      </AsyncSection>
    </section>
  )
}

/** where along the axis of the units a total is, and which of its cells that is */
const along = ({ from, to }: UnitsDto, total: number) =>
  Math.max(0, Math.min(1, (total - from) / Math.max(1, to - from)))
const cellAt = (told: UnitsDto, { strip }: UnitDto, cut: number | null) =>
  cut === null
    ? null
    : Math.min(strip.cells.length - 1, Math.floor(along(told, cut) * strip.cells.length + 1e-9))

/** a unit's name, and that only some of its people are among those chosen */
const useNamed = (scope: Scope) => (unit: UnitDto) => {
  const name = scope.labels.get(unit.unitId) ?? ''
  const all = scope.units.find(({ id }) => id === unit.unitId)?.within ?? unit.people
  return unit.people < all ? m.statistics_unitPart({ name }) : name
}

/** a unit by name, and what can be looked at of it a press away */
function UnitKey({ unit, name, scope }: { unit: UnitDto; name: string; scope: Scope }) {
  const batch = useBatchHere()
  const [open, setOpen] = useState(false)
  const key = useRef<HTMLButtonElement | null>(null)
  const shut = () => setOpen(false)
  const search = { unit: unit.unitId }
  const params = { batchId: batch?.id ?? '' }
  return (
    <Ways
      open={open}
      onOpenChange={setOpen}
      trigger={
        <button
          ref={key}
          type="button"
          data-testid="unit-key"
          {...stylex.props(styles.key, table.clip)}
        >
          {name}
        </button>
      }
      name={name}
      facts={[
        { name: m.statistics_headcount(), says: m.statistics_peopleMany({ count: unit.people }) },
        { name: m.statistics_median(), says: score(unit.median) },
      ]}
    >
      <WayKey
        onPick={() => {
          // the page scrolls in its body at a desk, and its whole sheet in the hand
          const ports = ['folio-body', 'folio-scroll'].map((slot) =>
            key.current?.closest(`[data-slot="${slot}"]`),
          )
          shut()
          scope.only(unit.unitId)
          // everything above is about them now, and that is where it is read from
          for (const port of ports) port?.scrollTo({ top: 0 })
        }}
      >
        {m.statistics_onlyUnit()}
      </WayKey>
      {batch !== null && holdsStanding(batch.capabilities, 'results') && (
        <WayLink page="assessment/batch-results" params={params} search={search} onGone={shut}>
          {m.participantResults_tab()}
        </WayLink>
      )}
      {batch !== null && holdsStanding(batch.capabilities, 'claims') && (
        <WayLink page="assessment/batch-claims" params={params} search={search} onGone={shut}>
          {m.records_tab()}
        </WayLink>
      )}
    </Ways>
  )
}

function Table({
  told,
  name,
  cut,
  scope,
  whole,
}: {
  told: UnitsDto
  name: string
  cut: number | null
  scope: Scope
  whole: (value: number) => string
}) {
  const named = useNamed(scope)
  return (
    <table aria-label={m.statistics_units()} {...stylex.props(table.table, styles.table)}>
      <thead>
        <tr>
          <th scope="col" {...stylex.props(table.head, table.wide('16%'))}>
            {name}
          </th>
          <th scope="col" {...stylex.props(table.head, table.headEnd, table.wide('5.5%'))}>
            {m.statistics_headcount()}
          </th>
          <th
            scope="col"
            aria-label={m.statistics_lies()}
            {...stylex.props(table.head, scaleHead.cell)}
          >
            <div aria-hidden {...stylex.props(styles.scale)}>
              {marksAlong(told.from, told.to, 10, POINT_STEPS).map((mark) => (
                <span
                  key={mark}
                  {...stylex.props(
                    styles.mark,
                    styles.at(`${(along(told, mark) * 100).toFixed(2)}%`),
                  )}
                >
                  {mark / 100}
                </span>
              ))}
            </div>
          </th>
          <th scope="col" {...stylex.props(table.head, table.headEnd, table.wide('8%'))}>
            {m.statistics_median()}
          </th>
          <th
            scope="col"
            {...stylex.props(table.head, table.headEnd, table.less, table.wide('8%'))}
          >
            {m.statistics_mean()}
          </th>
          <th
            scope="col"
            {...stylex.props(table.head, table.headEnd, table.less, table.wide('7%'))}
          >
            {m.statistics_deviation()}
          </th>
          <th scope="col" {...stylex.props(table.head, table.headEnd, table.wide('18%'))}>
            {m.statistics_firstMany({ count: told.places })}
          </th>
        </tr>
      </thead>
      <tbody>
        {told.items.map((unit) => {
          const share = unit.inside === null ? 0 : unit.inside / Math.max(1, unit.people)
          return (
            <tr key={unit.unitId}>
              <th
                scope="row"
                title={named(unit)}
                {...stylex.props(table.head, table.cell, table.clip, styles.name)}
              >
                <UnitKey unit={unit} name={named(unit)} scope={scope} />
              </th>
              <td {...stylex.props(table.cell, table.end, table.soft)}>{whole(unit.people)}</td>
              <td {...stylex.props(table.cell, scaleHead.cell)}>
                <div {...stylex.props(styles.strip)}>
                  <StripBits strip={unit.strip} over={cellAt(told, unit, cut)} />
                  {cut !== null && (
                    <span
                      aria-hidden
                      {...stylex.props(
                        styles.cut,
                        styles.at(`${(along(told, cut) * 100).toFixed(2)}%`),
                      )}
                    />
                  )}
                </div>
              </td>
              <td {...stylex.props(table.cell, table.end, table.strong)}>{score(unit.median)}</td>
              <td {...stylex.props(table.cell, table.end, table.less)}>{score(unit.mean)}</td>
              <td {...stylex.props(table.cell, table.end, table.less)}>
                {unit.deviation === null ? '' : score(unit.deviation)}
              </td>
              <td {...stylex.props(table.cell)}>
                <div {...stylex.props(styles.reached)}>
                  <Tenths share={share} />
                  <span {...stylex.props(table.end, styles.many)}>
                    {m.statistics_peopleMany({ count: unit.inside ?? 0 })}
                  </span>
                  <span {...stylex.props(table.end, styles.share)}>{percent(share, 0)}</span>
                </div>
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

/** the axis of the units begins and ends where their strips do */
const scaleHead = stylex.create({ cell: { paddingBlock: 0, paddingInlineStart: 28 } })

function Tenths({ share }: { share: number }) {
  return (
    <span aria-hidden {...stylex.props(styles.tenths)}>
      {Array.from({ length: TENTHS }, (_, index) => (
        <span
          key={index}
          {...stylex.props(styles.tenth, index < Math.round(share * TENTHS) && styles.tenthOn)}
        />
      ))}
    </span>
  )
}

function Cards({ told, cut, scope }: { told: UnitsDto; cut: number | null; scope: Scope }) {
  const named = useNamed(scope)
  return (
    <ul {...stylex.props(styles.cards)}>
      {told.items.map((unit) => (
        <li key={unit.unitId} {...stylex.props(styles.card)}>
          <div {...stylex.props(styles.cardHead)}>
            <UnitKey unit={unit} name={named(unit)} scope={scope} />
            <span {...stylex.props(part.quiet, styles.people)}>
              {m.statistics_peopleMany({ count: unit.people })}
            </span>
          </div>
          <div {...stylex.props(styles.strip)}>
            <StripBits strip={unit.strip} over={cellAt(told, unit, cut)} />
            {cut !== null && (
              <span
                aria-hidden
                {...stylex.props(styles.cut, styles.at(`${(along(told, cut) * 100).toFixed(2)}%`))}
              />
            )}
          </div>
          <dl {...stylex.props(styles.pairs)}>
            {(
              [
                [m.statistics_median(), score(unit.median)],
                [m.statistics_mean(), score(unit.mean)],
                [
                  m.statistics_firstMany({ count: told.places }),
                  m.statistics_peopleMany({ count: unit.inside ?? 0 }),
                ],
              ] as const
            ).map(([name, says]) => (
              <div key={name}>
                <dt {...stylex.props(part.term)}>{name}</dt>
                <dd {...stylex.props(part.value)}>{says}</dd>
              </div>
            ))}
          </dl>
        </li>
      ))}
    </ul>
  )
}
