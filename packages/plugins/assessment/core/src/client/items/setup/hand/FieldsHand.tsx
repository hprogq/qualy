import { type ReactNode, useMemo, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  CheckIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  LinkIcon,
  MenuIcon,
  PlusIcon,
} from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { FolioFoot, FolioRise, RiseLine } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { OutlineRows } from '@qualy/ui/outline'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { useLingering } from '@qualy/ui/use-lingering'
import { useOrder } from '@qualy/ui/use-order'
import { Choice } from '../../Choice.tsx'
import { constantWords } from '../../editor/compare.ts'
import { own } from '../../editor/draft/shape.ts'
import { FieldKinds } from '../fields/AddField.tsx'
import { FiledForm } from '../fields/forms/FiledForm.tsx'
import { JudgedForm } from '../fields/forms/JudgedForm.tsx'
import { type FiledRow, type JudgedRow, listsOf, type ParameterRow } from '../fields/lists.ts'
import { MatchOptions } from '../fields/MatchOptions.tsx'
import { ShownChoice } from '../fields/Shown.tsx'
import { mayShow, shownNames } from '../fields/shown-fields.ts'
import { useStarted } from '../fields/use-started.ts'
import { ValueBox } from '../fields/ValueBox.tsx'
import { fieldTabs, fieldWords, saysOf, type Tab } from '../fields/words.ts'
import type { Setup } from '../setup.ts'
import { HandChoices, HandStrip, TextKey } from './parts.tsx'
import * as m from '#messages'

// Who gives which value, in the hand: a list at a time, a value set in its
// own line, and everything else about a row in a sheet from below. Many are
// changed at once in a mode of its own, and so is the order of the fields.

const styles = stylex.create({
  which: { width: '100%' },
  many: {
    marginInlineStart: 6,
    fontWeight: 400,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  filter: { width: 158 },
  space: { flexGrow: 1 },
  chosen: { flexGrow: 1, margin: 0, fontSize: 14, textAlign: 'center' },
  rows: { paddingBlockEnd: 24 },
  slot: { position: 'relative' },
  carried: { zIndex: 5 },
  row: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: 66,
    alignItems: 'center',
    gap: 12,
    paddingBlock: 0,
    paddingInline: layout.pageGutter,
    borderWidth: 0,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontFamily: 'inherit',
    fontSize: 16,
    lineHeight: '24px',
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: 'transparent',
    outline: 'none',
  },
  held: {
    borderRadius: 14,
    borderBlockEndColor: 'transparent',
    backgroundColor: tokens.surface,
    boxShadow: `0 0 0 1px ${tokens.border}, 0 18px 36px -12px rgb(0 0 0 / 0.3)`,
  },
  press: {
    minWidth: 0,
    flexGrow: 1,
    alignSelf: 'stretch',
    paddingBlock: 10,
    paddingInline: 0,
    borderWidth: 0,
    font: 'inherit',
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  words: { display: 'block', minWidth: 0, flexGrow: 1, paddingBlock: 10 },
  name: { display: 'flex', alignItems: 'center', gap: 7, fontWeight: 600 },
  cut: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  unnamed: { fontWeight: 500, color: tokens.mutedForeground },
  says: {
    display: 'block',
    overflow: 'hidden',
    fontSize: 14,
    lineHeight: '20px',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  // what is wrong with it is read to its end
  whole: { overflow: 'visible', whiteSpace: 'normal' },
  link: { width: 14, height: 14, flexShrink: 0, color: tokens.mutedForeground },
  state: {
    maxWidth: '46%',
    flexShrink: 0,
    fontSize: 15,
    textAlign: 'end',
    color: tokens.mutedForeground,
  },
  to: {
    display: 'flex',
    height: 48,
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    padding: 0,
    borderWidth: 0,
    font: 'inherit',
    fontSize: 15,
    color: tokens.mutedForeground,
    backgroundColor: 'transparent',
  },
  goes: {
    width: 17,
    height: 17,
    flexShrink: 0,
    marginInline: '-6px -4px',
    color: tokens.mutedForeground,
  },
  due: { color: tokens.warningForeground },
  wrong: { color: tokens.danger },
  box: {
    display: 'grid',
    width: 24,
    height: 24,
    boxSizing: 'border-box',
    flexShrink: 0,
    placeItems: 'center',
    borderRadius: '50%',
    boxShadow: `inset 0 0 0 1.5px color-mix(in oklab, ${tokens.foreground} 24%, transparent)`,
  },
  boxOn: { color: tokens.background, backgroundColor: tokens.foreground, boxShadow: 'none' },
  tick: { width: 14, height: 14, strokeWidth: 3.2 },
  grip: {
    display: 'grid',
    width: 44,
    height: 52,
    flexShrink: 0,
    placeItems: 'center',
    marginInlineEnd: -12,
    color: tokens.mutedForeground,
    touchAction: 'none',
  },
  gripSign: { width: 20, height: 20 },
  adds: {
    display: 'flex',
    width: '100%',
    height: 58,
    alignItems: 'center',
    gap: 10,
    paddingInline: layout.pageGutter,
    borderWidth: 0,
    fontFamily: 'inherit',
    fontSize: 16,
    fontWeight: 600,
    color: 'inherit',
    backgroundColor: 'transparent',
  },
  addsSign: { width: 18, height: 18 },
  shows: {
    marginInline: layout.pageGutter,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  none: { padding: `28px ${layout.pageGutter}` },
  act: { flexGrow: 1, flexBasis: 0, height: 46, fontSize: 16 },
  value: { paddingBlockStart: 18 },
  valueName: { display: 'block', marginBlockEnd: 8, fontSize: 14, color: tokens.mutedForeground },
  valueSays: { margin: 0, marginBlockStart: 8, fontSize: 14, color: tokens.danger },
  leads: { marginBlockStart: 18, width: '100%', height: 46, fontSize: 16 },
})

type Edited = { readonly kind: Tab; readonly key: string }

function Names({
  name,
  unnamed,
  row,
  attempted,
  mark,
}: {
  name: string
  unnamed: string
  row: Pick<ParameterRow, 'says' | 'whole' | 'problem'>
  /** a save was tried: what is only missing is said as well */
  attempted?: boolean
  mark?: ReactNode
}) {
  const { says, tone } = saysOf(row, attempted)
  return (
    <>
      <span {...stylex.props(styles.name, name === '' && styles.unnamed)}>
        <span {...stylex.props(styles.cut)}>{name || unnamed}</span>
        {mark}
      </span>
      <span
        {...stylex.props(
          styles.says,
          tone !== undefined && styles.whole,
          tone === 'due' && styles.due,
          tone === 'wrong' && styles.wrong,
        )}
      >
        {says}
      </span>
    </>
  )
}

const Box = ({ on }: { on: boolean }) => (
  <span aria-hidden {...stylex.props(styles.box, on && styles.boxOn)}>
    {on && <CheckIcon {...stylex.props(styles.tick)} />}
  </span>
)

export function FieldsHand({
  setup,
  onActing,
}: {
  setup: Setup
  /** several are chosen, and the foot is about them */
  onActing: (acting: boolean) => void
}) {
  const { question, work, saving, readOnly, to } = setup
  const { draft, contract, contractState, problems, locale } = question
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
  const tabs = fieldTabs(mode, lists, words)
  const body = useRef<HTMLDivElement>(null)

  const [tab, setTab] = useState<Tab>('parameters')
  const [only, setOnly] = useState<'all' | 'fixed' | 'given'>('all')
  const [picking, setPicking] = useState<ReadonlySet<string> | null>(null)
  const [sorting, setSorting] = useState(false)
  const [edited, setEdited] = useState<Edited | null>(null)
  const [asked, setAsked] = useState<'kinds' | 'shown' | null>(null)
  const { start, tidy } = useStarted(question)
  const order = useOrder((key, at) => {
    const moved = draft.fields.find(({ id }) => id === key)
    if (moved === undefined) return
    question.patch({
      fields: draft.fields.filter((field) => field !== moved).toSpliced(at, 0, moved),
    })
  })
  const shown = useLingering(edited)
  const showing = useLingering(asked)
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
  const pick = (next: ReadonlySet<string> | null) => {
    setPicking(next)
    onActing(next !== null)
  }
  const turn = (next: Tab) => {
    setTab(next)
    pick(null)
    setSorting(false)
  }
  const givenRows = parameters.filter(({ handle }) => handle !== null)
  const listed =
    one === 'judged'
      ? judged.map(({ key }) => key)
      : parameters
          .filter(({ handle }) => only === 'all' || (handle !== null) === (only === 'given'))
          .map(({ key }) => key)
  const flip = (key: string) => {
    const next = new Set(picking)
    if (!next.delete(key)) next.add(key)
    pick(next)
  }
  const shut = () => {
    tidy()
    setEdited(null)
  }
  /** leads to a row of another list, which says that it is the one */
  const show = (list: Tab, key: string) => {
    shut()
    turn(list)
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        body.current
          ?.querySelector<HTMLElement>(`[data-field-row="${CSS.escape(`${list}:${key}`)}"]`)
          ?.scrollIntoView({ block: 'center' }),
      ),
    )
  }
  const every = picking !== null && picking.size === listed.length
  const acts: readonly {
    readonly name: string
    readonly act: (keys: readonly string[]) => void
  }[] =
    one === 'judged'
      ? [
          { name: m.setup_unlink(), act: (keys) => question.onFilings(keys, false) },
          { name: m.setup_linkFiled(), act: (keys) => question.onFilings(keys, true) },
        ]
      : [
          { name: m.setup_toConstant(), act: (keys) => question.onSources(keys, 'constant') },
          { name: words.givenBy, act: (keys) => question.onSources(keys, 'recognition') },
        ]

  /** what a parameter is fixed at, while several of them are being chosen */
  const fixedAt = ({ key, schema }: ParameterRow) => {
    const binding =
      draft.scoring.method === 'calculated' ? own(draft.scoring.bindings, key) : undefined
    const said = binding?.kind === 'constant' ? constantWords(schema, binding, locale) : ''
    return said || m.question_unset()
  }

  const parameterRow = (row: ParameterRow) => {
    const on = row.handle !== null
    const names = <Names name={row.name} unnamed={words.unnamed} row={row} />
    if (picking !== null)
      return (
        <button
          key={row.key}
          type="button"
          role="checkbox"
          aria-checked={picking.has(row.key)}
          onClick={() => flip(row.key)}
          {...stylex.props(styles.row)}
        >
          <Box on={picking.has(row.key)} />
          <span {...stylex.props(styles.words)}>{names}</span>
          <span {...stylex.props(styles.state)}>{on ? words.givenBy : fixedAt(row)}</span>
        </button>
      )
    return (
      <div
        key={row.key}
        data-testid="parameter-row"
        data-parameter={row.key}
        data-field-row={`parameters:${row.key}`}
        {...stylex.props(styles.row)}
      >
        <button
          type="button"
          aria-haspopup="dialog"
          disabled={automatic}
          onClick={() => setEdited({ kind: 'parameters', key: row.key })}
          {...stylex.props(styles.press)}
        >
          {names}
        </button>
        {on ? (
          <button
            type="button"
            tabIndex={-1}
            aria-hidden
            onClick={() => setEdited({ kind: 'parameters', key: row.key })}
            {...stylex.props(styles.to)}
          >
            {words.givenBy}
            <ChevronRightIcon {...stylex.props(styles.goes)} />
          </button>
        ) : (
          <ValueBox
            question={question}
            parameter={row.key}
            name={row.name || words.unnamed}
            schema={row.schema}
            problem={row.problem}
            attempted={saving.attempted}
          />
        )}
      </div>
    )
  }
  const judgedRow = (row: JudgedRow) => {
    const said = (
      <>
        <span {...stylex.props(styles.words)}>
          <Names name={row.name} unnamed={words.unnamed} row={row} attempted={saving.attempted} />
        </span>
        <span {...stylex.props(styles.state)}>
          {row.fieldId === null ? words.startsNot : words.starts}
        </span>
      </>
    )
    return picking !== null ? (
      <button
        key={row.key}
        type="button"
        role="checkbox"
        aria-checked={picking.has(row.key)}
        onClick={() => flip(row.key)}
        {...stylex.props(styles.row)}
      >
        <Box on={picking.has(row.key)} />
        {said}
      </button>
    ) : (
      <button
        key={row.key}
        type="button"
        aria-haspopup="dialog"
        data-field-row={`judged:${row.key}`}
        onClick={() => setEdited({ kind: 'judged', key: row.key })}
        {...stylex.props(styles.row)}
      >
        {said}
        <ChevronRightIcon aria-hidden {...stylex.props(styles.goes)} />
      </button>
    )
  }
  const filedRow = (row: FiledRow) => {
    const held = order.held === row.key
    return (
      <div
        key={row.key}
        ref={order.seat(row.key)}
        data-testid="filed-row"
        data-field-row={`filed:${row.key}`}
        {...stylex.props(styles.slot, held && styles.carried)}
      >
        <div {...stylex.props(styles.row, held && styles.held)}>
          <button
            type="button"
            aria-haspopup="dialog"
            disabled={sorting}
            onClick={() => setEdited({ kind: 'filed', key: row.field.key })}
            {...stylex.props(styles.press)}
          >
            <Names
              name={row.name}
              unnamed={m.items_fieldUnnamed()}
              row={row}
              attempted={saving.attempted}
              mark={
                row.handle !== null && (
                  <LinkIcon role="img" aria-label={words.linked} {...stylex.props(styles.link)} />
                )
              }
            />
          </button>
          <span {...stylex.props(styles.state)}>
            {(row.required ? m.items_fieldRequired : m.items_optional)()}
          </span>
          {sorting ? (
            <span
              aria-hidden
              onPointerDown={(event) => order.take(event, row.key)}
              {...stylex.props(styles.grip)}
            >
              <MenuIcon {...stylex.props(styles.gripSign)} />
            </span>
          ) : (
            <ChevronRightIcon aria-hidden {...stylex.props(styles.goes)} />
          )}
        </div>
      </div>
    )
  }

  const says =
    one === 'parameters'
      ? words.parametersHand
      : one === 'judged'
        ? words.judgedHand
        : words.filedSay
  const mayPick = !readOnly && !automatic && one !== 'filed' && listed.length > 1
  const parameter =
    shown?.kind === 'parameters' ? parameters.find(({ key }) => key === shown.key) : undefined
  return (
    <div ref={body} data-testid="fields-hand" data-tab={one}>
      <HandStrip
        {...(tabs.length > 1
          ? {
              which: (
                <ToggleGroup
                  aria-label={m.setup_fields()}
                  shape="field"
                  fill
                  value={one}
                  onValueChange={(next) => next !== '' && turn(next as Tab)}
                  xstyle={styles.which}
                >
                  {tabs.map(({ tab: value, name, count }) => (
                    <ToggleGroupItem key={value} value={value}>
                      {name}
                      <span {...stylex.props(styles.many)}>{count}</span>
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              ),
            }
          : {})}
        says={
          picking !== null ? (
            <>
              <TextKey onClick={() => pick(every ? new Set() : new Set(listed))}>
                {every ? m.setup_pickNone() : m.setup_pickAll()}
              </TextKey>
              <p {...stylex.props(styles.chosen)}>{m.setup_picked({ count: picking.size })}</p>
            </>
          ) : one === 'parameters' && parameters.length > MANY && !automatic ? (
            <>
              <Choice
                aria-label={m.setup_filter()}
                value={only}
                xstyle={styles.filter}
                options={[
                  {
                    value: 'all',
                    label: m.setup_filterCount({
                      name: m.setup_filterAll(),
                      count: parameters.length,
                    }),
                  },
                  {
                    value: 'fixed',
                    label: m.setup_filterCount({
                      name: m.setup_constant(),
                      count: parameters.length - givenRows.length,
                    }),
                  },
                  {
                    value: 'given',
                    label: m.setup_filterCount({ name: words.given, count: givenRows.length }),
                  },
                ]}
                onChange={(next) => setOnly(next as 'all' | 'fixed' | 'given')}
              />
              <span {...stylex.props(styles.space)} />
            </>
          ) : (
            says
          )
        }
      >
        {picking !== null ? (
          <TextKey onClick={() => pick(null)}>{m.items_done()}</TextKey>
        ) : one === 'filed' ? (
          !readOnly &&
          filed.length > 1 && (
            <TextKey onClick={() => setSorting(!sorting)}>
              {sorting ? m.items_done() : m.setup_sort()}
            </TextKey>
          )
        ) : (
          mayPick && <TextKey onClick={() => pick(new Set())}>{m.setup_pick()}</TextKey>
        )}
      </HandStrip>
      <div {...stylex.props(styles.rows)}>
        {one === 'parameters' ? (
          !chosen ? (
            <div {...stylex.props(styles.none)}>
              <Button onClick={() => to('scoring')} className={stylex.props(styles.act).className}>
                {m.setup_chooseMethod({
                  method:
                    question.calculators.find(({ ref }) => ref === question.chosenCalculator.ref)
                      ?.label ?? '',
                })}
              </Button>
            </div>
          ) : waits ? (
            <OutlineRows rows={6} />
          ) : (
            parameters.filter(({ key }) => listed.includes(key)).map(parameterRow)
          )
        ) : one === 'judged' ? (
          judged.map(judgedRow)
        ) : (
          <>
            {filed.map(filedRow)}
            {!sorting && !readOnly && (
              <button
                type="button"
                data-testid="field-add"
                onClick={() => setAsked('kinds')}
                {...stylex.props(styles.adds)}
              >
                <PlusIcon aria-hidden {...stylex.props(styles.addsSign)} />
                {m.items_formAdd()}
              </button>
            )}
            {!sorting && mayShow(question) && (
              <div {...stylex.props(styles.shows)}>
                <RiseLine
                  id="shown"
                  name={m.items_summaryBlock()}
                  figure={shownNames(draft)}
                  onPick={() => setAsked('shown')}
                />
              </div>
            )}
          </>
        )}
      </div>
      {picking !== null && (
        <FolioFoot acting label={m.setup_pick()}>
          {acts.map(({ name, act }) => (
            <Button
              key={name}
              variant="outline"
              disabled={picking.size === 0}
              onClick={() => {
                act([...picking])
                pick(null)
              }}
              className={stylex.props(styles.act).className}
            >
              {name}
            </Button>
          ))}
        </FolioFoot>
      )}
      {shown !== null && shown.kind !== 'parameters' && (
        <FolioRise
          open={edited !== null}
          title={
            (shown.kind === 'judged'
              ? judged.find(({ key }) => key === shown.key)?.name
              : filed.find(({ field }) => field.key === shown.key)?.name) || m.items_fieldUnnamed()
          }
          onClose={shut}
        >
          {shown.kind === 'judged' ? (
            <JudgedForm
              question={question}
              handle={shown.key}
              materialRange={work.batch.materialRange}
              onShow={(fieldId) => show('filed', fieldId)}
            />
          ) : (
            <FiledForm
              hand
              question={question}
              fieldKey={shown.key}
              materialRange={work.batch.materialRange}
              onShow={(handle) => show('judged', handle)}
              onGone={shut}
            />
          )}
        </FolioRise>
      )}
      {parameter !== undefined && (
        <FolioRise
          short
          open={edited !== null}
          title={parameter.name || words.unnamed}
          onClose={shut}
        >
          <HandChoices
            label={m.setup_source()}
            value={parameter.handle === null ? 'constant' : 'recognition'}
            choices={[
              { value: 'constant', name: m.setup_constant(), says: parameter.whole },
              {
                value: 'recognition',
                name: words.givenBy,
                says: direct ? m.setup_givenFiledSays() : m.setup_givenJudgedSays(),
              },
            ]}
            onPick={(source) =>
              question.onSource(parameter.key, source as 'constant' | 'recognition')
            }
          />
          {parameter.handle === null ? (
            <div {...stylex.props(styles.value)}>
              <span {...stylex.props(styles.valueName)}>{m.setup_constant()}</span>
              <ValueBox
                question={question}
                parameter={parameter.key}
                name={parameter.name || words.unnamed}
                schema={parameter.schema}
                problem={parameter.problem}
                attempted={saving.attempted}
                size="large"
              />
              {parameter.problem?.tone === 'error' && (
                <p role="alert" {...stylex.props(styles.valueSays)}>
                  {saysOf(parameter).says}
                </p>
              )}
            </div>
          ) : (
            <Button
              variant="outline"
              onClick={() =>
                direct
                  ? parameter.fieldId !== null && show('filed', parameter.fieldId)
                  : show('judged', parameter.handle!)
              }
              className={stylex.props(styles.leads).className}
            >
              {direct ? m.setup_seeFiled() : m.setup_seeJudged()}
            </Button>
          )}
        </FolioRise>
      )}
      {showing === 'kinds' && (
        <FolioRise
          short
          open={asked === 'kinds'}
          title={m.items_formAdd()}
          onClose={() => setAsked(null)}
        >
          <FieldKinds
            onPick={(type) => {
              setAsked(null)
              setEdited({ kind: 'filed', key: start(type) })
            }}
          />
        </FolioRise>
      )}
      {showing === 'shown' && (
        <FolioRise
          short
          open={asked === 'shown'}
          title={m.items_summaryBlock()}
          onClose={() => setAsked(null)}
        >
          <ShownChoice question={question} />
        </FolioRise>
      )}
      <MatchOptions question={question} />
    </div>
  )
}

/** more than this are looked through by what gives them */
const MANY = 14
