import { useId, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useLocale } from '@qualy/web-i18n'
import { UiSlot } from '@qualy/web-runtime'
import { Feedback } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

import { calculatorEditorSlot, calculatorSummarySlot } from '../../../surfaces.ts'
import { amountOf, trimAmount, unitsOf } from '../../entry/model.ts'
import { type Placement } from '../paper.ts'
import { countedEntries } from '../structure.ts'
import { worthOf } from '../../../scoring/worth.ts'
import { ParameterTable } from './ParameterTable.tsx'
import { PartCount } from './PartCount.tsx'
import { EmptyRow, FormCard, FormPart, ProblemLine, Setting } from './Rows.tsx'
import { ScoringMethodDialog } from './ScoringMethodDialog.tsx'
import { form } from './form.stylex.ts'
import { foldingOf } from './draft/writing.ts'
import { type Draft, recognitionRows } from './draft/shape.ts'
import { calculatorOf } from './reads.ts'
import { type Question } from './use-question.ts'
import { problemWords, sentences } from './words.ts'
import * as m from '#messages'

// What a record is worth, and how several of one person's add up.
//
// The arithmetic, what feeds it, how many records count and the most the
// question can come to are one subject, so they are one card read from the
// top: the way of scoring, the values it works from where it takes any, the
// number of records, and what that amounts to.
//
// What is wrong is said where it is wrong, in the same sentence whether
// this screen found the fault or the server did: a reader cannot act
// differently on the two.

const styles = stylex.create({
  line: { display: 'flex', minWidth: 0, flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  // the formula's own words beside the choice that called for one, with the
  // way to change it at the far end
  method: {
    display: 'flex',
    minWidth: 0,
    minHeight: 34,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: { default: '14rem', [form.narrow]: '100%' },
    alignItems: 'center',
    gap: 12,
  },
  methodWords: { minWidth: 0, flexGrow: 1, flexShrink: 1, flexBasis: '0%' },
  // the words give way to it, never the other way round
  methodKey: { flexShrink: 0 },
  methodName: { fontSize: 13, fontWeight: 500 },
  methodUnchosen: { fontSize: 13, color: tokens.mutedForeground },
  bad: { borderRadius: tokens.radiusMd, boxShadow: `0 0 0 1px ${tokens.danger}` },
  amount: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 8,
    fontSize: 13,
    color: tokens.mutedForeground,
    whiteSpace: 'nowrap',
  },
  amountInput: { width: 72, height: 34 },
  figure: { fontVariantNumeric: 'tabular-nums' },
  // words standing where a control would, on the line the label is on
  words: {
    display: 'flex',
    minWidth: 0,
    minHeight: 34,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 12,
    rowGap: 2,
    fontSize: 13,
  },
  total: { fontWeight: 600 },
  unknown: { color: tokens.mutedForeground },
  prose: { fontSize: 12, lineHeight: 1.5, color: tokens.mutedForeground, textWrap: 'pretty' },
  notice: { paddingInline: 14, paddingBlock: 10 },
  // what is wrong with a method set up on the page, under the whole of it
  refused: {
    paddingInline: 14,
    paddingBlock: 8,
    borderBottomWidth: { default: 1, ':last-child': 0 },
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
})

export function ScoringPart({
  question,
  placement,
  attempted,
  busy,
}: {
  question: Question
  /** the groups the question's score passes through, nearest first */
  placement: Placement
  /** a save was tried: what is merely missing is now counted beside the name */
  attempted: boolean
  /** a save is out: the method it was sent with stands still */
  busy: boolean
}) {
  const { draft, item, batchId, contract, contractState, calculators, chosenCalculator } = question
  const seat = useId()
  const locale = useLocale()
  const [choosing, setChoosing] = useState(false)
  const automatic = draft.mode === 'automatic'
  const calculated = draft.scoring.method === 'calculated'
  const configured = draft.scoring.method !== 'calculated' || draft.scoring.configured
  const option = calculators.find((one) => one.ref === chosenCalculator.ref)
  const label = option?.label
  const amountPer = automatic ? ('item' as const) : ('entry' as const)
  const slotContext = { batchId, itemId: item?.id ?? null, calculator: chosenCalculator }
  const wrong = question.problems.find(
    (one) => one.block === 'method' && one.tone === 'error' && one.code !== 'contract-refused',
  )
  // the table says itself what it still wants; what only the server found
  // wrong with it has no cell to be said in
  const refused = question.problems.find((one) => one.block === 'table' && one.reason !== undefined)
  const editing = {
    ...slotContext,
    amountPer,
    disabled: false,
    standing: Object.fromEntries(
      recognitionRows(draft, contract).map(({ parameter, recognition }) => [
        parameter,
        question.standing.find((one) => one.recognitionId === recognition.id)?.determined ?? [],
      ]),
    ),
    onChange: question.onCalculatorApply,
  }
  const section = placement.sections[0]

  return (
    <FormPart
      title={m.items_tabScoring()}
      area="scoring"
      testId="item-scoring"
      count={<PartCount problems={question.problems} area="scoring" attempted={attempted} />}
    >
      <FormCard>
        {draft.scoring.method === 'unsupported' ? (
          <div {...stylex.props(styles.notice)} data-block="method">
            <Feedback message={m.items_scoringUnsupported()} />
          </div>
        ) : (
          <Setting
            label={m.items_scoringMethod()}
            block="method"
            testId="scoring-method"
            problem={wrong === undefined ? undefined : problemWords(wrong)}
            problemTestId="method-problem"
            hint={
              automatic && section !== undefined && section.cap !== null ? (
                <span data-testid="automatic-note">
                  {m.items_automaticCap({ group: section.name, cap: trimAmount(section.cap) })}
                </span>
              ) : undefined
            }
          >
            <div {...stylex.props(styles.line)}>
              {calculators.length > 1 && (
                <ToggleGroup
                  aria-label={m.items_scoringMethod()}
                  value={chosenCalculator.ref}
                  disabled={busy}
                  onValueChange={question.onCalculatorSelect}
                >
                  {calculators.map((option) => (
                    <ToggleGroupItem key={option.ref} value={option.ref}>
                      {option.label}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              )}
              {option?.editor === 'line' && (
                <span
                  {...stylex.props(wrong !== undefined && styles.bad)}
                  data-testid="scoring-fixed-method"
                  data-invalid={wrong === undefined ? undefined : true}
                >
                  <UiSlot token={calculatorEditorSlot} context={editing} />
                </span>
              )}
              {option?.editor === undefined && (
                <div
                  {...stylex.props(styles.method)}
                  data-invalid={wrong === undefined ? undefined : true}
                >
                  <div {...stylex.props(styles.methodWords)} data-testid="scoring-method-name">
                    {configured ? (
                      <UiSlot
                        token={calculatorSummarySlot}
                        context={slotContext}
                        fallback={
                          <span {...stylex.props(styles.methodName)}>
                            {label ?? m.items_calculatorFixed()}
                          </span>
                        }
                      />
                    ) : (
                      <span
                        {...stylex.props(styles.methodUnchosen)}
                        data-testid="scoring-unconfigured"
                      >
                        {m.items_scoringUnchosen()}
                      </span>
                    )}
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    {...stylex.props(styles.methodKey)}
                    disabled={busy}
                    onClick={() => setChoosing(true)}
                  >
                    {(configured ? m.items_scoringChange : m.items_scoringPick)()}
                  </Button>
                </div>
              )}
            </div>
          </Setting>
        )}

        {option?.editor === 'page' && draft.scoring.method !== 'unsupported' && (
          <UiSlot token={calculatorEditorSlot} context={editing} />
        )}
        {refused !== undefined && (
          <div {...stylex.props(styles.refused)}>
            <ProblemLine testId="block-problem" code={refused.code}>
              {problemWords(refused)}
            </ProblemLine>
          </div>
        )}

        {calculated && contractState.kind === 'pending' && (
          <EmptyRow testId="contract-pending">{m.items_contractPending()}</EmptyRow>
        )}
        {calculated &&
          (contractState.kind === 'refused' || contractState.kind === 'unavailable') && (
            <div {...stylex.props(styles.notice)} data-block="parameters">
              <Feedback
                message={
                  contractState.kind === 'refused'
                    ? m.items_scoringUnreadable()
                    : m.items_contractRetrying()
                }
              />
            </div>
          )}
        {calculated && contract !== null && (
          <ParameterTable question={question} contract={contract} />
        )}

        {!automatic && <Counting question={question} seat={seat} />}
        {!automatic && option?.editor !== undefined && (
          <Ceiling draft={draft} placement={placement} locale={locale} />
        )}
      </FormCard>

      {choosing && (
        <ScoringMethodDialog
          batchId={batchId}
          itemId={item?.id ?? null}
          calculators={calculators}
          chosen={chosenCalculator}
          amountPer={amountPer}
          onApply={(next) => {
            question.onCalculatorApply(next)
            setChoosing(false)
          }}
          onClose={() => setChoosing(false)}
        />
      )}
    </FormPart>
  )
}

/**
 * How many records one person may hold, and what several of them come to.
 *
 * Both are one of a few ways with a number only where the way chosen has
 * one, so a way without a number shows no box at all. How several add up is
 * asked only of a question that takes several.
 */
function Counting({ question, seat }: { question: Question; seat: string }) {
  const { draft, patch } = question
  const problem = question.problems.find((one) => one.block === 'counts')
  const entries = draft.maxEntries.trim() === '' ? null : Number(draft.maxEntries)
  const entriesWrong = problem?.code === 'max-entries-invalid'
  const topNWrong = problem?.code === 'top-n-invalid'
  const foldingWrong = topNWrong || problem?.code === 'folding-refused'
  const several = entries !== 1 || draft.folding !== 'sum' || foldingWrong
  return (
    <>
      <Setting
        label={m.items_fieldMax()}
        labelId={`${seat}-most`}
        block="counts"
        testId="rules-counts"
        problem={entriesWrong ? problemWords(problem) : undefined}
        problemTestId="counts-problem"
      >
        <div {...stylex.props(styles.line)}>
          <ToggleGroup
            aria-label={m.items_fieldMax()}
            value={entries === null ? 'any' : 'some'}
            onValueChange={(next) => {
              if (next === 'any') patch({ maxEntries: '' })
              else if (entries === null) patch({ maxEntries: '1' })
            }}
          >
            <ToggleGroupItem value="some">{m.items_maxEntriesSome()}</ToggleGroupItem>
            <ToggleGroupItem value="any">{m.items_maxEntriesAny()}</ToggleGroupItem>
          </ToggleGroup>
          {entries !== null && (
            <span {...stylex.props(styles.amount)}>
              <Input
                aria-label={m.items_maxEntriesCount()}
                aria-invalid={entriesWrong || undefined}
                inputMode="numeric"
                wrapperXstyle={styles.amountInput}
                {...stylex.props(styles.figure)}
                value={draft.maxEntries}
                onChange={(event) => patch({ maxEntries: event.target.value })}
              />
              {m.items_entriesUnit()}
            </span>
          )}
        </div>
      </Setting>
      {several && (
        <Setting
          label={m.items_folding()}
          testId="rules-folding"
          problem={foldingWrong ? problemWords(problem) : undefined}
          problemTestId="counts-problem"
        >
          <div {...stylex.props(styles.line)}>
            <ToggleGroup
              aria-label={m.items_folding()}
              value={draft.folding}
              disabled={draft.scoring.method === 'unsupported'}
              onValueChange={(next) => patch({ folding: next as Draft['folding'] })}
            >
              <ToggleGroupItem value="sum">{m.items_foldingSum()}</ToggleGroupItem>
              <ToggleGroupItem value="max">{m.items_foldingMax()}</ToggleGroupItem>
              <ToggleGroupItem value="top-n">{m.items_foldingTopN()}</ToggleGroupItem>
            </ToggleGroup>
            {draft.folding === 'top-n' && (
              <span {...stylex.props(styles.amount)}>
                <Input
                  aria-label={m.items_foldingN()}
                  aria-invalid={topNWrong || undefined}
                  inputMode="numeric"
                  wrapperXstyle={styles.amountInput}
                  {...stylex.props(styles.figure)}
                  value={draft.topN}
                  onChange={(event) => patch({ topN: event.target.value })}
                />
                {m.items_foldingNUnit()}
              </span>
            )}
          </div>
        </Setting>
      )}
    </>
  )
}

/** the most one person can score here, where the way of scoring lets it be worked out */
function Ceiling({
  draft,
  placement,
  locale,
}: {
  draft: Draft
  placement: Placement
  locale: string
}) {
  const entries = draft.maxEntries.trim() === '' ? null : Number(draft.maxEntries)
  const folding = foldingOf(draft)
  const worth = worthOf(calculatorOf(draft))
  const counted = countedEntries(folding, entries)
  // with an amount still to be given there is a limit, only not one anybody can name
  const known = worth !== null && !Number.isNaN(counted ?? 0)
  const ceiling = !known || counted === null ? null : amountOf(unitsOf(worth.most) * counted)
  const each =
    worth === null
      ? ''
      : (worth.least === worth.most ? m.items_ceilingEach : m.items_ceilingEachMost)({
          value: trimAmount(worth.most),
        })
  const how = !known
    ? ''
    : folding.rule === 'max'
      ? m.items_ceilingHowMax({ each })
      : folding.rule === 'top-n'
        ? m.items_ceilingHowTopN({ each, count: counted ?? folding.n })
        : counted === null
          ? m.items_ceilingHowAny({ each })
          : counted === 1
            ? ''
            : m.items_ceilingHow({ each, count: counted })
  const chain = placement.sections
    .map((section) =>
      section.cap === null
        ? m.items_ceilingSectionFree({ name: section.name })
        : m.items_ceilingSectionCapped({ name: section.name, value: trimAmount(section.cap) }),
    )
    .join(m.items_listSeparator())
  return (
    <Setting label={m.items_ceiling()}>
      <div
        {...stylex.props(styles.words)}
        data-testid="item-ceiling"
        data-ceiling={ceiling ?? (known ? 'unlimited' : 'unknown')}
      >
        {known ? (
          <span {...stylex.props(styles.total)}>
            {ceiling === null ? m.items_ceilingOpen() : m.items_ceilingAmount({ value: ceiling })}
          </span>
        ) : (
          <span {...stylex.props(styles.unknown)}>{m.items_ceilingUnknown()}</span>
        )}
        <span {...stylex.props(styles.prose)}>
          {sentences(
            [
              how === '' ? '' : m.items_ceilingHowLine({ how }),
              chain === '' ? '' : m.items_ceilingNote({ chain }),
            ],
            locale,
          )}
        </span>
      </div>
    </Setting>
  )
}
