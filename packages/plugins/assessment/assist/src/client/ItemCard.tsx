'use client'
import { useState, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  CardLink,
  CardLook,
  Lines,
  Mark,
  Points,
  Row,
  Rows,
  Tall,
  Warned,
} from '@qualy/plugin-assistant/client/card'
import type { AssistantCardContext } from '@qualy/ui-contract'
import { compareDecimal, parseDecimal } from '@qualy/value-schema'
import { hasTable, Passage } from '@qualy/ui/passage'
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
  ScoreFacts,
  StepFacts,
} from '../item-card.ts'

const s = stylex.create({
  // several short things that are not one sentence
  apart: { display: 'flex', flexWrap: 'wrap', columnGap: 12, rowGap: 2 },
  assumed: { display: 'inline-flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 7 },
  due: { color: t.warningForeground },
  // what somebody else wrote, line for line as they did
  words: { margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' },
  quoted: { fontSize: 13.5, lineHeight: '22px', color: t.surfaceMutedForeground },
  folded: {
    display: '-webkit-box',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 5,
    overflow: 'hidden',
  },
  tree: { paddingBlock: 5 },
  in: (depth: number) => ({ paddingInlineStart: `${String(depth * 18)}px` }),
  there: { fontWeight: 400, color: t.mutedForeground },
})

// What the assistant's card says about the questions of a round and the
// groups they are in. The server worked all of it out from what it would
// save; how a question is scored is drawn as the form draws it, so that it
// can be held against the rules it was made from.
export default function ItemCard({ context }: { context: AssistantCardContext }) {
  const { part, status, review, reviewing } = context
  // nothing of a question can be read before all of it is written
  if (part === 'forming') return null
  const card = context.card as Contents
  if (part === 'summary') return card.kind === 'question' ? <InShort card={card} /> : null
  if (part === 'keys')
    return status === 'pending' && review && !reviewing ? (
      <CardLook onPress={review}>{m.cardCompare()}</CardLook>
    ) : null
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
function useWorth() {
  const list = useList()
  return (score: ScoreFacts, everybody: boolean): string => {
    if (score.by === 'fixed')
      return everybody
        ? m.item_person({ value: score.amount })
        : m.item_each({ value: score.amount })
    if (score.by === 'formula') return m.item_byFormula({ name: score.name })
    if (score.by === 'other') return m.item_byOther()
    const ordered = score.amounts
      .flat()
      .toSorted((a, b) => compareDecimal(parseDecimal(a)!, parseDecimal(b)!))
    const [least = '', most = ''] = [ordered[0], ordered.at(-1)]
    return least === most
      ? m.item_each({ value: least })
      : m.item_byTable({ names: list(score.conditions.map(({ name }) => name)), least, most })
  }
}

// ---- a new question ---------------------------------------------------------------

/** what somebody has to know of it to leave it in */
function InShort({ card: { question, unsaid } }: { card: Of<'question'> }) {
  const worth = useWorth()
  return (
    <span {...stylex.props(s.apart)}>
      <span>{worth(question.score, question.filedBy === 'nobody')}</span>
      {unsaid.length > 0 && (
        <span {...stylex.props(s.due)}>{m.item_checks({ count: unsaid.length })}</span>
      )}
    </span>
  )
}

/** amounts nobody gave, which only the reader can tell are right */
function Unsaid({ amounts }: { amounts: readonly string[] }) {
  const list = useList()
  return amounts.length ? <Warned>{m.item_unsaid({ amounts: list(amounts) })}</Warned> : null
}

function Question({ card }: { card: Of<'question'> }) {
  const { question, unsaid, assumed } = card
  const { group, filedBy, entries, counted, description, basis, score, fields, review } = question
  const everybody = filedBy === 'nobody'
  // what a field says already is not said again
  const determined = question.determined.filter(
    ({ asked, least, most }) => !asked || least !== null || most !== null,
  )
  /** a part that rules seldom speak of says so itself where these did not */
  const settled = (part: Of<'question'>['assumed'][number], value: string): ReactNode =>
    assumed.includes(part) ? (
      <span {...stylex.props(s.assumed)}>
        <Mark>{m.item_notSaid()}</Mark>
        <span>{value}</span>
      </span>
    ) : (
      value
    )
  return (
    <Rows>
      <Unsaid amounts={unsaid} />
      <Score score={score} everybody={everybody} unsaid={unsaid} />
      {determined.length > 0 && (
        <Tall name={m.item_determined()}>
          <Determined all={determined} />
        </Tall>
      )}
      <Row name={m.item_group()}>{settled('group', wayTo(group))}</Row>
      <Row name={m.item_filedBy()}>{settled('filedBy', FILED[filedBy]())}</Row>
      {!everybody && <Row name={m.item_entries()}>{settled('entries', entriesWords(entries))}</Row>}
      {!everybody && entries !== 1 && (
        <Row name={m.item_counted()}>{settled('counted', countedWords(counted))}</Row>
      )}
      {!everybody &&
        (fields.length ? (
          <Tall name={m.item_fields()}>
            <Fields fields={fields} />
          </Tall>
        ) : (
          <Row name={m.item_fields()}>{m.item_fieldsNone()}</Row>
        ))}
      {filedBy === 'staff' ? (
        <Row name={m.item_steps()}>{m.item_stepsStaff()}</Row>
      ) : (
        !everybody && <Steps of="steps" steps={review?.steps ?? null} />
      )}
      {review !== null && review.escalation.length > 0 && (
        <Steps of="escalation" steps={review.escalation} />
      )}
      {description !== null && (
        <Tall name={m.item_description()}>
          <p {...stylex.props(s.words)}>{description}</p>
        </Tall>
      )}
      {basis !== null && <Quoted words={basis} />}
    </Rows>
  )
}

/** the words it was made from, which the server found in the rules */
function Quoted({ words }: { words: string }) {
  const [whole, unfold] = useState(false)
  // a character of Chinese is as wide as two of Latin; five lines hold about so much
  const long =
    words.split('\n').length > 5 ||
    words.length + (words.match(/[\u2e80-\uffff]/g)?.length ?? 0) > 260
  return (
    <Tall
      name={m.item_basis()}
      end={
        long && (
          <CardLink onPress={() => unfold(!whole)}>
            {whole ? m.item_fold() : m.item_unfold()}
          </CardLink>
        )
      }
    >
      <div {...stylex.props(s.words, s.quoted, long && !whole && s.folded)}>
        {hasTable(words) && (whole || !long) ? <Passage text={words} /> : words}
      </div>
    </Tall>
  )
}

/** as many settings of a formula as are said before somebody asks for the rest */
const FEW = 4

function Score({
  score,
  everybody,
  unsaid = [],
  was,
}: {
  score: ScoreFacts
  everybody: boolean
  /** amounts that stand in none of the words it was made from */
  unsaid?: readonly string[]
  /** how it was scored before, where it is another way now */
  was?: string
}) {
  const [whole, unfold] = useState(false)
  const worth = useWorth()
  if (score.by === 'table') {
    const [rows, columns] = score.conditions
    if (!rows) return null
    return (
      <Tall name={m.item_score()} end={was && <span>{m.item_was({ words: was })}</span>}>
        <Points
          head={[rows.name, ...(columns?.options ?? [m.item_score()])]}
          rows={rows.options.map((option, at) => [option, ...score.amounts[at]!])}
          marked={(row, column) => unsaid.includes(score.amounts[row]![column]!)}
        />
      </Tall>
    )
  }
  if (score.by !== 'formula')
    return (
      <Row name={m.item_score()} was={was}>
        {worth(score, everybody)}
      </Row>
    )
  const { name, version, settings } = score
  const more = settings.length - FEW
  return (
    <>
      <Row name={m.item_formula()} was={was}>
        {name}
        <Version no={version} />
      </Row>
      {settings.length > 0 && (
        <Tall
          name={m.cardParameters()}
          end={
            // one more takes no more room than the words that would stand for it
            more > 1 && (
              <CardLink onPress={() => unfold(!whole)}>
                {whole ? m.item_fold() : m.item_settingsMore({ count: more })}
              </CardLink>
            )
          }
        >
          <Lines
            items={(whole || more <= 1 ? settings : settings.slice(0, FEW)).map(
              ({ name: input, value }) => ({
                name: input,
                more: typeof value === 'string' ? value : value ? m.item_yes() : m.item_no(),
              }),
            )}
          />
        </Tall>
      )}
    </>
  )
}
const aside = stylex.create({
  version: { marginInlineStart: 7, fontWeight: 400, color: t.mutedForeground },
})
const Version = ({ no }: { no: number }) => (
  <span {...stylex.props(aside.version)}>{m.cardVersionNo({ no })}</span>
)

/** a field by its name, with what it takes behind it and what helps to fill it in below */
function Fields({ fields }: { fields: readonly FieldFacts[] }) {
  const list = useList()
  return (
    <Lines
      items={fields.map(({ label, type, required, hint, options, files, ...field }) => ({
        name: label,
        more: [
          TYPED[type](),
          required ? m.item_required() : m.item_optional(),
          files !== null && m.item_files({ count: files }),
          field.inMaterialPeriod && m.item_inPeriod(),
        ]
          .filter((said) => said !== false)
          .join(m.item_comma()),
        // the options of a condition stand in the table
        under: [!field.condition && options.length > 0 ? list(options) : '', hint ?? '']
          .filter(Boolean)
          .join('\n'),
      }))}
    />
  )
}

/** what a reviewer settles, how far it may go, and that nobody else is asked for it */
function Determined({ all }: { all: readonly DeterminedFacts[] }) {
  return (
    <Lines
      items={all.map(({ name, least, most, asked }) => ({
        name,
        more: [
          least !== null && most !== null
            ? m.item_between({ least, most })
            : least !== null
              ? m.item_atLeast({ least })
              : most !== null
                ? m.item_atMost({ most })
                : '',
          asked ? '' : m.item_notAsked(),
        ]
          .filter(Boolean)
          .join(m.item_comma()),
      }))}
    />
  )
}

/** who looks at an entry, step by step; nobody, where there are none */
function Steps({
  of,
  steps,
  was,
}: {
  of: 'steps' | 'escalation'
  steps: readonly StepFacts[] | null
  was?: string
}) {
  const list = useList()
  const name = of === 'steps' ? m.item_steps() : m.item_escalation()
  if (!steps?.length)
    return (
      <Row name={name} was={was}>
        {of === 'steps' ? m.item_stepsNone() : m.item_escalationNone()}
      </Row>
    )
  return (
    <Tall name={name} end={was && <span>{m.item_was({ words: was })}</span>}>
      <Lines
        items={steps.map(({ name: step, who, at, all }) => ({
          name: step,
          more: [
            at === null ? m.item_stepUp({ who: list(who) }) : m.item_stepAt({ at, who: list(who) }),
            all && m.item_stepAll(),
          ]
            .filter((said) => said !== false)
            .join(m.item_comma()),
        }))}
      />
    </Tall>
  )
}

// ---- a change ------------------------------------------------------------------------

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

type Field = Extract<Difference, { of: 'field' }>
/** fields that come, change and go, each kind of them together */
function FieldDifferences({ all }: { all: readonly Field[] }) {
  const changes = useFieldChanges()
  const added = all.flatMap(({ was, now }) => (was === null && now !== null ? [now] : []))
  const gone = all.flatMap(({ was, now }) => (now === null && was !== null ? [was] : []))
  const changed = all.flatMap(({ was, now }) =>
    was !== null && now !== null ? [{ was, now }] : [],
  )
  return (
    <>
      {added.length > 0 && (
        <Tall name={m.item_fieldsNew()}>
          <Fields fields={added} />
        </Tall>
      )}
      {changed.length > 0 && (
        <Tall name={m.item_fieldsChanged()}>
          <Lines
            items={changed.map(({ was, now }) => ({
              name: was.label,
              under: changes(was, now).join('\n'),
            }))}
          />
        </Tall>
      )}
      {gone.length > 0 && (
        <Tall name={m.item_fieldsGone()}>
          <Lines items={gone.map(({ label }) => ({ name: label }))} />
        </Tall>
      )}
    </>
  )
}

/** one thing that would no longer be what it was */
function Turned({ difference }: { difference: Exclude<Difference, Field> }) {
  const list = useList()
  const worth = useWorth()
  switch (difference.of) {
    case 'title':
      return (
        <Row name={m.item_title()} was={difference.was}>
          {difference.now}
        </Row>
      )
    case 'basis':
      return difference.now === null ? (
        <Row name={m.item_basis()}>{m.item_none()}</Row>
      ) : (
        <Quoted words={difference.now} />
      )
    case 'description':
      return difference.now === null ? (
        <Row name={m.item_description()}>{m.item_none()}</Row>
      ) : (
        <Tall name={m.item_description()}>
          <p {...stylex.props(s.words)}>{difference.now}</p>
        </Tall>
      )
    case 'group':
      return (
        <Row name={m.item_group()} was={wayTo(difference.was)}>
          {wayTo(difference.now)}
        </Row>
      )
    case 'filedBy':
      return (
        <Row name={m.item_filedBy()} was={FILED[difference.was]()}>
          {FILED[difference.now]()}
        </Row>
      )
    case 'entries':
      return (
        <Row name={m.item_entries()} was={entriesWords(difference.was)}>
          {entriesWords(difference.now)}
        </Row>
      )
    case 'counted':
      return (
        <Row name={m.item_counted()} was={countedWords(difference.was)}>
          {countedWords(difference.now)}
        </Row>
      )
    case 'amount': {
      const said = (amount: string | null) =>
        amount === null ? m.item_none() : m.cardAmount({ value: amount })
      return (
        <Row
          name={difference.where.length ? list(difference.where) : m.item_score()}
          was={said(difference.was)}
        >
          {said(difference.now)}
        </Row>
      )
    }
    case 'score':
      return <Score score={difference.now} everybody={false} was={worth(difference.was, false)} />
    case 'determined':
      return (
        <Tall name={m.item_determined()}>
          <Determined all={[difference.now]} />
        </Tall>
      )
    case 'steps':
    case 'escalation': {
      const { of, was, now } = difference
      const none = of === 'steps' ? m.item_stepsNone() : m.item_escalationNone()
      return (
        <Steps of={of} steps={now} was={was?.length ? list(was.map(({ name }) => name)) : none} />
      )
    }
  }
}

function Changed({ card: { differences, more, unsaid } }: { card: Of<'change'> }) {
  const fields = differences.filter((one): one is Field => one.of === 'field')
  return (
    <Rows>
      <Unsaid amounts={unsaid} />
      {differences.map((one, at) => one.of !== 'field' && <Turned key={at} difference={one} />)}
      {more > 0 && <Row name={m.item_score()}>{m.item_more({ count: more })}</Row>}
      <FieldDifferences all={fields} />
    </Rows>
  )
}

// ---- new groups ------------------------------------------------------------------------

/** the groups in the tree they go into, what is there already standing back */
const Groups = ({ card: { groups } }: { card: Of<'groups'> }) => (
  <Rows>
    <div data-testid="item-card-groups" {...stylex.props(s.tree)}>
      <Lines
        items={groups.map(({ name, depth, cap, floor, there }) => ({
          name: <span {...stylex.props(s.in(depth), there && s.there)}>{name}</span>,
          more: there
            ? m.item_groupThere()
            : [
                floor !== null && m.item_groupFloor({ value: floor }),
                cap === null ? m.item_groupOpen() : m.item_groupCap({ value: cap }),
              ]
                .filter((said) => said !== false)
                .join(m.item_comma()),
        }))}
      />
    </div>
  </Rows>
)
