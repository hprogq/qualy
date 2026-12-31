import {
  type MouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon, CircleCheckIcon, GripVerticalIcon, LinkIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Nothing } from '@qualy/ui/nothing'
import { OutlineRows } from '@qualy/ui/outline'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { useLingering } from '@qualy/ui/use-lingering'
import { useOrder } from '@qualy/ui/use-order'
import type { FieldType } from '../../editor/draft/shape.ts'
import { problemWords } from '../../editor/words.ts'
import type { Setup } from '../setup.ts'
import { setupPage } from '../shape.stylex.ts'
import { PressPop } from '../PressPop.tsx'
import { type At, useOpened } from '../use-at.ts'
import { AddField } from './AddField.tsx'
import { FiledForm } from './forms/FiledForm.tsx'
import { JudgedForm } from './forms/JudgedForm.tsx'
import { KindBadge, ListPane, RowNames, Tick } from './ListPane.tsx'
import { paneStyles } from './pane-styles.ts'
import { type FiledRow, type JudgedRow, listsOf, type ParameterRow } from './lists.ts'
import { MatchOptions } from './MatchOptions.tsx'
import { ShownChoice } from './Shown.tsx'
import { shownNames, mayShow } from './shown-fields.ts'
import { type KeptRow, useKept } from './use-kept.ts'
import { useStarted } from './use-started.ts'
import { useWires } from './use-wires.tsx'
import { ValueBox } from './ValueBox.tsx'
import { type FieldWords, fieldWords, fieldTabs, saysOf, type Tab } from './words.ts'
import * as m from '#messages'

// Who gives which value. Three lists beside each other, equally wide: what
// whoever sets the question up settles once, what is determined for each
// claim, and what is asked of whoever files one. A tick hands a value on to
// the next list, and every row says in words what its tick means.

/** from so many parameters on their rows are lower, and may be narrowed by who gives them */
const MANY = 14

const REDUCE = '@media (prefers-reduced-motion: reduce)'
const opens = stylex.keyframes({ from: { height: 0, opacity: 0 }, to: { height: 'var(--row)' } })
const shuts = stylex.keyframes({ from: { height: 'var(--row)' }, to: { height: 0, opacity: 0 } })
const freshens = stylex.keyframes({
  '0%': { backgroundColor: `color-mix(in oklab, ${marks.settled} 14%, ${tokens.surface})` },
  '35%': { backgroundColor: `color-mix(in oklab, ${marks.settled} 14%, ${tokens.surface})` },
})

const styles = stylex.create({
  page: {
    containerType: 'inline-size',
    containerName: setupPage.name,
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
  },
  which: {
    display: { default: 'none', [setupPage.single]: 'flex' },
    flexShrink: 0,
    paddingBlock: '14px 12px',
    paddingInline: 28,
  },
  whichSeat: { width: '100%', maxWidth: 460 },
  many: {
    marginInlineStart: 6,
    fontWeight: 500,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  board: {
    position: 'relative',
    display: { default: 'grid', [setupPage.single]: 'flex' },
    boxSizing: 'border-box',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
    gridTemplateRows: 'minmax(0, 1fr)',
    paddingBlock: { default: '24px 26px', [setupPage.single]: 0 },
    paddingInline: { default: 28, [setupPage.tight]: 20, [setupPage.single]: 0 },
  },
  three: {
    gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
    columnGap: { default: 60, [setupPage.snug]: 44, [setupPage.tight]: 32 },
  },
  two: {
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    columnGap: { default: 84, [setupPage.tight]: 56 },
  },
  one: { gridTemplateColumns: 'minmax(0, 680px)', justifyContent: 'center' },
  // ---- rows ----
  slot: { '--row': '56px', position: 'relative' },
  slotDense: { '--row': '35px' },
  comes: {
    overflow: 'clip',
    animationName: { default: opens, [REDUCE]: 'none' },
    animationDuration: '300ms',
    animationTimingFunction: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  },
  fresh: {
    animationName: { default: freshens, [REDUCE]: 'none' },
    animationDuration: '1800ms',
    animationTimingFunction: 'ease-out',
  },
  goes: {
    overflow: 'hidden',
    pointerEvents: 'none',
    animationName: shuts,
    // as long as a row that has left stays in its place (`LEAVE_MS`)
    animationDuration: { default: '240ms', [REDUCE]: '1ms' },
    animationTimingFunction: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
    animationFillMode: 'both',
  },
  carried: { zIndex: 5 },
  carriedRow: {
    borderRadius: 12,
    boxShadow: `0 0 0 1px ${tokens.border}, 0 18px 36px -12px rgb(0 0 0 / 0.3)`,
    cursor: 'grabbing',
  },
  // where a line from the list before arrives
  arrives: {
    position: 'absolute',
    insetInlineStart: 0,
    insetBlockStart: '50%',
    width: 0,
    height: 0,
  },
  filed: { paddingInlineStart: { default: 26, [setupPage.tight]: 24, [setupPage.single]: 40 } },
  grip: {
    position: 'absolute',
    insetBlock: 0,
    insetInlineStart: { default: 5, [setupPage.single]: 15 },
    display: 'grid',
    width: 18,
    placeItems: 'center',
    color: {
      default: `color-mix(in oklab, ${tokens.foreground} 22%, transparent)`,
      ':hover': tokens.foreground,
    },
    cursor: 'grab',
    touchAction: 'none',
  },
  gripSign: { width: 14, height: 14 },
  link: { display: 'inline-flex', flexShrink: 0, color: tokens.mutedForeground },
  linkSign: { width: 13, height: 13 },
  must: {
    height: 26,
    flexShrink: 0,
    paddingInline: 10,
    borderWidth: 0,
    borderRadius: 8,
    fontFamily: 'inherit',
    fontSize: 12.5,
    color: { default: tokens.mutedForeground, ':hover:not(:disabled)': tokens.foreground },
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: {
      default: 'none',
      ':hover:not(:disabled)': `inset 0 0 0 1px ${tokens.border}`,
      ':focus-visible': `0 0 0 2px ${tokens.focusRing}`,
    },
    cursor: { default: 'pointer', ':disabled': 'default' },
  },
  mustOn: {
    fontWeight: 500,
    color: { default: tokens.foreground, ':hover:not(:disabled)': tokens.foreground },
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 5%, transparent)`,
  },
  valueHead: {
    width: { default: 96, [setupPage.snug]: 78, [setupPage.tight]: 66, [setupPage.single]: 112 },
    boxSizing: 'border-box',
    flexShrink: 0,
    paddingInlineEnd: { default: 12, [setupPage.tight]: 9 },
    textAlign: 'end',
  },
  valueHeadDense: {
    width: { default: 76, [setupPage.snug]: 66, [setupPage.tight]: 62, [setupPage.single]: 112 },
    paddingInlineEnd: { default: 12, [setupPage.snug]: 8, [setupPage.tight]: 8 },
  },
  owes: { fontSize: 13, lineHeight: '24px', fontWeight: 500, color: tokens.warningForeground },
  wrong: { color: tokens.danger },
  waits: { paddingBlock: 8, paddingInline: 20 },
  // ---- under the last list ----
  shows: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    height: 44,
    alignItems: 'center',
    gap: 12,
    paddingInline: '20px 16px',
    borderWidth: 0,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    borderEndStartRadius: 18,
    borderEndEndRadius: 18,
    fontFamily: 'inherit',
    fontSize: 13.5,
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceInset },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  showsName: { flexShrink: 0, color: tokens.mutedForeground },
  showsWhat: {
    minWidth: 0,
    flexGrow: 1,
    overflow: 'hidden',
    fontWeight: 500,
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  showsGlyph: { width: 14, height: 14, flexShrink: 0, color: tokens.mutedForeground },
  shownPanel: { display: 'block', padding: 0 },
})

type Edited =
  | { readonly kind: 'judged'; readonly key: string }
  | { readonly kind: 'filed'; readonly key: string }
const sameAs = (a: Edited, b: Edited) => a.kind === b.kind && a.key === b.key

const some = (count: number, all: number): boolean | 'some' =>
  count === 0 ? false : count === all ? true : 'some'

export function FieldsPage({ setup }: { setup: Setup }) {
  const { question, work, saving, readOnly, to } = setup
  const { draft, contract, contractState, problems, locale } = question
  const { materialRange } = work.batch
  const lists = useMemo(
    () => listsOf({ draft, contract, problems, locale }),
    [draft, contract, problems, locale],
  )
  const { given, parameters, judged, filed } = lists
  const { mode } = draft
  const [direct, automatic] = [mode === 'direct', mode === 'automatic']
  const chosen = draft.scoring.method !== 'calculated' || draft.scoring.configured
  const words = fieldWords(question, lists, chosen)
  const waits = given && chosen && contract === null && contractState.kind === 'pending'

  const board = useRef<HTMLDivElement>(null)
  const [hot, setHot] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('parameters')
  const { opened, shut, turn, openAt } = useOpened<Edited>()

  // ---- the lines between them ----------------------------------------------
  const wires = useKept(
    [
      ...judged.map(({ key, parameter }) => ({
        key: `judged:${key}`,
        from: `out:${parameter}`,
        to: `in:${key}`,
        of: parameter,
      })),
      ...parameters.flatMap(({ key, handle, fieldId }) =>
        handle === null || fieldId === null
          ? []
          : [
              {
                key: `filed:${key}`,
                from: direct ? `out:${key}` : `ask:${handle}`,
                to: `field:${fieldId}`,
                of: key,
              },
            ],
      ),
    ],
    ({ key }) => key,
  )
  const { drawing, follow } = useWires(
    board,
    wires.map(({ row, leaving, fresh }) => ({ ...row, leaving, fresh })),
    hot,
  )
  const order = useOrder((key, at) => {
    const moved = draft.fields.find(({ id }) => id === key)
    if (moved === undefined) return
    question.patch({
      fields: draft.fields.filter((field) => field !== moved).toSpliced(at, 0, moved),
    })
  }, follow)
  /** a row is looked at: whatever it is linked with stands out */
  const over = (parameter: string | null) => ({
    onPointerEnter: () => order.held === null && setHot(parameter),
    onPointerLeave: () => setHot(null),
  })

  // ---- what has just come into a list is brought into sight -----------------
  const rowOf = useCallback(
    (key: string) =>
      board.current?.querySelector<HTMLElement>(`[data-field-row="${CSS.escape(key)}"]`),
    [],
  )
  const there = useRef<ReadonlySet<string> | null>(null)
  const now = [
    ...judged.map(({ key }) => `judged:${key}`),
    ...filed.map(({ key }) => `filed:${key}`),
  ]
  const said = now.join('\n')
  useLayoutEffect(() => {
    const before = there.current
    there.current = new Set(now)
    if (before === null) return
    const added = now.filter((key) => !before.has(key))
    for (const key of added.slice(-1))
      rowOf(key)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    if (added.length > 0) follow(1100)
    // the rows are told apart by what they are called, not by which array holds them
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [said, rowOf, follow])
  /** leads to a row of another list, which says that it is the one */
  const show = (list: Tab, key: string) => {
    shut()
    setTab(list)
    requestAnimationFrame(() => {
      const row = rowOf(`${list}:${key}`)
      row?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      const fresh = `color-mix(in oklab, ${marks.settled} 14%, var(--q-surface))`
      row?.firstElementChild?.animate(
        [{ backgroundColor: fresh }, { backgroundColor: fresh, offset: 0.5 }, {}],
        { duration: 1500 },
      )
      follow(900)
    })
  }

  const { start, tidy } = useStarted(question)
  const isOpen = opened !== null
  useEffect(() => {
    if (!isOpen) return
    return tidy
  }, [isOpen, tidy])
  useEffect(() => tidy, [tidy])
  const add = (type: FieldType, from: HTMLElement) => {
    const box = from.getBoundingClientRect()
    const at: At = { from, x: box.left + 56, y: box.top - 8 }
    openAt(at, { kind: 'filed', key: start(type) })
  }

  const tabs = fieldTabs(mode, lists, words)
  const shown = useLingering(opened)
  if (tabs.length === 0) {
    return (
      <Nothing
        fills
        headingLevel={2}
        icon={CircleCheckIcon}
        title={m.setup_noFields()}
        says={m.setup_noFieldsSay()}
      />
    )
  }
  const one = tabs.some((each) => each.tab === tab) ? tab : tabs[0]!.tab
  const editedName =
    shown === null
      ? ''
      : shown.of.kind === 'judged'
        ? (judged.find(({ key }) => key === shown.of.key)?.name ?? '')
        : (filed.find(({ field }) => field.key === shown.of.key)?.name ?? '')

  return (
    <div {...stylex.props(styles.page)}>
      {tabs.length > 1 && (
        <div {...stylex.props(styles.which)}>
          <ToggleGroup
            aria-label={m.setup_fields()}
            shape="field"
            value={one}
            onValueChange={(next) => next !== '' && setTab(next as Tab)}
            fill
            xstyle={styles.whichSeat}
          >
            {tabs.map(({ tab: value, name, count }) => (
              <ToggleGroupItem key={value} value={value}>
                {name}
                <span {...stylex.props(styles.many)}>{count}</span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      )}
      <div
        ref={board}
        data-testid="fields-board"
        data-lists={tabs.length}
        {...stylex.props(
          styles.board,
          tabs.length === 3 ? styles.three : tabs.length === 2 ? styles.two : styles.one,
        )}
      >
        {drawing}
        {given && (
          <Parameters
            {...{ setup, words, direct, automatic, waits, chosen, hot, over }}
            shown={one === 'parameters'}
            rows={parameters}
            onShow={(row) =>
              direct
                ? row.fieldId !== null && show('filed', row.fieldId)
                : show('judged', row.handle!)
            }
            onChoose={() => to('scoring')}
          />
        )}
        {given && mode === 'review' && (
          <Judged
            {...{ question, words, hot, over }}
            attempted={saving.attempted}
            shown={one === 'judged'}
            rows={judged}
            opened={opened?.of.kind === 'judged' ? opened.of.key : null}
            onOpen={(event, key) =>
              turn(event, { kind: 'judged', key }, (was) => sameAs(was, { kind: 'judged', key }))
            }
          />
        )}
        {!automatic && (
          <ListPane
            part="filed"
            shown={one === 'filed'}
            name={m.items_fieldTag()}
            count={filed.length}
            says={words.filedSay}
            {...(filed.length === 0
              ? {}
              : {
                  columns: (
                    <>
                      <span {...stylex.props(paneStyles.first)}>{m.items_columnField()}</span>
                      <span>{m.setup_demand()}</span>
                    </>
                  ),
                })}
            foot={
              <>
                {!readOnly && <AddField last={!mayShow(question)} onAdd={add} />}
                {mayShow(question) && <Shows question={question} />}
              </>
            }
          >
            <Filed
              rows={filed}
              dense={parameters.length > MANY}
              direct={direct}
              linked={words.linked}
              attempted={saving.attempted}
              readOnly={readOnly}
              opened={opened?.of.kind === 'filed' ? opened.of.key : null}
              {...{ hot, over, order }}
              onOpen={(event, key) =>
                turn(event, { kind: 'filed', key }, (was) => sameAs(was, { kind: 'filed', key }))
              }
              onRequired={(row) =>
                question.patchField(row.field.key, { ...row.field, required: !row.required })
              }
            />
          </ListPane>
        )}
      </div>
      {shown !== null && (
        <PressPop
          key={`${shown.of.kind} ${shown.of.key}`}
          open={opened !== null}
          at={shown.at}
          label={editedName || m.items_fieldUnnamed()}
          onShut={shut}
        >
          {shown.of.kind === 'judged' ? (
            <JudgedForm
              question={question}
              handle={shown.of.key}
              materialRange={materialRange}
              onShow={(fieldId) => show('filed', fieldId)}
            />
          ) : (
            <FiledForm
              question={question}
              fieldKey={shown.of.key}
              materialRange={materialRange}
              onShow={(handle) => show('judged', handle)}
              onGone={shut}
            />
          )}
        </PressPop>
      )}
      <MatchOptions question={question} />
    </div>
  )
}

interface Looked {
  readonly hot: string | null
  readonly over: (parameter: string | null) => {
    readonly onPointerEnter: () => void
    readonly onPointerLeave: () => void
  }
}

function Parameters({
  setup: { question, saving },
  words,
  direct,
  automatic,
  waits,
  chosen,
  shown,
  rows,
  hot,
  over,
  onShow,
  onChoose,
}: Looked & {
  setup: Setup
  words: FieldWords
  direct: boolean
  automatic: boolean
  /** what they are is on its way */
  waits: boolean
  /** there is a rule whose parameters they are */
  chosen: boolean
  shown: boolean
  rows: readonly ParameterRow[]
  onShow: (row: ParameterRow) => void
  onChoose: () => void
}) {
  const [only, setOnly] = useState<'all' | 'fixed' | 'given'>('all')
  const { problems, onSource, onSources, calculators, chosenCalculator } = question
  const many = rows.length > MANY
  const given = rows.filter(({ handle }) => handle !== null)
  const listed =
    many && !automatic && only !== 'all'
      ? rows.filter(({ handle }) => (handle !== null) === (only === 'given'))
      : rows
  const free = rows.filter(({ handle }) => handle === null)
  const owed = free.filter(
    ({ problem }) => problem !== undefined && problem.tone !== 'error',
  ).length
  const wrong = free.filter(({ problem }) => problem?.tone === 'error').length
  // what is said of all of them and of no one row
  const loose = problems.find(
    ({ block, entity }) =>
      (block === 'parameters' || block === 'recognitions') && entity === undefined,
  )
  const method = calculators.find(({ ref }) => ref === chosenCalculator.ref)?.label ?? ''
  const end: ReactNode = !chosen ? (
    <Button variant="outline" size="sm" onClick={onChoose}>
      {m.setup_chooseMethod({ method })}
    </Button>
  ) : many && !automatic ? (
    <ToggleGroup
      aria-label={m.setup_filter()}
      shape="field"
      size="sm"
      value={only}
      onValueChange={(next) => next !== '' && setOnly(next as 'all' | 'fixed' | 'given')}
    >
      <ToggleGroupItem value="all">{m.setup_filterAll()}</ToggleGroupItem>
      <ToggleGroupItem value="fixed">
        {m.setup_constant()}
        <span {...stylex.props(styles.many)}>{free.length}</span>
      </ToggleGroupItem>
      <ToggleGroupItem value="given">
        {words.given}
        <span {...stylex.props(styles.many)}>{given.length}</span>
      </ToggleGroupItem>
    </ToggleGroup>
  ) : owed + wrong > 0 ? (
    <span {...stylex.props(styles.owes, owed === 0 && styles.wrong)}>
      {owed > 0 ? m.setup_valuesOwed({ count: owed }) : m.setup_valuesWrong({ count: wrong })}
    </span>
  ) : null
  const all = some(given.length, rows.length)
  return (
    <ListPane
      part="parameters"
      shown={shown}
      name={words.parameters}
      count={chosen && !waits ? rows.length : undefined}
      says={
        loose === undefined ? (
          words.parametersSay
        ) : (
          <span role="alert" {...stylex.props(styles.wrong)}>
            {problemWords(loose)}
          </span>
        )
      }
      end={end}
      {...(!chosen || waits
        ? {}
        : {
            columns: (
              <>
                <span {...stylex.props(paneStyles.first)}>{words.parameter}</span>
                <span {...stylex.props(styles.valueHead, many && styles.valueHeadDense)}>
                  {m.setup_constant()}
                </span>
                {!automatic && (
                  <Tick
                    wide
                    on={all}
                    label={words.givenAll}
                    onPick={(on) =>
                      onSources(
                        rows.filter(({ handle }) => (handle === null) === on).map(({ key }) => key),
                        on ? 'recognition' : 'constant',
                      )
                    }
                  >
                    {words.given}
                  </Tick>
                )}
              </>
            ),
          })}
    >
      {waits ? (
        <div {...stylex.props(styles.waits)}>
          <OutlineRows single rows={6} />
        </div>
      ) : (
        listed.map((row, at) => {
          const on = row.handle !== null
          const { says, whole, tone } = saysOf(row)
          return (
            <div
              key={row.key}
              data-testid="parameter-row"
              data-parameter={row.key}
              data-given={on || undefined}
              {...stylex.props(
                paneStyles.row,
                many && paneStyles.dense,
                at === listed.length - 1 && paneStyles.last,
                on && hot === row.key && paneStyles.hot,
              )}
              {...(on ? over(row.key) : {})}
            >
              <KindBadge type={row.type} dense={many} />
              <RowNames
                name={row.name}
                unnamed={words.unnamed}
                says={says}
                whole={whole}
                tone={tone}
                dense={many}
                {...(on
                  ? {
                      title: direct ? m.setup_seeFiled() : m.setup_seeJudged(),
                      onOpen: () => onShow(row),
                    }
                  : {})}
              />
              {on ? (
                <span {...stylex.props(paneStyles.state)}>{words.givenBy}</span>
              ) : (
                <ValueBox
                  question={question}
                  parameter={row.key}
                  name={row.name || words.unnamed}
                  schema={row.schema}
                  problem={row.problem}
                  attempted={saving.attempted}
                  size={many ? 'dense' : 'row'}
                />
              )}
              {!automatic && (
                <Tick
                  wide={!on}
                  on={on}
                  port={`out:${row.key}`}
                  label={m.setup_givenOf({ name: row.name || words.unnamed, by: words.givenBy })}
                  onPick={(next) => onSource(row.key, next ? 'recognition' : 'constant')}
                />
              )}
            </div>
          )
        })
      )}
    </ListPane>
  )
}

function Judged({
  question,
  words,
  attempted,
  shown,
  rows,
  opened,
  hot,
  over,
  onOpen,
}: Looked & {
  question: Setup['question']
  words: FieldWords
  attempted: boolean
  shown: boolean
  rows: readonly JudgedRow[]
  opened: string | null
  onOpen: (event: MouseEvent<HTMLElement>, handle: string) => void
}) {
  const kept = useKept(rows, ({ key }) => key)
  const linked = rows.filter(({ fieldId }) => fieldId !== null).length
  const dense = rows.length > MANY
  return (
    <ListPane
      part="judged"
      shown={shown}
      name={m.items_recognitionTag()}
      count={rows.length}
      says={words.judgedSay}
      {...(rows.length === 0
        ? {}
        : {
            columns: (
              <>
                <span {...stylex.props(paneStyles.first)}>{m.items_columnField()}</span>
                <Tick
                  on={some(linked, rows.length)}
                  label={m.setup_linkAll()}
                  onPick={(on) =>
                    question.onFilings(
                      rows.filter(({ fieldId }) => (fieldId === null) === on).map(({ key }) => key),
                      on,
                    )
                  }
                >
                  {m.setup_linkFiled()}
                </Tick>
              </>
            ),
          })}
    >
      {kept.map((each, at) => {
        const { row } = each
        const { says, whole, tone } = saysOf(row, attempted)
        return (
          <Slot key={each.key} kept={each} list="judged" dense={dense}>
            <div
              {...stylex.props(
                paneStyles.row,
                dense && paneStyles.dense,
                at === kept.length - 1 && paneStyles.last,
                each.fresh && styles.fresh,
                hot === row.parameter && paneStyles.hot,
                opened === row.key && paneStyles.opened,
              )}
              {...over(row.parameter)}
            >
              <span data-port={`in:${row.key}`} {...stylex.props(styles.arrives)} />
              <KindBadge type={row.type} dense={dense} />
              <RowNames
                name={row.name}
                unnamed={words.unnamed}
                says={says}
                whole={whole}
                tone={tone}
                dense={dense}
                expanded={opened === row.key}
                onOpen={(event) => onOpen(event, row.key)}
              />
              <span
                {...stylex.props(paneStyles.state, row.fieldId === null && paneStyles.stateIdle)}
              >
                {row.fieldId === null ? words.startsNot : words.starts}
              </span>
              <Tick
                on={row.fieldId !== null}
                port={`ask:${row.key}`}
                label={m.setup_linkOf({ name: row.name || words.unnamed })}
                onPick={(on) => question.onFilings([row.key], on)}
              />
            </div>
          </Slot>
        )
      })}
    </ListPane>
  )
}

function Filed({
  rows,
  dense,
  direct,
  linked,
  attempted,
  readOnly,
  opened,
  hot,
  over,
  order,
  onOpen,
  onRequired,
}: Looked & {
  rows: readonly FiledRow[]
  dense: boolean
  direct: boolean
  /** what the sign of a link says */
  linked: string
  attempted: boolean
  readOnly: boolean
  opened: string | null
  order: ReturnType<typeof useOrder>
  onOpen: (event: MouseEvent<HTMLElement>, key: string) => void
  onRequired: (row: FiledRow) => void
}) {
  const kept = useKept(rows, ({ key }) => key)
  return kept.map((each, at) => {
    const { row } = each
    const { says, whole, tone } = saysOf(row, attempted)
    const held = order.held === row.key
    return (
      <Slot
        key={each.key}
        kept={each}
        list="filed"
        dense={dense}
        held={held}
        seat={each.leaving ? undefined : order.seat(row.key)}
      >
        <div
          data-testid="filed-row"
          {...stylex.props(
            paneStyles.row,
            dense && paneStyles.dense,
            at === kept.length - 1 && paneStyles.last,
            styles.filed,
            each.fresh && styles.fresh,
            row.parameter !== null && hot === row.parameter && paneStyles.hot,
            opened === row.field.key && paneStyles.opened,
            held && styles.carriedRow,
          )}
          {...(row.parameter === null ? {} : over(row.parameter))}
        >
          <span data-port={`field:${row.key}`} {...stylex.props(styles.arrives)} />
          {!readOnly && rows.length > 1 && (
            <span
              aria-hidden
              onPointerDown={(event) => order.take(event, row.key)}
              {...stylex.props(styles.grip)}
            >
              <GripVerticalIcon {...stylex.props(styles.gripSign)} />
            </span>
          )}
          <KindBadge type={row.type} dense={dense} />
          <RowNames
            name={row.name}
            unnamed={m.items_fieldUnnamed()}
            says={says}
            whole={whole}
            tone={tone}
            dense={dense}
            expanded={opened === row.field.key}
            onOpen={(event) => onOpen(event, row.field.key)}
            mark={
              row.handle !== null && (
                <span role="img" aria-label={linked} title={linked} {...stylex.props(styles.link)}>
                  <LinkIcon aria-hidden {...stylex.props(styles.linkSign)} />
                </span>
              )
            }
          />
          <button
            type="button"
            aria-pressed={row.required}
            aria-label={m.setup_requiredOf({ name: row.name || m.items_fieldUnnamed() })}
            disabled={direct && row.handle !== null}
            onClick={() => onRequired(row)}
            {...stylex.props(styles.must, row.required && styles.mustOn)}
          >
            {row.required ? m.items_fieldRequired() : m.items_optional()}
          </button>
        </div>
      </Slot>
    )
  })
}

/** the place of a row that comes and goes */
function Slot({
  kept: { key, fresh, leaving },
  list,
  dense,
  held = false,
  seat,
  children,
}: {
  kept: KeptRow<unknown>
  list: string
  dense: boolean
  held?: boolean
  seat?: ((row: HTMLElement | null) => void) | undefined
  children: ReactNode
}) {
  return (
    <div
      ref={seat}
      data-field-row={`${list}:${key}`}
      inert={leaving}
      {...stylex.props(
        styles.slot,
        dense && styles.slotDense,
        fresh && styles.comes,
        leaving && styles.goes,
        held && styles.carried,
      )}
    >
      {children}
    </div>
  )
}

function Shows({ question }: { question: Setup['question'] }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" data-testid="fields-shown" {...stylex.props(styles.shows)}>
          <span {...stylex.props(styles.showsName)}>{m.setup_shown()}</span>
          <span {...stylex.props(styles.showsWhat)}>{shownNames(question.draft)}</span>
          <ChevronRightIcon aria-hidden {...stylex.props(styles.showsGlyph)} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        side="top"
        width={300}
        aria-label={m.setup_shown()}
        xstyle={styles.shownPanel}
      >
        <ShownChoice question={question} />
      </PopoverContent>
    </Popover>
  )
}
