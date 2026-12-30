'use client'
import { useState, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon } from 'lucide-react'
import type { AssistantCardContext } from '@qualy/ui-contract'
import { compareDecimal, parseDecimal } from '@qualy/value-schema'
import { Button } from '@qualy/ui/button'
import { hasTable, linesOf, Passage } from '@qualy/ui/passage'
import { Facts } from '@qualy/ui/screen'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { useList } from '@qualy/web-i18n'
import * as m from '#messages'
import type {
  DeterminedFacts,
  Difference,
  FieldFacts,
  FieldType,
  FiledBy,
  ItemCard as Contents,
  QuestionFacts,
  ScoreFacts,
  StepFacts,
} from '../item-card.ts'

const s = stylex.create({
  facts: { marginTop: 12 },
  quiet: { color: t.mutedForeground },
  warn: { color: t.warningForeground },
  number: { fontVariantNumeric: 'tabular-nums' },
  // what somebody else wrote, line for line as they did
  words: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' },
  quote: {
    display: 'block',
    paddingInlineStart: 10,
    borderInlineStartWidth: 2,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: t.border,
  },
  // a page of it scrolls in its own place, or stands for itself by one line
  page: { maxHeight: 200, overflowY: 'auto' },
  excerpt: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  // several short things that are not one sentence
  apart: { display: 'flex', flexWrap: 'wrap', columnGap: 12, rowGap: 2 },
  brief: { fontSize: 13, lineHeight: '20px', color: t.mutedForeground },
  lines: { display: 'flex', flexDirection: 'column', gap: 4 },
  pair: { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 8 },
  hint: { flexBasis: '100%', color: t.mutedForeground },
  keys: { display: 'flex', gap: 8, marginTop: 12 },
  // as tall as a finger needs on a phone, said by the stylesheet so the
  // first frame already is
  key: { flex: '1 1 0', minWidth: 0, height: { default: 32, [breakpoints.phone]: 40 } },
})

// What the assistant's card says about the questions of a round and the
// groups they are in. The server worked all of it out from what it would
// save; how a question is scored is drawn as the form draws it, so that it
// can be held against the rules it was made from.
export default function ItemCard({ context }: { context: AssistantCardContext }) {
  const { part, status, review, reviewing } = context
  const card = context.card as Contents
  if (part === 'summary') return card.kind === 'question' ? <InShort card={card} /> : null
  if (part === 'keys')
    return status === 'pending' && review && !reviewing ? (
      <div {...stylex.props(s.keys)}>
        <Button size="sm" variant="outline" {...stylex.props(s.key)} onClick={review}>
          {m.cardCompare()}
        </Button>
      </div>
    ) : null
  if (reviewing) return <HowTo />
  switch (card.kind) {
    case 'question':
      return <Question card={card} />
    case 'change':
      return <Changed card={card} />
    case 'groups':
      return <Groups card={card} />
  }
}

type Of<Kind extends Contents['kind']> = Extract<Contents, { kind: Kind }>
interface Fact {
  readonly label: string
  readonly value: ReactNode
  /** what needs the whole width, under both */
  readonly below?: ReactNode
}
const only = (facts: readonly (Fact | null | false)[]): readonly Fact[] =>
  facts.filter((fact) => fact !== null && fact !== false)

// ---- the words for its parts ----------------------------------------------------

const FILED: Record<FiledBy, () => string> = {
  participants: m.item_filedByParticipants,
  staff: m.item_filedByStaff,
  both: m.item_filedByBoth,
  nobody: m.item_filedByNobody,
}
const TYPED: Record<FieldType, () => string> = {
  text: m.item_typeText,
  integer: m.item_typeInteger,
  decimal: m.item_typeDecimal,
  date: m.item_typeDate,
  choice: m.item_typeChoice,
  boolean: m.item_typeBoolean,
  attachment: m.item_typeAttachment,
}
const entriesWords = (entries: number | null) =>
  entries === null ? m.item_entriesAny() : m.item_entriesSome({ count: entries })
const countedWords = (counted: number | null) =>
  counted === null
    ? m.item_countedOther()
    : counted === 0
      ? m.item_countedAll()
      : counted === 1
        ? m.item_countedOne()
        : m.item_countedSome({ count: counted })
const wayTo = (group: readonly string[]) => group.join(' / ')

/** what one entry comes to, as far as that can be said in a few words */
const worth = (score: ScoreFacts, everybody: boolean): string => {
  if (score.by === 'fixed')
    return everybody ? m.item_person({ value: score.amount }) : m.item_each({ value: score.amount })
  if (score.by !== 'table') return score.by === 'formula' ? m.item_byFormula() : m.item_byOther()
  const ordered = score.amounts
    .flat()
    .toSorted((a, b) => compareDecimal(parseDecimal(a)!, parseDecimal(b)!))
  const [least = '', most = ''] = [ordered[0], ordered.at(-1)]
  return least === most ? m.item_each({ value: least }) : m.item_eachRange({ least, most })
}

// ---- a new question ---------------------------------------------------------------

/** what somebody has to know of it to leave it in */
function InShort({ card: { question, unsaid } }: { card: Of<'question'> }) {
  const { group, score, filedBy, entries } = question
  const everybody = filedBy === 'nobody'
  return (
    <div {...stylex.props(s.apart, s.brief)}>
      <span>{wayTo(group)}</span>
      <span {...stylex.props(s.number)}>{worth(score, everybody)}</span>
      {!everybody && <span>{entriesWords(entries)}</span>}
      {unsaid.length > 0 && (
        <span {...stylex.props(s.warn)}>{m.item_checks({ count: unsaid.length })}</span>
      )}
    </div>
  )
}

/** amounts nobody gave, which only the reader can tell are right: first, and in amber */
function Unsaid({ amounts }: { amounts: readonly string[] }) {
  const list = useList()
  return <span {...stylex.props(s.warn)}>{m.item_unsaid({ amounts: list(amounts) })}</span>
}

function Question({ card }: { card: Of<'question'> }) {
  const [drawn, draw] = useState(false)
  const { question, unsaid, assumed } = card
  const { group, filedBy, entries, counted, description, basis, score, fields, review } = question
  const everybody = filedBy === 'nobody'
  const table = score.by === 'table' ? score : undefined
  // what a field says already is not said again
  const determined = question.determined.filter(
    ({ asked, least, most }) => !asked || least !== null || most !== null,
  )
  /** a part that rules seldom speak of says so itself where these did not */
  const settled = (part: Of<'question'>['assumed'][number], value: ReactNode): ReactNode =>
    assumed.includes(part) ? (
      <span {...stylex.props(s.apart)}>
        <span>{value}</span>
        <span {...stylex.props(s.quiet)}>{m.item_notSaid()}</span>
      </span>
    ) : (
      value
    )
  return (
    <>
      <Facts
        columns={1}
        xstyle={s.facts}
        items={only([
          unsaid.length > 0 && { label: m.item_toCheck(), value: <Unsaid amounts={unsaid} /> },
          basis !== null && { label: m.item_basis(), value: <Quoted words={basis} /> },
          {
            label: m.item_score(),
            value: table ? (
              <Fold name={m.item_table()} open={drawn} onTurn={() => draw(!drawn)}>
                <Score score={table} everybody={everybody} />
              </Fold>
            ) : (
              <Score score={score} everybody={everybody} />
            ),
          },
        ])}
      />
      {table && drawn && <Table score={table} />}
      <Facts
        columns={1}
        xstyle={s.facts}
        items={only([
          { label: m.item_group(), value: settled('group', wayTo(group)) },
          { label: m.item_filedBy(), value: settled('filedBy', FILED[filedBy]()) },
          !everybody && {
            label: m.item_entries(),
            value: settled('entries', entriesWords(entries)),
          },
          !everybody &&
            entries !== 1 && {
              label: m.item_counted(),
              value: settled('counted', countedWords(counted)),
            },
          !everybody && { label: m.item_fields(), value: <Fields fields={fields} /> },
          determined.length > 0 && {
            label: m.item_determined(),
            value: (
              <span {...stylex.props(s.lines)}>
                {determined.map((one) => (
                  <Determined key={one.id} one={one} />
                ))}
              </span>
            ),
          },
          !everybody && {
            label: m.item_steps(),
            value: review ? <Steps steps={review.steps} /> : m.item_stepsNone(),
          },
          review !== null &&
            review.escalation.length > 0 && {
              label: m.item_escalation(),
              value: <Steps steps={review.escalation} />,
            },
          description !== null && {
            label: m.item_description(),
            value: <span {...stylex.props(s.words)}>{description}</span>,
          },
        ])}
      />
    </>
  )
}

/** a line or two as it is, where a character of Chinese is as wide as two of Latin */
const isBrief = (words: string) =>
  !words.includes('\n') && words.length + (words.match(/[\u2e80-\uffff]/g)?.length ?? 0) <= 40

/** the words it was made from, by their first line: the server found them in the rules */
function Quoted({ words }: { words: string }) {
  const [open, show] = useState(false)
  if (isBrief(words) && !hasTable(words))
    return <span {...stylex.props(s.words, s.quote, s.quiet)}>{words}</span>
  return (
    <Fold name={m.item_basis()} open={open} onTurn={() => show(!open)}>
      <span
        tabIndex={open ? 0 : undefined}
        {...stylex.props(s.words, s.quote, s.quiet, open ? s.page : s.excerpt)}
      >
        {open && hasTable(words) ? <Passage text={words} /> : linesOf(words)}
      </span>
    </Fold>
  )
}

/** as many settings as take no more room than the line that would stand for them */
const FEW = 2

function Score({
  score,
  everybody,
  whole = false,
}: {
  score: ScoreFacts
  everybody: boolean
  /** with nothing folded away, where it is what a change is about */
  whole?: boolean
}) {
  const [open, show] = useState(false)
  if (score.by !== 'formula')
    return <span {...stylex.props(s.number)}>{worth(score, everybody)}</span>
  const { name, version, settings } = score
  const folds = !whole && settings.length > FEW
  const counted = m.item_settings({ count: settings.length })
  return (
    <span {...stylex.props(s.lines)}>
      <span>{m.item_formula({ name, version })}</span>
      {folds && (
        <Fold name={counted} open={open} onTurn={() => show(!open)}>
          <span {...stylex.props(s.quiet)}>{counted}</span>
        </Fold>
      )}
      {(open || !folds) &&
        settings.map(({ name: input, value }) => (
          <span key={input} {...stylex.props(s.quiet)}>
            {m.item_setting({
              name: input,
              value: typeof value === 'string' ? value : value ? m.item_yes() : m.item_no(),
            })}
          </span>
        ))}
    </span>
  )
}

const fold = stylex.create({
  row: { position: 'relative', display: 'flex', alignItems: 'flex-start', columnGap: 8 },
  shown: { flexGrow: 1, minWidth: 0 },
  // as tall as its line, and as wide as the key of the item it is under
  key: {
    display: 'grid',
    placeItems: 'center',
    flexShrink: 0,
    width: 32,
    height: '1.6em',
    padding: 0,
    borderWidth: 0,
    borderRadius: 6,
    backgroundColor: 'transparent',
    fontSize: 'inherit',
    color: { default: t.mutedForeground, ':hover': t.foreground },
    cursor: 'pointer',
    // a finger has the whole line to open it by, and some room around the key
    // to close it by
    '::after': { content: '""', position: 'absolute', top: -4, insetInlineEnd: 0, height: 30 },
  },
  closed: { '::after': { width: '100%' } },
  opened: { '::after': { width: 40 } },
  turned: { transform: 'rotate(180deg)' },
})

/** one line of something longer, with a key at its end that shows the rest */
function Fold({
  name,
  open,
  onTurn,
  children,
}: {
  name: string
  open: boolean
  onTurn: () => void
  children: ReactNode
}) {
  return (
    <span {...stylex.props(fold.row)}>
      <span {...stylex.props(fold.shown)}>{children}</span>
      <button
        type="button"
        aria-label={name}
        aria-expanded={open}
        title={open ? m.item_fold() : m.item_unfold()}
        {...stylex.props(fold.key, open ? fold.opened : fold.closed)}
        onClick={onTurn}
      >
        <ChevronDownIcon aria-hidden size={16} {...stylex.props(open && fold.turned)} />
      </button>
    </span>
  )
}

function Fields({ fields }: Pick<QuestionFacts, 'fields'>) {
  if (fields.length === 0) return m.item_fieldsNone()
  return (
    <span {...stylex.props(s.lines)}>
      {fields.map((field) => (
        <Field key={field.id} field={field} />
      ))}
    </span>
  )
}

/** a field by its name, with what it takes behind it and what helps to fill it in below */
function Field({ field }: { field: FieldFacts }) {
  const list = useList()
  const { label, type, required, hint, options, files, inMaterialPeriod, condition } = field
  return (
    <span {...stylex.props(s.pair)}>
      <span>{label}</span>
      <span {...stylex.props(s.apart, s.quiet)}>
        <span>{TYPED[type]()}</span>
        {required && <span>{m.item_required()}</span>}
        {files !== null && <span>{m.item_files({ count: files })}</span>}
        {inMaterialPeriod && <span>{m.item_inPeriod()}</span>}
      </span>
      {/* the ones of a condition stand in the table */}
      {!condition && options.length > 0 && <span {...stylex.props(s.hint)}>{list(options)}</span>}
      {hint !== null && <span {...stylex.props(s.hint)}>{hint}</span>}
    </span>
  )
}

/** what a reviewer settles, how far it may go, and that nobody else is asked for it */
function Determined({ one: { name, least, most, asked } }: { one: DeterminedFacts }) {
  const limits =
    least !== null && most !== null
      ? m.item_between({ least, most })
      : least !== null
        ? m.item_atLeast({ least })
        : most !== null
          ? m.item_atMost({ most })
          : null
  return (
    <span {...stylex.props(s.pair)}>
      <span>{name}</span>
      <span {...stylex.props(s.apart, s.quiet, s.number)}>
        {limits !== null && <span>{limits}</span>}
        {!asked && <span>{m.item_notAsked()}</span>}
      </span>
    </span>
  )
}

function useStepWords() {
  const list = useList()
  return ({ name, who, at, all }: StepFacts) =>
    m.item_step({
      name,
      who: list([at ?? m.item_stepUp(), ...who, ...(all ? [m.item_stepAll()] : [])]),
    })
}
function Steps({ steps }: { steps: readonly StepFacts[] }) {
  const words = useStepWords()
  if (steps.length === 0) return m.item_escalationNone()
  return (
    <span {...stylex.props(s.lines)}>
      {steps.map((step, at) => (
        <span key={at}>{words(step)}</span>
      ))}
    </span>
  )
}

// ---- a table of amounts --------------------------------------------------------------

const grid = stylex.create({
  // the whole width of the card, and no wider: what does not fit is scrolled to
  frame: {
    marginTop: 12,
    maxHeight: 280,
    overflow: 'auto',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: t.border,
    borderRadius: 8,
  },
  table: { width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: 13 },
  cell: {
    paddingBlock: 6,
    paddingInline: 10,
    lineHeight: '18px',
    textAlign: 'end',
    fontVariantNumeric: 'tabular-nums',
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: t.border,
  },
  top: {
    position: 'sticky',
    top: 0,
    borderTopWidth: 0,
    fontWeight: 500,
    color: t.mutedForeground,
    backgroundColor: t.surfaceMuted,
  },
  name: { textAlign: 'start', fontWeight: 400, minWidth: 72 },
})

/** the amounts as the rules would have them: a row for an option, a column for one of the other */
function Table({ score }: { score: Extract<ScoreFacts, { by: 'table' }> }) {
  const [rows, columns] = score.conditions
  if (!rows) return null
  return (
    <div tabIndex={0} role="group" aria-label={m.item_table()} {...stylex.props(grid.frame)}>
      <table data-testid="item-card-table" {...stylex.props(grid.table)}>
        <thead>
          <tr>
            <th scope="col" {...stylex.props(grid.cell, grid.top, grid.name)}>
              {rows.name}
            </th>
            {(columns?.options ?? [m.item_score()]).map((option) => (
              <th key={option} scope="col" {...stylex.props(grid.cell, grid.top)}>
                {option}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.options.map((option, row) => (
            <tr key={option}>
              <th scope="row" {...stylex.props(grid.cell, grid.name)}>
                {option}
              </th>
              {score.amounts[row]!.map((amount, column) => (
                <td key={column} {...stylex.props(grid.cell)}>
                  {amount}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ---- a change ------------------------------------------------------------------------

/** what was and what is to be, one after the other */
function Turn({ was, now }: { was: ReactNode; now: ReactNode }) {
  return (
    <span {...stylex.props(s.number)}>
      <span {...stylex.props(s.quiet)}>
        {was}
        {' → '}
      </span>
      {now}
    </span>
  )
}

/** everything about a field that is not as it was */
function useFieldChanges() {
  const list = useList()
  return (was: FieldFacts, now: FieldFacts): readonly string[] => {
    const added = now.options.filter((option) => !was.options.includes(option))
    const gone = was.options.filter((option) => !now.options.includes(option))
    const moved =
      !added.length && !gone.length && was.options.some((option, at) => option !== now.options[at])
    return [
      was.label !== now.label && m.item_fieldRenamed({ name: now.label }),
      was.type !== now.type && m.item_now({ value: TYPED[now.type]() }),
      was.required !== now.required &&
        (now.required ? m.item_fieldNowRequired() : m.item_fieldNowOptional()),
      was.hint !== now.hint &&
        (now.hint === null ? m.item_fieldHintGone() : m.item_fieldHint({ hint: now.hint })),
      added.length > 0 && m.item_optionsNew({ names: list(added) }),
      gone.length > 0 && m.item_optionsGone({ names: list(gone) }),
      moved && m.item_optionsMoved(),
      was.files !== now.files && now.files !== null && m.item_files({ count: now.files }),
      was.inMaterialPeriod !== now.inMaterialPeriod &&
        (now.inMaterialPeriod ? m.item_inPeriod() : m.item_periodOff()),
    ].filter((words) => words !== false)
  }
}

function useDifference() {
  const list = useList()
  const step = useStepWords()
  const changes = useFieldChanges()
  return (difference: Difference): Fact => {
    switch (difference.of) {
      case 'title':
        return {
          label: m.item_title(),
          value: <Turn was={difference.was} now={difference.now} />,
        }
      case 'description':
      case 'basis': {
        const { of, now } = difference
        return {
          label: of === 'basis' ? m.item_basis() : m.item_description(),
          value: now === null ? m.item_none() : of === 'basis' ? <Quoted words={now} /> : now,
        }
      }
      case 'group':
        return {
          label: m.item_group(),
          value: <Turn was={wayTo(difference.was)} now={wayTo(difference.now)} />,
        }
      case 'filedBy':
        return {
          label: m.item_filedBy(),
          value: <Turn was={FILED[difference.was]()} now={FILED[difference.now]()} />,
        }
      case 'entries':
        return {
          label: m.item_entries(),
          value: <Turn was={entriesWords(difference.was)} now={entriesWords(difference.now)} />,
        }
      case 'counted':
        return {
          label: m.item_counted(),
          value: <Turn was={countedWords(difference.was)} now={countedWords(difference.now)} />,
        }
      case 'amount':
        return {
          label: difference.where.length ? list(difference.where) : m.item_score(),
          value: (
            <Turn was={difference.was ?? m.item_none()} now={difference.now ?? m.item_none()} />
          ),
        }
      case 'score': {
        const { was, now } = difference
        return {
          label: m.item_score(),
          value: (
            <Turn was={worth(was, false)} now={<Score score={now} everybody={false} whole />} />
          ),
          below: now.by === 'table' && <Table score={now} />,
        }
      }
      case 'determined': {
        const { was, now } = difference
        return {
          label: m.item_determined(),
          value: was ? (
            <Turn was={<Determined one={was} />} now={<Determined one={now} />} />
          ) : (
            <Determined one={now} />
          ),
        }
      }
      case 'field': {
        const { was, now } = difference
        if (was === null) return { label: m.item_fieldNew(), value: <Field field={now!} /> }
        if (now === null) return { label: m.item_fieldGone(), value: was.label }
        return {
          label: m.item_fieldOf({ name: was.label }),
          value: (
            <span {...stylex.props(s.lines)}>
              {changes(was, now).map((words) => (
                <span key={words}>{words}</span>
              ))}
            </span>
          ),
        }
      }
      case 'steps':
      case 'escalation': {
        const { of, was, now } = difference
        const none = of === 'steps' ? m.item_stepsNone() : m.item_escalationNone()
        return {
          label: of === 'steps' ? m.item_steps() : m.item_escalation(),
          value: (
            <Turn
              was={was?.length ? list(was.map(step)) : none}
              now={now?.length ? <Steps steps={now} /> : none}
            />
          ),
        }
      }
    }
  }
}

function Changed({ card: { differences, more, unsaid } }: { card: Of<'change'> }) {
  const said = useDifference()
  return (
    <dl {...stylex.props(change.list)}>
      {only([
        unsaid.length > 0 && { label: m.item_toCheck(), value: <Unsaid amounts={unsaid} /> },
        ...differences.map(said),
        more > 0 && { label: m.item_score(), value: m.item_more({ count: more }) },
      ]).map(({ label, value, below }, at) => (
        <div key={at} {...stylex.props(change.row)}>
          <dt {...stylex.props(change.name, s.quiet)}>{label}</dt>
          <dd {...stylex.props(change.value)}>{value}</dd>
          {below && <dd {...stylex.props(change.value, change.below)}>{below}</dd>}
        </div>
      ))}
    </dl>
  )
}

const change = stylex.create({
  // names of options and fields are as long as they are: the column is as
  // wide as the longest, and leaves most of the card to what is said of them
  list: {
    display: 'grid',
    gridTemplateColumns: 'fit-content(40%) minmax(0, 1fr)',
    columnGap: 12,
    margin: 0,
    marginTop: 12,
    fontSize: 13,
    lineHeight: 1.6,
  },
  row: {
    display: 'grid',
    gridColumn: '1 / -1',
    gridTemplateColumns: 'subgrid',
    paddingBlock: 6,
    borderTopWidth: { default: 1, ':first-child': 0 },
    borderTopStyle: 'solid',
    borderTopColor: t.border,
  },
  name: { overflowWrap: 'anywhere' },
  value: { margin: 0, minWidth: 0, overflowWrap: 'anywhere' },
  below: { gridColumn: '1 / -1' },
})

/** on the page where it is looked at: what to do there, in the order it is done */
const HowTo = () => (
  <ol data-testid="item-review-steps" {...stylex.props(steps.list)}>
    {[m.item_stepRead(), m.item_stepTry(), m.item_stepDecide()].map((words, at) => (
      <li key={at} {...stylex.props(steps.step)}>
        <span aria-hidden {...stylex.props(steps.number)}>
          {at + 1}
        </span>
        {words}
      </li>
    ))}
  </ol>
)

const steps = stylex.create({
  list: {
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
    marginTop: 12,
    marginBottom: 0,
    padding: 0,
    listStyle: 'none',
    fontSize: 13,
    lineHeight: 1.5,
    color: t.mutedForeground,
  },
  step: { display: 'flex', alignItems: 'flex-start', gap: 8 },
  number: {
    display: 'grid',
    placeItems: 'center',
    flexShrink: 0,
    width: 18,
    height: 18,
    marginTop: 1,
    borderRadius: 999,
    fontSize: 11,
    fontWeight: 600,
    color: t.foreground,
    boxShadow: `inset 0 0 0 1px ${t.border}`,
  },
})

// ---- new groups ------------------------------------------------------------------------

const tree = stylex.create({
  list: { listStyle: 'none', margin: 0, marginTop: 12, padding: 0, fontSize: 13 },
  row: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 12,
    paddingBlock: 7,
    borderTopWidth: { default: 1, ':first-child': 0 },
    borderTopStyle: 'solid',
    borderTopColor: t.border,
  },
  name: { flexGrow: 1, minWidth: 0, fontWeight: 500, overflowWrap: 'anywhere' },
  in: (depth: number) => ({ paddingInlineStart: `${String(depth * 16)}px` }),
  there: { fontWeight: 400, color: t.mutedForeground },
  aside: { flexShrink: 0, color: t.mutedForeground },
})

/** the groups in the tree they go into, what is there already standing back */
const Groups = ({ card: { groups } }: { card: Of<'groups'> }) => (
  <ul data-testid="item-card-groups" {...stylex.props(tree.list)}>
    {groups.map(({ name, depth, cap, floor, there }, at) => (
      <li key={at} {...stylex.props(tree.row)}>
        <span {...stylex.props(tree.name, tree.in(depth), there && tree.there)}>{name}</span>
        <span {...stylex.props(tree.aside, s.number, s.apart)}>
          {there ? (
            <span>{m.item_groupThere()}</span>
          ) : (
            <>
              {floor !== null && <span>{m.item_groupFloor({ value: floor })}</span>}
              <span>{cap === null ? m.item_groupOpen() : m.item_groupCap({ value: cap })}</span>
            </>
          )}
        </span>
      </li>
    ))}
  </ul>
)
